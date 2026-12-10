// Group related API routes: /api/groups/...
const express = require('express');
const pool = require('../db');
const requireUser = require('../middleware/auth');
const { notify } = require('../notify');

const router = express.Router();
router.use(requireUser); // every group route needs a logged-in user
// There is only one role (User). The person who created a group can also remove other
// members and delete the group. A deleted group is only marked (deleted_at), so its past
// expenses and payments stay in everyone's history; the group itself disappears.

// ---------- helpers ----------

// Turns [3, "5", 3] into [3, 5]. Returns null if anything is not a valid id.
function parseIdList(value) {
  if (!Array.isArray(value)) return null;
  const ids = value.map(Number);
  if (ids.some((id) => !Number.isInteger(id) || id <= 0)) return null;
  return [...new Set(ids)];
}

// true when the user is a member of the group (and the group has not been deleted)
async function isMember(groupId, userId) {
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

// Checks that every id belongs to a registered user.
async function allUsersExist(ids) {
  if (ids.length === 0) return true;
  const result = await pool.query('SELECT COUNT(*)::int AS count FROM users WHERE id = ANY($1::int[])', [ids]);
  return result.rows[0].count === ids.length;
}

// ---------- routes ----------

// GET /api/groups -> groups the logged-in user belongs to
router.get('/', async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT g.id, g.name, g.created_at, g.created_by,
              creator.full_name AS created_by_name,
              (SELECT COUNT(*) FROM group_members m WHERE m.group_id = g.id)::int AS member_count
         FROM expense_groups g
         JOIN group_members me ON me.group_id = g.id AND me.user_id = $1
         JOIN users creator     ON creator.id = g.created_by
        WHERE g.deleted_at IS NULL
        ORDER BY g.created_at DESC, g.id DESC`,
      [req.user.id]
    );
    res.json({ groups: result.rows });
  } catch (err) {
    next(err);
  }
});

// POST /api/groups  { name, member_ids: [..] }
router.post('/', async (req, res, next) => {
  const name = (req.body.name || '').trim();
  const memberIds = parseIdList(req.body.member_ids || []);

  // --- validation ---
  if (name.length < 2 || name.length > 60) {
    return res.status(400).json({ message: 'Group name must be 2 to 60 characters.' });
  }
  if (!memberIds) {
    return res.status(400).json({ message: 'Member list is invalid.' });
  }

  // The creator is always added as a member, so remove them from the list.
  const otherMembers = memberIds.filter((id) => id !== req.user.id);
  if (otherMembers.length === 0) {
    return res.status(400).json({ message: 'Add at least one other member to the group.' });
  }

  try {
    if (!(await allUsersExist(otherMembers))) {
      return res.status(400).json({ message: 'One or more selected members do not exist.' });
    }
  } catch (err) {
    return next(err);
  }

  const client = await pool.connect();
  try {
    // A transaction: either the group AND all members are saved, or nothing is.
    await client.query('BEGIN');

    const groupResult = await client.query(
      `INSERT INTO expense_groups (name, created_by) VALUES ($1, $2) RETURNING id`,
      [name, req.user.id]
    );
    const groupId = groupResult.rows[0].id;

    // The creator plus everyone they selected
    await client.query(
      `INSERT INTO group_members (group_id, user_id) SELECT $1, UNNEST($2::int[])`,
      [groupId, [req.user.id, ...otherMembers]]
    );

    // Tell every added member about their new group
    await notify(client, otherMembers.map((userId) => ({
      user_id: userId,
      type: 'group_added',
      message: `${req.user.full_name} added you to ${name}`,
      group_id: groupId,
      actor_id: req.user.id,
    })));

    await client.query('COMMIT');
    res.status(201).json({ id: groupId, message: 'Group created.' });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// GET /api/groups/:id -> group details + members (members only)
router.get('/:id', async (req, res, next) => {
  const groupId = Number(req.params.id);
  if (!Number.isInteger(groupId) || groupId <= 0) {
    return res.status(400).json({ message: 'Invalid group id.' });
  }

  try {
    const groupResult = await pool.query(
      `SELECT g.id, g.name, g.created_at, g.created_by,
              creator.full_name AS created_by_name
         FROM expense_groups g
         JOIN users creator ON creator.id = g.created_by
        WHERE g.id = $1 AND g.deleted_at IS NULL`,
      [groupId]
    );
    if (groupResult.rows.length === 0) {
      return res.status(404).json({ message: 'Group not found.' });
    }

    if (!(await isMember(groupId, req.user.id))) {
      return res.status(403).json({ message: 'You are not a member of this group.' });
    }

    const membersResult = await pool.query(
      `SELECT u.id, u.full_name, u.email
         FROM group_members m
         JOIN users u ON u.id = m.user_id
        WHERE m.group_id = $1
        ORDER BY m.joined_at, u.full_name`,
      [groupId]
    );

    res.json({ group: groupResult.rows[0], members: membersResult.rows });
  } catch (err) {
    next(err);
  }
});

// POST /api/groups/:id/members  { user_ids: [..] } -> any group member can add people
router.post('/:id/members', async (req, res, next) => {
  const groupId = Number(req.params.id);
  const userIds = parseIdList(req.body.user_ids);

  if (!Number.isInteger(groupId) || groupId <= 0) {
    return res.status(400).json({ message: 'Invalid group id.' });
  }
  if (!userIds || userIds.length === 0) {
    return res.status(400).json({ message: 'Select at least one person to add.' });
  }

  try {
    if (!(await isMember(groupId, req.user.id))) {
      return denyGroup(res, groupId);
    }
    if (!(await allUsersExist(userIds))) {
      return res.status(400).json({ message: 'One or more selected people do not exist.' });
    }

    const existing = await pool.query(
      `SELECT u.full_name FROM group_members m JOIN users u ON u.id = m.user_id
        WHERE m.group_id = $1 AND m.user_id = ANY($2::int[])`,
      [groupId, userIds]
    );
    if (existing.rows.length > 0) {
      const names = existing.rows.map((r) => r.full_name).join(', ');
      return res.status(400).json({ message: `Already in this group: ${names}.` });
    }
  } catch (err) {
    return next(err);
  }

  // Add the members and their notifications together in one transaction
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // FOR SHARE: the group cannot be deleted while members are being added.
    const groupResult = await client.query(
      'SELECT name FROM expense_groups WHERE id = $1 AND deleted_at IS NULL FOR SHARE',
      [groupId]
    );
    if (groupResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Group not found.' });
    }
    const groupName = groupResult.rows[0].name;

    await client.query(
      `INSERT INTO group_members (group_id, user_id) SELECT $1, UNNEST($2::int[])`,
      [groupId, userIds]
    );

    await notify(client, userIds.map((userId) => ({
      user_id: userId,
      type: 'group_added',
      message: `${req.user.full_name} added you to ${groupName}`,
      group_id: groupId,
      actor_id: req.user.id,
    })));

    await client.query('COMMIT');
    const added = userIds.length;
    res.status(201).json({ message: `${added} member${added > 1 ? 's' : ''} added.` });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// DELETE /api/groups/:id/members/:userId -> only the group's creator can remove another member;
// any other member can remove themselves (leave the group). The creator can't leave: they
// manage the group, so they delete it instead once everyone has paid.
// Blocked while that person still has money to settle in this group, so no pending
// payment is left without a member behind it. The last member cannot be removed.
router.delete('/:id/members/:userId', async (req, res, next) => {
  const groupId = Number(req.params.id);
  const userId = Number(req.params.userId);

  if (!Number.isInteger(groupId) || groupId <= 0 || !Number.isInteger(userId) || userId <= 0) {
    return res.status(400).json({ message: 'Invalid group or member id.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Lock the group so two removals cannot both pass the "last member" check.
    const groupResult = await client.query(
      'SELECT name, created_by FROM expense_groups WHERE id = $1 AND deleted_at IS NULL FOR UPDATE',
      [groupId]
    );
    if (groupResult.rows.length === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Group not found.' });
    }
    const groupName = groupResult.rows[0].name;
    const groupCreatorId = groupResult.rows[0].created_by;

    const membersResult = await client.query(
      `SELECT m.user_id, u.full_name FROM group_members m JOIN users u ON u.id = m.user_id
        WHERE m.group_id = $1`,
      [groupId]
    );
    const members = membersResult.rows;
    if (!members.some((m) => m.user_id === req.user.id)) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: 'You are not a member of this group.' });
    }
    const target = members.find((m) => m.user_id === userId);
    if (!target) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'This person is not a member of this group.' });
    }
    if (members.length === 1) {
      await client.query('ROLLBACK');
      return res.status(400).json({ message: 'The last member of a group cannot be removed.' });
    }

    const isSelf = userId === req.user.id;

    if (isSelf && userId === groupCreatorId) {
      await client.query('ROLLBACK');
      return res.status(403).json({
        message: "You created this group, so you can't leave it. You can delete the group once everyone has paid.",
      });
    }

    // Removing someone else is only allowed for the person who created the group.
    if (!isSelf && req.user.id !== groupCreatorId) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: 'Only the person who created this group can remove members.' });
    }

    // Unsettled money 1: a share they still have to pay in this group
    const owesResult = await client.query(
      `SELECT COUNT(*)::int AS count
         FROM expense_participants ep JOIN expenses e ON e.id = ep.expense_id
        WHERE e.group_id = $1 AND ep.user_id = $2 AND ep.status = 'pending'`,
      [groupId, userId]
    );
    const unpaid = owesResult.rows[0].count;
    if (unpaid > 0) {
      await client.query('ROLLBACK');
      const shares = unpaid === 1 ? '1 unpaid share' : `${unpaid} unpaid shares`;
      return res.status(409).json({
        message: isSelf
          ? `You still have ${shares} in this group. Pay ${unpaid === 1 ? 'it' : 'them'} before leaving.`
          : `${target.full_name} still has ${shares} in this group, so they can't be removed yet.`,
      });
    }

    // Unsettled money 2: an expense they created where someone still owes them
    const owedResult = await client.query(
      `SELECT COUNT(DISTINCT e.id)::int AS count
         FROM expenses e JOIN expense_participants ep ON ep.expense_id = e.id
        WHERE e.group_id = $1 AND e.created_by = $2 AND ep.status = 'pending'`,
      [groupId, userId]
    );
    const owedCount = owedResult.rows[0].count;
    if (owedCount > 0) {
      await client.query('ROLLBACK');
      const expensesText = owedCount === 1 ? 'an expense' : `${owedCount} expenses`;
      const verb = owedCount === 1 ? 'is' : 'are';
      return res.status(409).json({
        message: isSelf
          ? `You created ${expensesText} in this group that ${verb} not fully paid yet. You can leave once everyone has paid.`
          : `${target.full_name} created ${expensesText} in this group that ${verb} not fully paid yet, so they can't be removed until everyone has paid.`,
      });
    }

    await client.query('DELETE FROM group_members WHERE group_id = $1 AND user_id = $2', [groupId, userId]);

    // Tell the removed person (not needed when they left on their own).
    // No group link: they can no longer open the group.
    if (!isSelf) {
      await notify(client, [{
        user_id: userId,
        type: 'group_removed',
        message: `${req.user.full_name} removed you from ${groupName}`,
        actor_id: req.user.id,
      }]);
    }

    await client.query('COMMIT');
    res.json({
      left: isSelf,
      message: isSelf ? `You left ${groupName}.` : `${target.full_name} was removed from the group.`,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// DELETE /api/groups/:id -> delete a group. Only the person who created it can, and only
// when every share of every expense in the group has been paid.
// The group is marked deleted (not erased): it disappears for everyone, no expenses or
// members can be added any more, but past expenses, payments and receipts stay in history.
router.delete('/:id', async (req, res, next) => {
  const groupId = Number(req.params.id);
  if (!Number.isInteger(groupId) || groupId <= 0) {
    return res.status(400).json({ message: 'Invalid group id.' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // FOR UPDATE: nobody can add an expense or a member while the group is being deleted.
    const groupResult = await client.query(
      'SELECT name, created_by FROM expense_groups WHERE id = $1 AND deleted_at IS NULL FOR UPDATE',
      [groupId]
    );
    const group = groupResult.rows[0];
    if (!group || !(await isMemberInTx(client, groupId, req.user.id))) {
      await client.query('ROLLBACK');
      return res.status(404).json({ message: 'Group not found.' });
    }
    if (group.created_by !== req.user.id) {
      await client.query('ROLLBACK');
      return res.status(403).json({ message: 'Only the person who created this group can delete it.' });
    }

    // Lock the group's shares too, then count what is still unpaid.
    const pendingResult = await client.query(
      `SELECT ep.id FROM expense_participants ep JOIN expenses e ON e.id = ep.expense_id
        WHERE e.group_id = $1 AND ep.status = 'pending'
          FOR UPDATE OF ep`,
      [groupId]
    );
    const pending = pendingResult.rows.length;
    if (pending > 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({
        message: `This group can't be deleted yet: ${pending} ${pending === 1 ? 'share is' : 'shares are'} still unpaid. You can delete it once everyone has paid.`,
      });
    }

    await client.query('UPDATE expense_groups SET deleted_at = NOW() WHERE id = $1', [groupId]);

    // Tell the other members. No group link: the group can no longer be opened.
    const others = await client.query(
      'SELECT user_id FROM group_members WHERE group_id = $1 AND user_id <> $2',
      [groupId, req.user.id]
    );
    await notify(client, others.rows.map((r) => ({
      user_id: r.user_id,
      type: 'group_removed',
      message: `${req.user.full_name} deleted the group ${group.name}`,
      actor_id: req.user.id,
    })));

    await client.query('COMMIT');
    res.json({ message: `${group.name} was deleted. Its past expenses and payments are still in your history.` });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

async function isMemberInTx(client, groupId, userId) {
  const result = await client.query(
    'SELECT 1 FROM group_members WHERE group_id = $1 AND user_id = $2',
    [groupId, userId]
  );
  return result.rows.length > 0;
}

module.exports = router;
