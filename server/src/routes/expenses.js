// Expense related API routes: /api/expenses/...
const express = require('express');
const pool = require('../db');
const requireUser = require('../middleware/auth');
const { notify, rupees } = require('../notify');
const { SPLIT_METHODS, toPaise, paiseToRupees, calculateShares } = require('../split');

const router = express.Router();
router.use(requireUser); // every expense route needs a logged-in user

const MAX_AMOUNT_PAISE = 1000000 * 100; // ₹10,00,000 expressed in paise

// ---------- helpers ----------

function parseIdList(value) {
  if (!Array.isArray(value)) return null;
  const ids = value.map(Number);
  if (ids.some((id) => !Number.isInteger(id) || id <= 0)) return null;
  return [...new Set(ids)];
}

// Checks the fields shared by "create" and "edit".
// Returns an error message, or '' when everything is valid.
// creatorId: the person creating / editing. Their own share is never paid, so the split
// needs at least one other person who pays.
function checkExpenseFields(description, totalPaise, participantIds, splitMethod, creatorId) {
  if (description.length > 255) return 'Description can be at most 255 characters.';
  if (totalPaise === null) return 'Enter the amount as a number with up to 2 decimals, e.g. 2500 or 2500.50.';
  if (totalPaise <= 0) return 'Amount must be more than ₹0.';
  if (totalPaise > MAX_AMOUNT_PAISE) return 'Amount can be at most ₹10,00,000.';
  if (!participantIds || participantIds.length < 1) return 'Select at least 1 person to split with.';
  if (!participantIds.some((id) => id !== creatorId)) {
    return 'Select at least one person other than you: your own share is never paid.';
  }
  if (!SPLIT_METHODS.includes(splitMethod)) return 'Choose a valid split method.';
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

// Status a new share starts with: the creator's own share is 'own' (no payment needed),
// everyone else's is 'pending' until they pay.
function shareStatus(userId, creatorId) {
  return userId === creatorId ? 'own' : 'pending';
}

// Who may see an expense: the person who created it and the people in its split.
// Other group members (people left out of the split) must not see it at all.
// SQL condition for the expense alias `e` and the user id parameter `$n`:
function canSeeExpenseSql(param) {
  return `(e.created_by = ${param} OR EXISTS (SELECT 1 FROM expense_participants vis
                    WHERE vis.expense_id = e.id AND vis.user_id = ${param}))`;
}

async function isInSplit(db, expenseId, userId) {
  const result = await db.query(
    'SELECT 1 FROM expense_participants WHERE expense_id = $1 AND user_id = $2',
    [expenseId, userId]
  );
  return result.rows.length > 0;
}

// true when the user is a member of the group and the group has not been deleted
async function isGroupMember(groupId, userId) {
  const result = await pool.query(
    `SELECT 1 FROM group_members m JOIN expense_groups g ON g.id = m.group_id
      WHERE m.group_id = $1 AND m.user_id = $2 AND g.deleted_at IS NULL`,
    [groupId, userId]
  );
  return result.rows.length > 0;
}

// Answer for a user who can't use a group: 404 when the group was deleted (or never
// existed), otherwise 403 because they are not a member.
async function denyGroup(res, groupId) {
  const result = await pool.query('SELECT 1 FROM expense_groups WHERE id = $1 AND deleted_at IS NULL', [groupId]);
  return result.rows.length === 0
    ? res.status(404).json({ message: 'This group was deleted or does not exist.' })
    : res.status(403).json({ message: 'You are not a member of this group.' });
}

// ---------- routes ----------

// POST /api/expenses
// { group_id, description (optional), total_amount, participant_ids: [..], split_method,
//   split_values: { [userId]: amount (manual), weight (weighted) or % (percentage) } }
router.post('/', async (req, res, next) => {
  const groupId = Number(req.body.group_id);
  const description = (req.body.description || '').trim();
  const totalPaise = toPaise(req.body.total_amount);
  const participantIds = parseIdList(req.body.participant_ids);
  const splitMethod = req.body.split_method ?? 'equal';

  // --- validation ---
  if (!Number.isInteger(groupId) || groupId <= 0) {
    return res.status(400).json({ message: 'Choose a valid group.' });
  }
  const problem = checkExpenseFields(description, totalPaise, participantIds, splitMethod, req.user.id);
  if (problem) {
    return res.status(400).json({ message: problem });
  }

  // Creator first (if selected), so any leftover paisa from rounding goes to them.
  const ordered = creatorFirst(participantIds, req.user.id);
  const split = calculateShares(splitMethod, totalPaise, ordered, req.body.split_values);
  if (split.error) {
    return res.status(400).json({ message: split.error });
  }
  const { shares, splitValues } = split;

  try {
    if (!(await isGroupMember(groupId, req.user.id))) {
      return denyGroup(res, groupId);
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

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // FOR SHARE: the group cannot be deleted while this expense is being added.
    const liveGroup = await client.query(
      'SELECT 1 FROM expense_groups WHERE id = $1 AND deleted_at IS NULL FOR SHARE',
      [groupId]
    );
    if (liveGroup.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Group not found.' });
    }

    const expenseResult = await client.query(
      `INSERT INTO expenses (group_id, description, total_amount, created_by, split_method)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [groupId, description || null, paiseToRupees(totalPaise), req.user.id, splitMethod]
    );
    const expenseId = expenseResult.rows[0].id;

    const groupResult = await client.query('SELECT name FROM expense_groups WHERE id = $1', [groupId]);
    const groupName = groupResult.rows[0].name;
    const label = expenseLabel(null, description, groupName);

    // Every selected participant starts as pending and pays with the Pay button.
    // The creator (if selected) keeps their share, but it is marked 'own': they paid
    // the bill, so there is nothing for them to pay or for anyone to collect.
    for (let i = 0; i < ordered.length; i++) {
      await client.query(
        `INSERT INTO expense_participants (expense_id, user_id, share_amount, split_value, status)
         VALUES ($1, $2, $3, $4, $5)`,
        [expenseId, ordered[i], paiseToRupees(shares[i]), splitValues[i], shareStatus(ordered[i], req.user.id)]
      );
    }

    // --- notifications ---
    // Only people in the split get a payment request for their share. Group members who
    // were left out are not told about the expense at all (privacy).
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
    await notify(client, requests);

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
// { description (optional), total_amount, participant_ids: [..], split_method, split_values }
// Only the creator can edit. Shares are split again when the amount, the people or the
// split method change. Once anyone has paid, those are locked (paid records are never
// changed), but the description can still be edited.
// An older expense keeps its title; it is no longer edited from the form.
router.put('/:id', async (req, res, next) => {
  const expenseId = Number(req.params.id);
  const description = (req.body.description || '').trim();
  const totalPaise = toPaise(req.body.total_amount);
  const participantIds = parseIdList(req.body.participant_ids);
  const splitMethod = req.body.split_method ?? 'equal';

  if (!Number.isInteger(expenseId) || expenseId <= 0) {
    return res.status(400).json({ message: 'Invalid expense id.' });
  }
  const problem = checkExpenseFields(description, totalPaise, participantIds, splitMethod, req.user.id);
  if (problem) {
    return res.status(400).json({ message: problem });
  }

  // Only the creator can edit (checked below), so the creator is the logged-in user.
  const ordered = creatorFirst(participantIds, req.user.id);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Lock the expense and all its shares, so a payment cannot happen halfway through the edit.
    const expenseResult = await client.query(
      `SELECT e.id, e.group_id, e.title, e.total_amount, e.created_by, e.split_method,
              g.name AS group_name, g.deleted_at AS group_deleted_at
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
      const inSplit = await isInSplit(client, expenseId, req.user.id);
      await client.query('ROLLBACK');
      return inSplit
        ? res.status(403).json({ message: 'Only the person who created this expense can edit it.' })
        : res.status(404).json({ message: 'Expense not found.' });
    }
    if (expense.group_deleted_at) {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: 'This group was deleted, so its expenses can no longer be changed.' });
    }

    const currentResult = await client.query(
      'SELECT id, user_id, share_amount, split_value, status FROM expense_participants WHERE expense_id = $1 FOR UPDATE',
      [expenseId]
    );
    const current = currentResult.rows;
    const currentIds = current.map((p) => p.user_id);

    const amountChanged = toPaise(expense.total_amount) !== totalPaise;
    const peopleChanged =
      currentIds.length !== participantIds.length ||
      participantIds.some((id) => !currentIds.includes(id));
    const methodChanged = expense.split_method !== splitMethod;
    const paidCount = current.filter((p) => p.status === 'paid').length;
    const lockedMessage = `${paidCount} ${paidCount === 1 ? 'person has' : 'people have'} already paid, so the amount, the people and how it is split can no longer be changed. You can still edit the description.`;

    // Checked before the split itself, so a paid expense always gets this clear message.
    if (paidCount > 0 && (amountChanged || peopleChanged || methodChanged)) {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: lockedMessage });
    }

    const split = calculateShares(splitMethod, totalPaise, ordered, req.body.split_values);
    if (split.error) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: split.error });
    }
    const { shares, splitValues } = split;

    // Same total, people and method, but someone's amount (or weight / %) is different.
    const sharesChanged = ordered.some((userId, i) => {
      const old = current.find((p) => p.user_id === userId);
      const oldValue = old && old.split_value !== null ? Number(old.split_value) : null;
      return !old || toPaise(old.share_amount) !== shares[i] || oldValue !== splitValues[i];
    });
    const resplit = amountChanged || peopleChanged || methodChanged || sharesChanged;

    if (resplit && paidCount > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ message: lockedMessage });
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
      'UPDATE expenses SET description = $1, total_amount = $2, split_method = $3 WHERE id = $4',
      [description || null, paiseToRupees(totalPaise), splitMethod, expenseId]
    );
    const label = expenseLabel(expense.title, description, expense.group_name);

    // Split again. Only reached when nobody has paid, so every share here is still pending
    // (or 'own' for the creator).
    const notifications = [];
    if (resplit) {

      // People taken out of the split lose their (unpaid) share, and their notifications
      // about this expense are removed, so they no longer see its amounts.
      await client.query(
        'DELETE FROM expense_participants WHERE expense_id = $1 AND NOT (user_id = ANY($2::int[]))',
        [expenseId, ordered]
      );
      await client.query(
        `DELETE FROM notifications
          WHERE expense_id = $1 AND user_id <> $2 AND NOT (user_id = ANY($3::int[]))`,
        [expenseId, expense.created_by, ordered]
      );

      for (let i = 0; i < ordered.length; i++) {
        const userId = ordered[i];
        const newShare = paiseToRupees(shares[i]);
        const old = current.find((p) => p.user_id === userId);

        if (old) {
          await client.query(
            'UPDATE expense_participants SET share_amount = $1, split_value = $2 WHERE id = $3',
            [newShare, splitValues[i], old.id]
          );
        } else {
          await client.query(
            `INSERT INTO expense_participants (expense_id, user_id, share_amount, split_value, status)
             VALUES ($1, $2, $3, $4, $5)`,
            [expenseId, userId, newShare, splitValues[i], shareStatus(userId, expense.created_by)]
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
      resplit,
      message: resplit ? 'Expense updated and shares recalculated.' : 'Expense updated.',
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
      const inSplit = await isInSplit(client, expenseId, req.user.id);
      await client.query('ROLLBACK');
      return inSplit
        ? res.status(403).json({ message: 'Only the person who created this expense can delete it.' })
        : res.status(404).json({ message: 'Expense not found.' });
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

// GET /api/expenses/group/:groupId -> the group's expenses that the user created or is part of,
// with payment progress. Expenses the user was left out of are not returned.
router.get('/group/:groupId', async (req, res, next) => {
  const groupId = Number(req.params.groupId);
  if (!Number.isInteger(groupId) || groupId <= 0) {
    return res.status(400).json({ message: 'Invalid group id.' });
  }

  try {
    if (!(await isGroupMember(groupId, req.user.id))) {
      return denyGroup(res, groupId);
    }

    const result = await pool.query(
      `SELECT e.id, COALESCE(e.title, e.description, 'Expense in ' || g.name) AS title,
              e.total_amount, e.created_at,
              e.created_by, u.full_name AS created_by_name,
              COUNT(*) FILTER (WHERE ep.status <> 'own')::int          AS participant_count,
              COUNT(*) FILTER (WHERE ep.status = 'paid')::int          AS paid_count,
              MAX(ep.share_amount) FILTER (WHERE ep.user_id = $2)      AS my_share,
              MAX(ep.status)       FILTER (WHERE ep.user_id = $2)      AS my_status
         FROM expenses e
         JOIN users u                  ON u.id = e.created_by
         JOIN expense_groups g         ON g.id = e.group_id
         JOIN expense_participants ep  ON ep.expense_id = e.id
        WHERE e.group_id = $1
          AND ${canSeeExpenseSql('$2')}
        GROUP BY e.id, u.full_name, g.name
        ORDER BY e.created_at DESC, e.id DESC`,
      [groupId, req.user.id]
    );
    res.json({ expenses: result.rows });
  } catch (err) {
    next(err);
  }
});

// GET /api/expenses/:id -> one expense with every participant's share and status.
// Only the creator and the people in the split can open it. Anyone else (including group
// members left out of the split) gets 404, so they can't even tell the expense exists.
router.get('/:id', async (req, res, next) => {
  const expenseId = Number(req.params.id);
  if (!Number.isInteger(expenseId) || expenseId <= 0) {
    return res.status(400).json({ message: 'Invalid expense id.' });
  }

  try {
    const expenseResult = await pool.query(
      `SELECT e.id, e.group_id, COALESCE(e.title, e.description, 'Expense in ' || g.name) AS title,
              e.description, e.total_amount, e.split_method,
              e.created_at, e.created_by,
              u.full_name AS created_by_name,
              g.name AS group_name, (g.deleted_at IS NOT NULL) AS group_deleted
         FROM expenses e
         JOIN users u          ON u.id = e.created_by
         JOIN expense_groups g ON g.id = e.group_id
        WHERE e.id = $1
          AND ${canSeeExpenseSql('$2')}`,
      [expenseId, req.user.id]
    );
    if (expenseResult.rows.length === 0) {
      return res.status(404).json({ message: 'Expense not found.' });
    }
    const expense = expenseResult.rows[0];

    const participantsResult = await pool.query(
      `SELECT u.id, u.full_name, u.email,
              ep.share_amount, ep.split_value, ep.status, ep.paid_at,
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
