// Simulated payment API routes: /api/payments/...
// No real money moves. A payment is "successful" when the demo PIN is correct,
// and the result is stored in PostgreSQL exactly like a real payment record.
const express = require('express');
const pool = require('../db');
const requireUser = require('../middleware/auth');
const { notify, rupees } = require('../notify');

const router = express.Router();
router.use(requireUser);

const PAYMENT_METHODS = ['UPI', 'Card', 'Wallet'];
const DEMO_PIN = '1234';

// POST /api/payments  { expense_id, method, pin } -> pay my pending share of an expense
router.post('/', async (req, res, next) => {
  const expenseId = Number(req.body.expense_id);
  const method = req.body.method;
  const pin = String(req.body.pin ?? '');

  // --- validation ---
  if (!Number.isInteger(expenseId) || expenseId <= 0) {
    return res.status(400).json({ message: 'Invalid expense.' });
  }
  if (!PAYMENT_METHODS.includes(method)) {
    return res.status(400).json({ message: 'Choose a payment method.' });
  }
  if (!/^\d{4}$/.test(pin)) {
    return res.status(400).json({ message: 'Enter your 4-digit PIN.' });
  }
  if (pin !== DEMO_PIN) {
    return res.status(400).json({ message: 'Incorrect PIN. The demo PIN is 1234.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Lock my share row so two clicks on "Pay" cannot both succeed.
    const shareResult = await client.query(
      `SELECT ep.id, ep.share_amount, ep.status, e.created_by, e.title, e.group_id
         FROM expense_participants ep
         JOIN expenses e ON e.id = ep.expense_id
        WHERE ep.expense_id = $1 AND ep.user_id = $2
          FOR UPDATE OF ep`,
      [expenseId, req.user.id]
    );

    if (shareResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: 'You are not part of this expense.' });
    }

    const share = shareResult.rows[0];
    if (share.status === 'paid') {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'Your share of this expense is already paid.' });
    }

    // The amount always comes from the database, never from the browser.
    const paymentResult = await client.query(
      `INSERT INTO payments (participant_id, expense_id, payer_id, payee_id, amount, method, transaction_ref)
       VALUES ($1, $2, $3, $4, $5, $6, 'SP' || TO_CHAR(NOW(), 'YYYYMMDD') || $7)
       RETURNING id`,
      [share.id, expenseId, req.user.id, share.created_by, share.share_amount, method,
        String(share.id).padStart(6, '0')] // e.g. SP20261208000042
    );

    await client.query(
      `UPDATE expense_participants SET status = 'paid', paid_at = NOW() WHERE id = $1`,
      [share.id]
    );

    // Tell the bill payer they received money
    const paymentId = paymentResult.rows[0].id;
    await notify(client, [{
      user_id: share.created_by,
      type: 'payment_received',
      message: `${req.user.full_name} paid you ${rupees(share.share_amount)} for ${share.title}`,
      group_id: share.group_id,
      expense_id: expenseId,
      payment_id: paymentId,
      actor_id: req.user.id,
    }]);

    await client.query('COMMIT');
    res.status(201).json({ payment_id: paymentId, message: 'Payment successful.' });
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
      `SELECT p.id, p.amount, p.method, p.transaction_ref, p.status, p.paid_at,
              p.payer_id, payer.full_name AS payer_name, payer.upi_id AS payer_upi,
              p.payee_id, payee.full_name AS payee_name, payee.upi_id AS payee_upi,
              e.id AS expense_id, e.title AS expense_title, e.total_amount,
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
