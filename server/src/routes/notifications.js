// Notification API routes: /api/notifications/...
const express = require('express');
const pool = require('../db');
const requireUser = require('../middleware/auth');

const router = express.Router();
router.use(requireUser);

async function unreadCount(userId) {
  const result = await pool.query(
    'SELECT COUNT(*)::int AS count FROM notifications WHERE user_id = $1 AND is_read = FALSE',
    [userId]
  );
  return result.rows[0].count;
}

// GET /api/notifications -> my latest 50 notifications + unread count
router.get('/', async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT n.id, n.type, n.message, n.group_id, n.expense_id, n.payment_id,
              n.is_read, n.created_at, actor.full_name AS actor_name
         FROM notifications n
         LEFT JOIN users actor ON actor.id = n.actor_id
        WHERE n.user_id = $1
        ORDER BY n.created_at DESC, n.id DESC
        LIMIT 50`,
      [req.user.id]
    );
    res.json({ notifications: result.rows, unread_count: await unreadCount(req.user.id) });
  } catch (err) {
    next(err);
  }
});

// GET /api/notifications/unread-count -> just the number, for the menu badge
router.get('/unread-count', async (req, res, next) => {
  try {
    res.json({ unread_count: await unreadCount(req.user.id) });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/notifications/read-all -> mark all of mine as read
// (defined before "/:id/read" so "read-all" is never treated as an id)
router.patch('/read-all', async (req, res, next) => {
  try {
    const result = await pool.query(
      'UPDATE notifications SET is_read = TRUE WHERE user_id = $1 AND is_read = FALSE',
      [req.user.id]
    );
    res.json({ updated: result.rowCount, unread_count: 0 });
  } catch (err) {
    next(err);
  }
});

// PATCH /api/notifications/:id/read -> mark one of mine as read
router.patch('/:id/read', async (req, res, next) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    return res.status(400).json({ message: 'Invalid notification id.' });
  }

  try {
    // "AND user_id = $2" makes sure nobody can change someone else's notification
    const result = await pool.query(
      'UPDATE notifications SET is_read = TRUE WHERE id = $1 AND user_id = $2 RETURNING id',
      [id, req.user.id]
    );
    if (result.rowCount === 0) {
      return res.status(404).json({ message: 'Notification not found.' });
    }
    res.json({ id, is_read: true, unread_count: await unreadCount(req.user.id) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
