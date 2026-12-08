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

async function isGroupMember(groupId, userId) {
  const result = await pool.query(
    'SELECT 1 FROM group_members WHERE group_id = $1 AND user_id = $2',
    [groupId, userId]
  );
  return result.rows.length > 0;
}

// Today's date as YYYY-MM-DD in local time
function todayString() {
  const now = new Date();
  const offset = now.getTimezoneOffset() * 60000;
  return new Date(now - offset).toISOString().slice(0, 10);
}

// ---------- routes ----------

// POST /api/expenses
// { group_id, title, location, description, total_amount, expense_date, participant_ids: [..] }
router.post('/', async (req, res, next) => {
  const groupId = Number(req.body.group_id);
  const title = (req.body.title || '').trim();
  const location = (req.body.location || '').trim();
  const description = (req.body.description || '').trim();
  const totalPaise = toPaise(req.body.total_amount);
  const expenseDate = req.body.expense_date || todayString();
  const participantIds = parseIdList(req.body.participant_ids);

  // --- validation ---
  if (!Number.isInteger(groupId) || groupId <= 0) {
    return res.status(400).json({ message: 'Choose a valid group.' });
  }
  if (title.length < 2 || title.length > 80) {
    return res.status(400).json({ message: 'Title must be 2 to 80 characters.' });
  }
  if (location.length > 100) {
    return res.status(400).json({ message: 'Location can be at most 100 characters.' });
  }
  if (description.length > 255) {
    return res.status(400).json({ message: 'Description can be at most 255 characters.' });
  }
  if (totalPaise === null) {
    return res.status(400).json({ message: 'Enter the amount as a number with up to 2 decimals, e.g. 2500 or 2500.50.' });
  }
  if (totalPaise <= 0) {
    return res.status(400).json({ message: 'Amount must be more than ₹0.' });
  }
  if (totalPaise > MAX_AMOUNT_PAISE) {
    return res.status(400).json({ message: 'Amount can be at most ₹10,00,000.' });
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(expenseDate) || Number.isNaN(Date.parse(expenseDate))) {
    return res.status(400).json({ message: 'Enter a valid date.' });
  }
  if (expenseDate > todayString()) {
    return res.status(400).json({ message: 'Expense date cannot be in the future.' });
  }
  if (!participantIds || participantIds.length < 2) {
    return res.status(400).json({ message: 'Select at least 2 people to split with.' });
  }
  if (totalPaise < participantIds.length) {
    return res.status(400).json({ message: 'Amount is too small to split between these people.' });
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

  // Creator first, so any leftover paisa from rounding goes to the person who paid the bill.
  const ordered = [
    ...participantIds.filter((id) => id === req.user.id),
    ...participantIds.filter((id) => id !== req.user.id),
  ];
  const shares = splitEqually(totalPaise, ordered.length);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const expenseResult = await client.query(
      `INSERT INTO expenses (group_id, title, location, description, total_amount, expense_date, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [groupId, title, location || null, description || null, paiseToRupees(totalPaise), expenseDate, req.user.id]
    );
    const expenseId = expenseResult.rows[0].id;

    for (let i = 0; i < ordered.length; i++) {
      // The creator already paid the bill, so their own share is marked paid.
      const isCreator = ordered[i] === req.user.id;
      await client.query(
        `INSERT INTO expense_participants (expense_id, user_id, share_amount, status, paid_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [expenseId, ordered[i], paiseToRupees(shares[i]), isCreator ? 'paid' : 'pending', isCreator ? new Date() : null]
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
        message: `${req.user.full_name} requested ${rupees(paiseToRupees(shares[i]))} for ${title}`,
        group_id: groupId,
        expense_id: expenseId,
        actor_id: req.user.id,
      });
    }
    // Other group members (not in the split) just hear about the new expense.
    const groupResult = await client.query(
      `SELECT g.name, ARRAY_AGG(m.user_id) AS member_ids
         FROM expense_groups g JOIN group_members m ON m.group_id = g.id
        WHERE g.id = $1 GROUP BY g.name`,
      [groupId]
    );
    const { name: groupName, member_ids: memberIds } = groupResult.rows[0];
    const onlyInformed = memberIds.filter((id) => id !== req.user.id && !ordered.includes(id));
    const informs = onlyInformed.map((userId) => ({
      user_id: userId,
      type: 'expense_created',
      message: `${req.user.full_name} added ${title} (${rupees(paiseToRupees(totalPaise))}) in ${groupName}`,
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
      `SELECT e.id, e.title, e.location, e.total_amount, e.expense_date, e.created_at,
              e.created_by, u.full_name AS created_by_name,
              COUNT(ep.id)::int                                        AS participant_count,
              COUNT(*) FILTER (WHERE ep.status = 'paid')::int          AS paid_count,
              COALESCE(SUM(ep.share_amount) FILTER (WHERE ep.status = 'paid'), 0) AS paid_amount,
              MAX(ep.share_amount) FILTER (WHERE ep.user_id = $2)      AS my_share,
              MAX(ep.status)       FILTER (WHERE ep.user_id = $2)      AS my_status
         FROM expenses e
         JOIN users u                  ON u.id = e.created_by
         JOIN expense_participants ep  ON ep.expense_id = e.id
        WHERE e.group_id = $1
        GROUP BY e.id, u.full_name
        ORDER BY e.expense_date DESC, e.id DESC`,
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
      `SELECT e.id, e.group_id, e.title, e.location, e.description, e.total_amount,
              e.expense_date, e.created_at, e.created_by,
              u.full_name AS created_by_name, u.upi_id AS created_by_upi,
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

    if (!(await isGroupMember(expense.group_id, req.user.id))) {
      return res.status(403).json({ message: 'You are not a member of this group.' });
    }

    const participantsResult = await pool.query(
      `SELECT u.id, u.username, u.full_name, u.upi_id,
              ep.share_amount, ep.status, ep.paid_at,
              p.id AS payment_id, p.method AS payment_method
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
