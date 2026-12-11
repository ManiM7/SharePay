// Payment history API: GET /api/history
// Returns every share the logged-in user has to pay in any expense, newest first
// (their own share of expenses they created is 'own' and has nothing to pay, so it is left out),
// plus totals for pending and paid shares.
const express = require('express');
const pool = require('../db');
const requireUser = require('../middleware/auth');

const router = express.Router();
router.use(requireUser);

router.get('/', async (req, res, next) => {
  try {
    const result = await pool.query(
      `SELECT ep.id, ep.share_amount, ep.status, ep.paid_at,
              e.id AS expense_id, COALESCE(e.title, e.description, 'Expense in ' || g.name) AS title, e.total_amount, e.created_at,
              e.created_by, creator.full_name AS created_by_name,
              (e.created_by = ep.user_id) AS is_creator,
              g.id AS group_id, g.name AS group_name,
              (SELECT COUNT(*) FROM expense_participants x WHERE x.expense_id = e.id)::int AS participant_count,
              p.id AS payment_id, p.transaction_ref, p.method AS payment_method
         FROM expense_participants ep
         JOIN expenses e        ON e.id = ep.expense_id
         JOIN expense_groups g  ON g.id = e.group_id
         JOIN users creator     ON creator.id = e.created_by
         LEFT JOIN payments p   ON p.participant_id = ep.id
        WHERE ep.user_id = $1 AND ep.status <> 'own'
        ORDER BY COALESCE(ep.paid_at, e.created_at) DESC, e.id DESC`,
      [req.user.id]
    );

    // Totals are calculated from the same rows the page shows.
    const summary = { pending_count: 0, pending_amount: 0, paid_count: 0, paid_amount: 0 };
    for (const row of result.rows) {
      const amount = Math.round(Number(row.share_amount) * 100); // paise, to avoid float drift
      if (row.status === 'paid') {
        summary.paid_count += 1;
        summary.paid_amount += amount;
      } else {
        summary.pending_count += 1;
        summary.pending_amount += amount;
      }
    }
    summary.paid_amount = (summary.paid_amount / 100).toFixed(2);
    summary.pending_amount = (summary.pending_amount / 100).toFixed(2);

    res.json({ summary, items: result.rows });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
