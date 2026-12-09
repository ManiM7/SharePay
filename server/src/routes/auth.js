// Login related API routes: /api/auth/...
const express = require('express');
const bcrypt = require('bcryptjs');
const pool = require('../db');
const requireUser = require('../middleware/auth');

const router = express.Router();

// Columns we are happy to send to the browser (never the password)
const PUBLIC_COLUMNS = 'id, full_name, email, created_at';

const SALT_ROUNDS = 10;
const MIN_PASSWORD_LENGTH = 6;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Accounts created by sql/schema.sql. Only these are offered as one-tap demo
// logins, because people who sign up choose their own passwords.
const DEMO_EMAILS = [
  'mani@gmail.com', 'hari@gmail.com', 'ashwin@gmail.com',
  'vijay@gmail.com', 'ammar@gmail.com', 'raja@gmail.com',
];

// POST /api/auth/login  { email, password }
router.post('/login', async (req, res, next) => {
  const email = (req.body.email || '').trim().toLowerCase();
  const password = req.body.password || '';

  if (!email || !password) {
    return res.status(400).json({ message: 'Enter both email and password.' });
  }

  try {
    const result = await pool.query(
      `SELECT ${PUBLIC_COLUMNS}, password_hash FROM users WHERE LOWER(email) = $1`,
      [email]
    );

    // Same message for "no such email" and "wrong password", so the
    // login form does not reveal which emails are registered.
    const row = result.rows[0];
    if (!row || !(await bcrypt.compare(password, row.password_hash))) {
      return res.status(401).json({ message: 'Email or password is incorrect.' });
    }

    const { password_hash, ...user } = row; // never send the hash to the browser
    res.json({ user });
  } catch (err) {
    next(err);
  }
});

// POST /api/auth/signup  { full_name, email, password }
router.post('/signup', async (req, res, next) => {
  const fullName = (req.body.full_name || '').trim();
  const email = (req.body.email || '').trim().toLowerCase();
  const password = req.body.password || '';

  if (!fullName || !email || !password) {
    return res.status(400).json({ message: 'Enter your name, email and password.' });
  }
  if (fullName.length > 100) {
    return res.status(400).json({ message: 'Name must be 100 characters or less.' });
  }
  if (email.length > 120 || !EMAIL_PATTERN.test(email)) {
    return res.status(400).json({ message: 'Enter a valid email address.' });
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    return res.status(400).json({ message: `Password must be at least ${MIN_PASSWORD_LENGTH} characters.` });
  }
  if (password.length > 72) {
    // bcrypt only uses the first 72 bytes of a password
    return res.status(400).json({ message: 'Password must be 72 characters or less.' });
  }

  try {
    const existing = await pool.query('SELECT 1 FROM users WHERE LOWER(email) = $1', [email]);
    if (existing.rows.length > 0) {
      return res.status(409).json({ message: 'An account with this email already exists.' });
    }

    const passwordHash = await bcrypt.hash(password, SALT_ROUNDS);
    const result = await pool.query(
      `INSERT INTO users (full_name, email, password_hash) VALUES ($1, $2, $3)
       RETURNING ${PUBLIC_COLUMNS}`,
      [fullName, email, passwordHash]
    );

    res.status(201).json({ user: result.rows[0] });
  } catch (err) {
    // Two signups with the same email at the same moment: the UNIQUE constraint catches it
    if (err.code === '23505') {
      return res.status(409).json({ message: 'An account with this email already exists.' });
    }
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
      'SELECT id, email, full_name FROM users WHERE email = ANY($1) ORDER BY id',
      [DEMO_EMAILS]
    );
    res.json({ users: result.rows, password: 'demo123' });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
