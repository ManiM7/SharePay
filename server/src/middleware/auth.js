// Simple prototype "authentication".
// After login, the React app sends the logged-in user's id in the
// "x-user-id" header. This middleware looks that user up and puts it on
// req.user so route handlers know who is making the request.
// (Not secure - fine for a demo prototype only.)
const pool = require('../db');

async function requireUser(req, res, next) {
  const userId = Number(req.header('x-user-id'));

  if (!Number.isInteger(userId) || userId <= 0) {
    return res.status(401).json({ message: 'Please log in to continue.' });
  }

  try {
    const result = await pool.query(
      'SELECT id, username, full_name, email, phone, upi_id, created_at FROM users WHERE id = $1',
      [userId]
    );

    if (result.rows.length === 0) {
      return res.status(401).json({ message: 'User not found. Please log in again.' });
    }

    req.user = result.rows[0];
    next();
  } catch (err) {
    next(err);
  }
}

module.exports = requireUser;
