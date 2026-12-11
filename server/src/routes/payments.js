// Simulated payment API routes: /api/payments/...
// No real money moves: confirming the payment in the app is enough,
// and the result is stored in PostgreSQL like a real payment record.
const express = require('express');
const pool = require('../db');
const requireUser = require('../middleware/auth');
const { notify, rupees } = require('../notify');

const router = express.Router();
router.use(requireUser);

// POST /api/payments  { expense_id } -> pay my pending share of an expense
router.post('/', async (req, res, next) => {
  const expenseId = Number(req.body.expense_id);

  if (!Number.isInteger(expenseId) || expenseId <= 0) {
    return res.status(400).json({ message: 'Invalid expense.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Lock my share row so two clicks on "Pay" cannot both succeed.
    const shareResult = await client.query(
      `SELECT ep.id, ep.share_amount, ep.status, e.created_by, e.group_id,
              COALESCE(e.title, e.description, 'Expense in ' || g.name) AS title
         FROM expense_participants ep
         JOIN expenses e       ON e.id = ep.expense_id
         JOIN expense_groups g ON g.id = e.group_id
        WHERE ep.expense_id = $1 AND ep.user_id = $2
          FOR UPDATE OF ep`,
      [expenseId, req.user.id]
    );

    if (shareResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: 'You are not part of this expense.' });
    }

    const share = shareResult.rows[0];
    if (share.status === 'own') {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'This is your own expense, so you have nothing to pay.' });
    }
    if (share.status === 'paid') {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'Your share of this expense is already paid.' });
    }

    // The amount always comes from the database, never from the browser.
    // The share is paid to the expense creator.
    const paymentResult = await client.query(
      `INSERT INTO payments (participant_id, expense_id, payer_id, payee_id, amount, transaction_ref)
       VALUES ($1, $2, $3, $4, $5, 'SP' || TO_CHAR(NOW(), 'YYYYMMDD') || $6)
       RETURNING id`,
      [share.id, expenseId, req.user.id, share.created_by, share.share_amount,
        String(share.id).padStart(6, '0')] // e.g. SP20261208000042
    );

    await client.query(
      `UPDATE expense_participants SET status = 'paid', paid_at = NOW() WHERE id = $1`,
      [share.id]
    );

    // Tell the expense creator a member paid (not needed when they paid their own share)
    const paymentId = paymentResult.rows[0].id;
    if (share.created_by !== req.user.id) {
      await notify(client, [{
        user_id: share.created_by,
        type: 'payment_received',
        message: `${req.user.full_name} paid you ${rupees(share.share_amount)} for ${share.title}`,
        group_id: share.group_id,
        expense_id: expenseId,
        payment_id: paymentId,
        actor_id: req.user.id,
      }]);
    }

    await client.query('COMMIT');
    res.status(201).json({ payment_id: paymentId, message: 'Payment successful.' });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// PUT /api/payments/manual  { expense_id, user_id, paid: true | false }
// Cash / offline payments: only the expense creator can mark someone else's share as
// paid (they received the money outside the app), or back to not paid if it was a
// mistake. Only manual payments can be undone; online (simulated) payments never are.
router.put('/manual', async (req, res, next) => {
  const expenseId = Number(req.body.expense_id);
  const userId = Number(req.body.user_id);
  const paid = req.body.paid;

  if (!Number.isInteger(expenseId) || expenseId <= 0 || !Number.isInteger(userId) || userId <= 0) {
    return res.status(400).json({ message: 'Invalid expense or person.' });
  }
  if (typeof paid !== 'boolean') {
    return res.status(400).json({ message: 'Choose Paid or Not paid.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Lock the expense, so it cannot be edited or deleted halfway through.
    const expenseResult = await client.query(
      `SELECT e.id, e.created_by, e.group_id, g.deleted_at AS group_deleted_at,
              COALESCE(e.title, e.description, 'Expense in ' || g.name) AS title
         FROM expenses e JOIN expense_groups g ON g.id = e.group_id
        WHERE e.id = $1
          FOR UPDATE OF e`,
      [expenseId]
    );
    const expense = expenseResult.rows[0];
    if (!expense || expense.created_by !== req.user.id) {
      // Not the creator: people in the split are told why, anyone else can't see the expense.
      const inSplit = expense && (await client.query(
        'SELECT 1 FROM expense_participants WHERE expense_id = $1 AND user_id = $2',
        [expenseId, req.user.id]
      )).rows.length > 0;
      await client.query('ROLLBACK');
      return inSplit
        ? res.status(403).json({ message: 'Only the person who created this expense can mark payments.' })
        : res.status(404).json({ message: 'Expense not found.' });
    }
    if (expense.group_deleted_at) {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: 'This group was deleted, so its expenses can no longer be changed.' });
    }

    // Lock the share, so a manual mark and an online payment cannot both happen.
    const shareResult = await client.query(
      `SELECT ep.id, ep.share_amount, ep.status, u.full_name, p.id AS payment_id, p.method
         FROM expense_participants ep
         JOIN users u         ON u.id = ep.user_id
         LEFT JOIN payments p ON p.participant_id = ep.id
        WHERE ep.expense_id = $1 AND ep.user_id = $2
          FOR UPDATE OF ep`,
      [expenseId, userId]
    );
    const share = shareResult.rows[0];
    if (!share) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'This person is not part of this expense.' });
    }
    if (share.status === 'own') {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'This is your own share, so there is nothing to mark.' });
    }

    if (paid) {
      if (share.status === 'paid') {
        await client.query('ROLLBACK');
        return res.status(409).json({ message: `${share.full_name} has already paid.` });
      }
      const paymentResult = await client.query(
        `INSERT INTO payments (participant_id, expense_id, payer_id, payee_id, amount, transaction_ref, method)
         VALUES ($1, $2, $3, $4, $5, 'MN' || TO_CHAR(NOW(), 'YYYYMMDD') || $6, 'manual')
         RETURNING id`,
        [share.id, expenseId, userId, req.user.id, share.share_amount,
          String(share.id).padStart(6, '0')] // e.g. MN20261211000042
      );
      await client.query(
        `UPDATE expense_participants SET status = 'paid', paid_at = NOW() WHERE id = $1`,
        [share.id]
      );
      await notify(client, [{
        user_id: userId,
        type: 'payment_marked',
        message: `${req.user.full_name} marked your ${rupees(share.share_amount)} share of ${expense.title} as paid (cash / manual)`,
        group_id: expense.group_id,
        expense_id: expenseId,
        payment_id: paymentResult.rows[0].id,
        actor_id: req.user.id,
      }]);
      await client.query('COMMIT');
      return res.json({ message: `${share.full_name} marked as paid.` });
    }

    // paid === false
    if (share.status !== 'paid') {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: `${share.full_name} has not paid yet.` });
    }
    if (share.method !== 'manual') {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: `${share.full_name} paid online, so this payment can't be changed.` });
    }
    // Removing the manual payment also removes the notifications that point to it (ON DELETE CASCADE).
    await client.query('DELETE FROM payments WHERE id = $1', [share.payment_id]);
    await client.query(
      `UPDATE expense_participants SET status = 'pending', paid_at = NULL WHERE id = $1`,
      [share.id]
    );
    await notify(client, [{
      user_id: userId,
      type: 'payment_marked',
      message: `${req.user.full_name} marked your ${rupees(share.share_amount)} share of ${expense.title} as not paid`,
      group_id: expense.group_id,
      expense_id: expenseId,
      actor_id: req.user.id,
    }]);
    await client.query('COMMIT');
    res.json({ message: `${share.full_name} marked as not paid.` });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// GET /api/payments/:id -> payment receipt (only the payer or the receiver can see it)
router.get('/:id', async (req, res, next) => {
  const paymentId = Number(req.params.id);
  if (!Number.isInteger(paymentId) || paymentId <= 0) {
    return res.status(400).json({ message: 'Invalid payment id.' });
  }

  try {
    const result = await pool.query(
      `SELECT p.id, p.amount, p.transaction_ref, p.paid_at, p.method,
              p.payer_id, payer.full_name AS payer_name,
              p.payee_id, payee.full_name AS payee_name,
              e.id AS expense_id, COALESCE(e.title, e.description, 'Expense in ' || g.name) AS expense_title,
              g.id AS group_id, g.name AS group_name
         FROM payments p
         JOIN users payer      ON payer.id = p.payer_id
         JOIN users payee      ON payee.id = p.payee_id
         JOIN expenses e       ON e.id = p.expense_id
         JOIN expense_groups g ON g.id = e.group_id
        WHERE p.id = $1`,
      [paymentId]
    );

    const payment = result.rows[0];
    if (!payment) {
      return res.status(404).json({ message: 'Payment not found.' });
    }
    if (payment.payer_id !== req.user.id && payment.payee_id !== req.user.id) {
      return res.status(403).json({ message: 'You can only view your own payments.' });
    }

    res.json({ payment });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
