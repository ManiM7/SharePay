// Group related API routes: /api/groups/...
const express = require('express');
const pool = require('../db');
const requireUser = require('../middleware/auth');
const { notify } = require('../notify');

const router = express.Router();
router.use(requireUser); // every group route needs a logged-in user

const GROUP_TYPES = ['Trip', 'Restaurant', 'Hotel', 'Home', 'Other'];

// ---------- helpers ----------

// Turns [3, "5", 3] into [3, 5]. Returns null if anything is not a valid id.
function parseIdList(value) {
  if (!Array.isArray(value)) return null;
  const ids = value.map(Number);
  if (ids.some((id) => !Number.isInteger(id) || id <= 0)) return null;
  return [...new Set(ids)];
}

// Returns the user's membership row in a group, or undefined if not a member.
async function getMembership(groupId, userId) {
  const result = await pool.query(
    'SELECT role FROM group_members WHERE group_id = $1 AND user_id = $2',
    [groupId, userId]
  );
  return result.rows[0];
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
      `SELECT g.id, g.name, g.description, g.group_type, g.created_at,
              me.role AS my_role,
              creator.full_name AS created_by_name,
              (SELECT COUNT(*) FROM group_members m WHERE m.group_id = g.id)::int AS member_count
         FROM expense_groups g
         JOIN group_members me ON me.group_id = g.id AND me.user_id = $1
         JOIN users creator     ON creator.id = g.created_by
        ORDER BY g.created_at DESC, g.id DESC`,
      [req.user.id]
    );
    res.json({ groups: result.rows });
  } catch (err) {
    next(err);
  }
});

// POST /api/groups  { name, description, group_type, member_ids: [..] }
router.post('/', async (req, res, next) => {
  const name = (req.body.name || '').trim();
  const description = (req.body.description || '').trim();
  const groupType = req.body.group_type || 'Other';
  const memberIds = parseIdList(req.body.member_ids || []);

  // --- validation ---
  if (name.length < 2 || name.length > 60) {
    return res.status(400).json({ message: 'Group name must be 2 to 60 characters.' });
  }
  if (description.length > 255) {
    return res.status(400).json({ message: 'Description can be at most 255 characters.' });
  }
  if (!GROUP_TYPES.includes(groupType)) {
    return res.status(400).json({ message: 'Choose a valid group type.' });
  }
  if (!memberIds) {
    return res.status(400).json({ message: 'Member list is invalid.' });
  }

  // The creator is always added as admin, so remove them from the member list.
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
      `INSERT INTO expense_groups (name, description, group_type, created_by)
       VALUES ($1, $2, $3, $4) RETURNING id`,
      [name, description || null, groupType, req.user.id]
    );
    const groupId = groupResult.rows[0].id;

    await client.query(
      `INSERT INTO group_members (group_id, user_id, role) VALUES ($1, $2, 'admin')`,
      [groupId, req.user.id]
    );
    await client.query(
      `INSERT INTO group_members (group_id, user_id, role)
       SELECT $1, UNNEST($2::int[]), 'member'`,
      [groupId, otherMembers]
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
      `SELECT g.id, g.name, g.description, g.group_type, g.created_at, g.created_by,
              creator.full_name AS created_by_name
         FROM expense_groups g
         JOIN users creator ON creator.id = g.created_by
        WHERE g.id = $1`,
      [groupId]
    );
    if (groupResult.rows.length === 0) {
      return res.status(404).json({ message: 'Group not found.' });
    }

    const membership = await getMembership(groupId, req.user.id);
    if (!membership) {
      return res.status(403).json({ message: 'You are not a member of this group.' });
    }

    const membersResult = await pool.query(
      `SELECT u.id, u.username, u.full_name, u.email, u.phone, u.upi_id,
              m.role, m.joined_at
         FROM group_members m
         JOIN users u ON u.id = m.user_id
        WHERE m.group_id = $1
        ORDER BY (m.role = 'admin') DESC, u.full_name`,
      [groupId]
    );

    res.json({
      group: { ...groupResult.rows[0], my_role: membership.role },
      members: membersResult.rows,
    });
  } catch (err) {
    next(err);
  }
});

// POST /api/groups/:id/members  { user_ids: [..] } -> admin adds members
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
    const membership = await getMembership(groupId, req.user.id);
    if (!membership) {
      return res.status(403).json({ message: 'You are not a member of this group.' });
    }
    if (membership.role !== 'admin') {
      return res.status(403).json({ message: 'Only the group admin can add members.' });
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

    const groupResult = await client.query('SELECT name FROM expense_groups WHERE id = $1', [groupId]);
    const groupName = groupResult.rows[0].name;

    await client.query(
      `INSERT INTO group_members (group_id, user_id, role)
       SELECT $1, UNNEST($2::int[]), 'member'`,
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

module.exports = router;
