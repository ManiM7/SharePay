// Dashboard API: GET /api/dashboard
// Everything the dashboard shows is calculated here from the database.
const express = require('express');
const pool = require('../db');
const requireUser = require('../middleware/auth');

const router = express.Router();
router.use(requireUser);

router.get('/', async (req, res, next) => {
  const userId = req.user.id;

  try {
    // Run the independent queries at the same time.
    const [shares, together, paidOut, toReceive, received, groups, sharedWithMe, collecting, activity] =
      await Promise.all([
        // 1. My own shares across all expenses
        pool.query(
          `SELECT COALESCE(SUM(share_amount), 0)                                   AS total,
                  COALESCE(SUM(share_amount) FILTER (WHERE status = 'paid'), 0)    AS paid,
                  COALESCE(SUM(share_amount) FILTER (WHERE status = 'pending'), 0) AS pending,
                  COUNT(*) FILTER (WHERE status = 'pending')::int                  AS pending_count
             FROM expense_participants
            WHERE user_id = $1`,
          [userId]
        ),

        // 2. Total spent together in expenses I am part of (or created)
        pool.query(
          `SELECT COALESCE(SUM(e.total_amount), 0) AS amount, COUNT(*)::int AS count
             FROM expenses e
            WHERE e.created_by = $1
               OR EXISTS (SELECT 1 FROM expense_participants ep
                           WHERE ep.expense_id = e.id AND ep.user_id = $1)`,
          [userId]
        ),

        // 3. Payments I have completed
        pool.query(
          `SELECT COUNT(*)::int AS count, COALESCE(SUM(amount), 0) AS amount
             FROM payments WHERE payer_id = $1`,
          [userId]
        ),

        // 4. Money other participants still owe me (pending shares on expenses I created)
        pool.query(
          `SELECT COUNT(*)::int AS count, COALESCE(SUM(ep.share_amount), 0) AS amount
             FROM expense_participants ep
             JOIN expenses e ON e.id = ep.expense_id
            WHERE e.created_by = $1 AND ep.user_id <> $1 AND ep.status = 'pending'`,
          [userId]
        ),

        // 5. Money I have received from other participants
        pool.query(
          `SELECT COUNT(*)::int AS count, COALESCE(SUM(amount), 0) AS amount
             FROM payments WHERE payee_id = $1 AND payer_id <> $1`,
          [userId]
        ),

        // 6. Groups I belong to
        pool.query('SELECT COUNT(*)::int AS count FROM group_members WHERE user_id = $1', [userId]),

        // 7. Shared expenses I am part of: pending ones first, then the newest
        pool.query(
          `SELECT e.id AS expense_id, e.title, e.created_at, e.total_amount,
                  g.name AS group_name, e.created_by, u.full_name AS created_by_name,
                  ep.share_amount, ep.status
             FROM expense_participants ep
             JOIN expenses e       ON e.id = ep.expense_id
             JOIN expense_groups g ON g.id = e.group_id
             JOIN users u          ON u.id = e.created_by
            WHERE ep.user_id = $1
            ORDER BY (ep.status = 'pending') DESC, e.created_at DESC, e.id DESC
            LIMIT 6`,
          [userId]
        ),

        // 8. Expenses I created that still have pending shares (creator tracking)
        pool.query(
          `SELECT e.id AS expense_id, e.title, g.name AS group_name,
                  COUNT(ep.id)::int                                   AS participant_count,
                  COUNT(*) FILTER (WHERE ep.status = 'paid')::int     AS paid_count,
                  SUM(ep.share_amount) FILTER (WHERE ep.status = 'pending') AS pending_amount
             FROM expenses e
             JOIN expense_groups g        ON g.id = e.group_id
             JOIN expense_participants ep ON ep.expense_id = e.id
            WHERE e.created_by = $1
            GROUP BY e.id, g.name
           HAVING COUNT(*) FILTER (WHERE ep.status = 'pending') > 0
            ORDER BY e.created_at DESC, e.id DESC
            LIMIT 5`,
          [userId]
        ),

        // 9. Recent activity: expenses that include me + payments I made or received
        pool.query(
          `SELECT * FROM (
             SELECT 'expense' AS type, e.id AS expense_id, NULL::int AS payment_id,
                    e.title, e.total_amount AS amount, g.name AS group_name,
                    creator.id AS actor_id, creator.full_name AS actor_name,
                    NULL::int AS other_id, NULL::text AS other_name,
                    e.created_at AS happened_at
               FROM expenses e
               JOIN users creator    ON creator.id = e.created_by
               JOIN expense_groups g ON g.id = e.group_id
              WHERE e.created_by = $1
                 OR EXISTS (SELECT 1 FROM expense_participants ep
                             WHERE ep.expense_id = e.id AND ep.user_id = $1)
             UNION ALL
             SELECT 'payment', p.expense_id, p.id,
                    e.title, p.amount, g.name,
                    payer.id, payer.full_name,
                    payee.id, payee.full_name,
                    p.paid_at
               FROM payments p
               JOIN expenses e       ON e.id = p.expense_id
               JOIN expense_groups g ON g.id = e.group_id
               JOIN users payer      ON payer.id = p.payer_id
               JOIN users payee      ON payee.id = p.payee_id
              WHERE p.payer_id = $1 OR p.payee_id = $1
           ) AS activity
           ORDER BY happened_at DESC
           LIMIT 8`,
          [userId]
        ),
      ]);

    const s = shares.rows[0];
    res.json({
      summary: {
        my_share_total: s.total,
        my_share_paid: s.paid,
        you_owe: s.pending,
        you_owe_count: s.pending_count,
        owed_to_you: toReceive.rows[0].amount,
        owed_to_you_count: toReceive.rows[0].count,
        spent_together: together.rows[0].amount,
        expense_count: together.rows[0].count,
        completed_payments: paidOut.rows[0].count,
        completed_amount: paidOut.rows[0].amount,
        received_payments: received.rows[0].count,
        received_amount: received.rows[0].amount,
        active_groups: groups.rows[0].count,
      },
      shared: sharedWithMe.rows,
      collecting: collecting.rows,
      activity: activity.rows,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
