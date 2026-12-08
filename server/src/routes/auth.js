// Login related API routes: /api/auth/...
const express = require('express');
const pool = require('../db');
const requireUser = require('../middleware/auth');

const router = express.Router();

// Columns we are happy to send to the browser (never the password)
const PUBLIC_COLUMNS = 'id, username, full_name, email, phone, upi_id, created_at';

// POST /api/auth/login  { username, password }
router.post('/login', async (req, res, next) => {
  const username = (req.body.username || '').trim().toLowerCase();
  const password = req.body.password || '';

  if (!username || !password) {
    return res.status(400).json({ message: 'Enter both username and password.' });
  }

  try {
    const result = await pool.query(
      `SELECT ${PUBLIC_COLUMNS} FROM users WHERE LOWER(username) = $1 AND password = $2`,
      [username, password]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ message: 'Username or password is incorrect.' });
    }

    res.json({ user: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

// GET /api/auth/me  -> the currently logged-in user
router.get('/me', requireUser, (req, res) => {
  res.json({ user: req.user });
});

// GET /api/auth/demo-users -> list of demo accounts shown on the login page
router.get('/demo-users', async (req, res, next) => {
  try {
    const result = await pool.query(
      'SELECT id, username, full_name FROM users ORDER BY id'
    );
    res.json({ users: result.rows, password: 'demo123' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
