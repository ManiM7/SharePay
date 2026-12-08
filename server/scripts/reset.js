// Resets the database to the clean demo state: only the demo users remain.
// Usage (from the server folder): npm run reset
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const pool = require('../src/db');

async function reset() {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'sql', 'reset.sql'), 'utf8');
  await pool.query(sql);

  const { rows } = await pool.query(`
    SELECT (SELECT COUNT(*) FROM users)          AS users,
           (SELECT COUNT(*) FROM expense_groups) AS groups,
           (SELECT COUNT(*) FROM expenses)       AS expenses,
           (SELECT COUNT(*) FROM payments)       AS payments`);
  console.log('Reset complete:', rows[0]);
}

reset()
  .catch((err) => {
    console.error('Reset failed:', err.message);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
