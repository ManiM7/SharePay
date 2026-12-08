// Database connection.
// A "pool" keeps a few open connections to PostgreSQL and reuses them,
// so every API request does not have to open a brand-new connection.
const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.DB_HOST,
  port: Number(process.env.DB_PORT),
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
  database: process.env.DB_NAME,
});

module.exports = pool;
