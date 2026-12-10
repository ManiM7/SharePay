// Expense related API routes: /api/expenses/...
const express = require('express');
const pool = require('../db');
const requireUser = require('../middleware/auth');
const { notify, rupees } = require('../notify');

const router = express.Router();
router.use(requireUser); // every expense route needs a logged-in user

const MAX_AMOUNT_PAISE = 1000000 * 100; // ₹10,00,000 expressed in paise

// ---------- helpers ----------

// "2500", "2500.5", 2500.75 -> amount in paise (whole number), or null if invalid.
// Working in paise avoids floating point mistakes like 0.1 + 0.2 = 0.30000000000000004
function toPaise(value) {
  const text = String(value ?? '').trim();
  if (!/^\d+(\.\d{1,2})?$/.test(text)) return null;
  const [rupees, decimals = ''] = text.split('.');
  return Number(rupees) * 100 + Number(decimals.padEnd(2, '0'));
}

// Splits a total (in paise) equally between `count` people.
// Any leftover paise are given one each to the first people in the list,
// so the shares always add up exactly to the total.
// Example: 100000 paise (₹1000) / 3 -> [33334, 33333, 33333]
function splitEqually(totalPaise, count) {
  const base = Math.floor(totalPaise / count);
  const remainder = totalPaise - base * count;
  return Array.from({ length: count }, (_, i) => (i < remainder ? base + 1 : base));
}

// Paise -> "1234.56" string for a NUMERIC(10,2) column
function paiseToRupees(paise) {
  return (paise / 100).toFixed(2);
}

function parseIdList(value) {
  if (!Array.isArray(value)) return null;
  const ids = value.map(Number);
  if (ids.some((id) => !Number.isInteger(id) || id <= 0)) return null;
  return [...new Set(ids)];
}

// Checks the fields shared by "create" and "edit".
// Returns an error message, or '' when everything is valid.
function checkExpenseFields(description, totalPaise, participantIds) {
  if (description.length > 255) return 'Description can be at most 255 characters.';
  if (totalPaise === null) return 'Enter the amount as a number with up to 2 decimals, e.g. 2500 or 2500.50.';
  if (totalPaise <= 0) return 'Amount must be more than ₹0.';
  if (totalPaise > MAX_AMOUNT_PAISE) return 'Amount can be at most ₹10,00,000.';
  if (!participantIds || participantIds.length < 2) return 'Select at least 2 people to split with.';
  if (totalPaise < participantIds.length) return 'Amount is too small to split between these people.';
  return '';
}

// The name shown for an expense. Expenses no longer have a title (older ones still do),
// so it falls back to the description, then to "Expense in <group>".
// SQL queries use the same rule: COALESCE(e.title, e.description, 'Expense in ' || g.name)
function expenseLabel(title, description, groupName) {
  return title || description || `Expense in ${groupName}`;
}

// Creator first (if selected), so any leftover paisa from rounding goes to them.
function creatorFirst(participantIds, creatorId) {
  return [
    ...participantIds.filter((id) => id === creatorId),
    ...participantIds.filter((id) => id !== creatorId),
  ];
}

async function isGroupMember(groupId, userId) {
  const result = await pool.query(
    'SELECT 1 FROM group_members WHERE group_id = $1 AND user_id = $2',
    [groupId, userId]
  );
  return result.rows.length > 0;
}

// ---------- routes ----------

// POST /api/expenses
// { group_id, description (optional), total_amount, participant_ids: [..] }
router.post('/', async (req, res, next) => {
  const groupId = Number(req.body.group_id);
  const description = (req.body.description || '').trim();
  const totalPaise = toPaise(req.body.total_amount);
  const participantIds = parseIdList(req.body.participant_ids);

  // --- validation ---
  if (!Number.isInteger(groupId) || groupId <= 0) {
    return res.status(400).json({ message: 'Choose a valid group.' });
  }
  const problem = checkExpenseFields(description, totalPaise, participantIds);
  if (problem) {
    return res.status(400).json({ message: problem });
  }

  try {
    if (!(await isGroupMember(groupId, req.user.id))) {
      return res.status(403).json({ message: 'You are not a member of this group.' });
    }

    const memberCheck = await pool.query(
      'SELECT COUNT(*)::int AS count FROM group_members WHERE group_id = $1 AND user_id = ANY($2::int[])',
      [groupId, participantIds]
    );
    if (memberCheck.rows[0].count !== participantIds.length) {
      return res.status(400).json({ message: 'Everyone in the split must be a member of this group.' });
    }
  } catch (err) {
    return next(err);
  }

  const ordered = creatorFirst(participantIds, req.user.id);
  const shares = splitEqually(totalPaise, ordered.length);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const expenseResult = await client.query(
      `INSERT INTO expenses (group_id, description, total_amount, created_by)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [groupId, description || null, paiseToRupees(totalPaise), req.user.id]
    );
    const expenseId = expenseResult.rows[0].id;

    const groupResult = await client.query(
      `SELECT g.name, ARRAY_AGG(m.user_id) AS member_ids
         FROM expense_groups g JOIN group_members m ON m.group_id = g.id
        WHERE g.id = $1 GROUP BY g.name`,
      [groupId]
    );
    const { name: groupName, member_ids: memberIds } = groupResult.rows[0];
    const label = expenseLabel(null, description, groupName);

    // Every selected participant (the creator too, if selected) starts as pending
    // and completes their own share with the Pay button.
    for (let i = 0; i < ordered.length; i++) {
      await client.query(
        `INSERT INTO expense_participants (expense_id, user_id, share_amount, status)
         VALUES ($1, $2, $3, 'pending')`,
        [expenseId, ordered[i], paiseToRupees(shares[i])]
      );
    }

    // --- notifications ---
    // People in the split get a payment request for their share.
    const requests = [];
    for (let i = 0; i < ordered.length; i++) {
      if (ordered[i] === req.user.id) continue;
      requests.push({
        user_id: ordered[i],
        type: 'payment_request',
        message: `${req.user.full_name} requested ${rupees(paiseToRupees(shares[i]))} for ${label}`,
        group_id: groupId,
        expense_id: expenseId,
        actor_id: req.user.id,
      });
    }
    // Other group members (not in the split) just hear about the new expense.
    const onlyInformed = memberIds.filter((id) => id !== req.user.id && !ordered.includes(id));
    const informs = onlyInformed.map((userId) => ({
      user_id: userId,
      type: 'expense_created',
      message: `${req.user.full_name} added ${label} (${rupees(paiseToRupees(totalPaise))}) in ${groupName}`,
      group_id: groupId,
      expense_id: expenseId,
      actor_id: req.user.id,
    }));
    await notify(client, [...requests, ...informs]);

    await client.query('COMMIT');
    res.status(201).json({ id: expenseId, message: 'Expense created and shared.' });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// PUT /api/expenses/:id
// { description (optional), total_amount, participant_ids: [..] }
// Only the creator can edit. Shares are split again when the amount or the people change.
// Once anyone has paid, the amount and the people are locked (paid records are never
// changed), but the description can still be edited.
// An older expense keeps its title; it is no longer edited from the form.
router.put('/:id', async (req, res, next) => {
  const expenseId = Number(req.params.id);
  const description = (req.body.description || '').trim();
  const totalPaise = toPaise(req.body.total_amount);
  const participantIds = parseIdList(req.body.participant_ids);

  if (!Number.isInteger(expenseId) || expenseId <= 0) {
    return res.status(400).json({ message: 'Invalid expense id.' });
  }
  const problem = checkExpenseFields(description, totalPaise, participantIds);
  if (problem) {
    return res.status(400).json({ message: problem });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Lock the expense and all its shares, so a payment cannot happen halfway through the edit.
    const expenseResult = await client.query(
      `SELECT e.id, e.group_id, e.title, e.total_amount, e.created_by, g.name AS group_name
         FROM expenses e JOIN expense_groups g ON g.id = e.group_id
        WHERE e.id = $1
          FOR UPDATE OF e`,
      [expenseId]
    );
    if (expenseResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Expense not found.' });
    }
    const expense = expenseResult.rows[0];
    if (expense.created_by !== req.user.id) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: 'Only the person who created this expense can edit it.' });
    }

    const currentResult = await client.query(
      'SELECT id, user_id, share_amount, status FROM expense_participants WHERE expense_id = $1 FOR UPDATE',
      [expenseId]
    );
    const current = currentResult.rows;
    const currentIds = current.map((p) => p.user_id);

    const amountChanged = toPaise(expense.total_amount) !== totalPaise;
    const peopleChanged =
      currentIds.length !== participantIds.length ||
      participantIds.some((id) => !currentIds.includes(id));
    const paidCount = current.filter((p) => p.status === 'paid').length;

    if ((amountChanged || peopleChanged) && paidCount > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        message: `${paidCount} ${paidCount === 1 ? 'person has' : 'people have'} already paid, so the amount and the people in the split can no longer be changed. You can still edit the description.`,
      });
    }

    if (peopleChanged) {
      const memberCheck = await client.query(
        'SELECT COUNT(*)::int AS count FROM group_members WHERE group_id = $1 AND user_id = ANY($2::int[])',
        [expense.group_id, participantIds]
      );
      if (memberCheck.rows[0].count !== participantIds.length) {
        await client.query('ROLLBACK');
        return res.status(400).json({ message: 'Everyone in the split must be a member of this group.' });
      }
    }

    await client.query(
      'UPDATE expenses SET description = $1, total_amount = $2 WHERE id = $3',
      [description || null, paiseToRupees(totalPaise), expenseId]
    );
    const label = expenseLabel(expense.title, description, expense.group_name);

    // Split again. Only reached when nobody has paid, so every share here is still pending.
    const notifications = [];
    if (amountChanged || peopleChanged) {
      const ordered = creatorFirst(participantIds, expense.created_by);
      const shares = splitEqually(totalPaise, ordered.length);

      // People taken out of the split lose their (unpaid) share.
      await client.query(
        'DELETE FROM expense_participants WHERE expense_id = $1 AND NOT (user_id = ANY($2::int[]))',
        [expenseId, ordered]
      );

      for (let i = 0; i < ordered.length; i++) {
        const userId = ordered[i];
        const newShare = paiseToRupees(shares[i]);
        const old = current.find((p) => p.user_id === userId);

        if (old) {
          await client.query(
            'UPDATE expense_participants SET share_amount = $1 WHERE id = $2',
            [newShare, old.id]
          );
        } else {
          await client.query(
            `INSERT INTO expense_participants (expense_id, user_id, share_amount, status)
             VALUES ($1, $2, $3, 'pending')`,
            [expenseId, userId, newShare]
          );
        }

        // Tell people (other than the creator) about a new or changed share.
        const shareChanged = !old || toPaise(old.share_amount) !== shares[i];
        if (userId !== req.user.id && shareChanged) {
          notifications.push({
            user_id: userId,
            type: 'payment_request',
            message: old
              ? `${req.user.full_name} updated ${label}: your share is now ${rupees(newShare)}`
              : `${req.user.full_name} requested ${rupees(newShare)} for ${label}`,
            group_id: expense.group_id,
            expense_id: expenseId,
            actor_id: req.user.id,
          });
        }
      }
    }
    await notify(client, notifications);

    await client.query('COMMIT');
    res.json({
      id: expenseId,
      resplit: amountChanged || peopleChanged,
      message: amountChanged || peopleChanged ? 'Expense updated and shares recalculated.' : 'Expense updated.',
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// DELETE /api/expenses/:id
// Only the creator can delete, and only while nobody has paid: completed payments
// are never removed (there is no refund system). Deleting also removes the shares
// and the expense's notifications (ON DELETE CASCADE).
router.delete('/:id', async (req, res, next) => {
  const expenseId = Number(req.params.id);
  if (!Number.isInteger(expenseId) || expenseId <= 0) {
    return res.status(400).json({ message: 'Invalid expense id.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Lock the expense and its shares, so nobody can pay while it is being deleted.
    const expenseResult = await client.query(
      'SELECT id, group_id, created_by FROM expenses WHERE id = $1 FOR UPDATE',
      [expenseId]
    );
    if (expenseResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Expense not found.' });
    }
    const expense = expenseResult.rows[0];
    if (expense.created_by !== req.user.id) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: 'Only the person who created this expense can delete it.' });
    }

    await client.query('SELECT id FROM expense_participants WHERE expense_id = $1 FOR UPDATE', [expenseId]);
    const paidResult = await client.query(
      'SELECT COUNT(*)::int AS count FROM payments WHERE expense_id = $1',
      [expenseId]
    );
    const paidCount = paidResult.rows[0].count;
    if (paidCount > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        message: `This expense can't be deleted because ${paidCount} ${paidCount === 1 ? 'payment has' : 'payments have'} already been made.`,
      });
    }

    await client.query('DELETE FROM expenses WHERE id = $1', [expenseId]);
    await client.query('COMMIT');
    res.json({ group_id: expense.group_id, message: 'Expense deleted.' });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// GET /api/expenses/group/:groupId -> all expenses of a group with payment progress
router.get('/group/:groupId', async (req, res, next) => {
  const groupId = Number(req.params.groupId);
  if (!Number.isInteger(groupId) || groupId <= 0) {
    return res.status(400).json({ message: 'Invalid group id.' });
  }

  try {
    if (!(await isGroupMember(groupId, req.user.id))) {
      return res.status(403).json({ message: 'You are not a member of this group.' });
    }

    const result = await pool.query(
      `SELECT e.id, COALESCE(e.title, e.description, 'Expense in ' || g.name) AS title,
              e.total_amount, e.created_at,
              e.created_by, u.full_name AS created_by_name,
              COUNT(ep.id)::int                                        AS participant_count,
              COUNT(*) FILTER (WHERE ep.status = 'paid')::int          AS paid_count,
              MAX(ep.share_amount) FILTER (WHERE ep.user_id = $2)      AS my_share,
              MAX(ep.status)       FILTER (WHERE ep.user_id = $2)      AS my_status
         FROM expenses e
         JOIN users u                  ON u.id = e.created_by
         JOIN expense_groups g         ON g.id = e.group_id
         JOIN expense_participants ep  ON ep.expense_id = e.id
        WHERE e.group_id = $1
        GROUP BY e.id, u.full_name, g.name
        ORDER BY e.created_at DESC, e.id DESC`,
      [groupId, req.user.id]
    );
    res.json({ expenses: result.rows });
  } catch (err) {
    next(err);
  }
});

// GET /api/expenses/:id -> one expense with every participant's share and status
router.get('/:id', async (req, res, next) => {
  const expenseId = Number(req.params.id);
  if (!Number.isInteger(expenseId) || expenseId <= 0) {
    return res.status(400).json({ message: 'Invalid expense id.' });
  }

  try {
    const expenseResult = await pool.query(
      `SELECT e.id, e.group_id, COALESCE(e.title, e.description, 'Expense in ' || g.name) AS title,
              e.description, e.total_amount,
              e.created_at, e.created_by,
              u.full_name AS created_by_name,
              g.name AS group_name
         FROM expenses e
         JOIN users u          ON u.id = e.created_by
         JOIN expense_groups g ON g.id = e.group_id
        WHERE e.id = $1`,
      [expenseId]
    );
    if (expenseResult.rows.length === 0) {
      return res.status(404).json({ message: 'Expense not found.' });
    }
    const expense = expenseResult.rows[0];

    // Group members can view it, and so can anyone in the split who has since left the group.
    if (!(await isGroupMember(expense.group_id, req.user.id))) {
      const inSplit = await pool.query(
        'SELECT 1 FROM expense_participants WHERE expense_id = $1 AND user_id = $2',
        [expenseId, req.user.id]
      );
      if (inSplit.rows.length === 0) {
        return res.status(403).json({ message: 'You are not a member of this group.' });
      }
    }

    const participantsResult = await pool.query(
      `SELECT u.id, u.full_name, u.email,
              ep.share_amount, ep.status, ep.paid_at,
              p.id AS payment_id
         FROM expense_participants ep
         JOIN users u         ON u.id = ep.user_id
         LEFT JOIN payments p ON p.participant_id = ep.id
        WHERE ep.expense_id = $1
        ORDER BY (u.id = $2) DESC, ep.status DESC, u.full_name`,
      [expenseId, expense.created_by]
    );

    res.json({ expense, participants: participantsResult.rows });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
