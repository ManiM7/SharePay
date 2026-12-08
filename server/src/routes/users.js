// User related API routes: /api/users/...
const express = require('express');
const pool = require('../db');
const requireUser = require('../middleware/auth');

const router = express.Router();

// GET /api/users -> every registered user (used by the member picker)
router.get('/', requireUser, async (req, res, next) => {
  try {
    const result = await pool.query(
      'SELECT id, username, full_name, email, phone, upi_id FROM users ORDER BY full_name'
    );
    res.json({ users: result.rows });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
