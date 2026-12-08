// Database connection.
// A "pool" keeps a few open connections to PostgreSQL and reuses them,
// so every API request does not have to open a brand-new connection.
const { Pool, types } = require('pg');

// Return DATE columns as plain 'YYYY-MM-DD' text instead of a JavaScript Date.
// Otherwise the date is converted to UTC and can show up as the previous day.
const DATE_TYPE_ID = 1082;
types.setTypeParser(DATE_TYPE_ID, (value) => value);

const pool = new Pool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

module.exports = pool;
