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
    const [shares, together, paidOut, toReceive, received, groups, sharedWithMe, tracking, activity,
      trackingTotals, balances, byGroup] =
      await Promise.all([
        // 1. Shares I have to pay across all expenses (my own share of my own expenses
        //    is 'own': nothing to pay, so it is left out)
        pool.query(
          `SELECT COALESCE(SUM(share_amount), 0)                                   AS total,
                  COALESCE(SUM(share_amount) FILTER (WHERE status = 'paid'), 0)    AS paid,
                  COALESCE(SUM(share_amount) FILTER (WHERE status = 'pending'), 0) AS pending,
                  COUNT(*) FILTER (WHERE status = 'pending')::int                  AS pending_count
             FROM expense_participants
            WHERE user_id = $1 AND status <> 'own'`,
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
        pool.query(
          `SELECT COUNT(*)::int AS count FROM group_members m JOIN expense_groups g ON g.id = m.group_id
            WHERE m.user_id = $1 AND g.deleted_at IS NULL`,
          [userId]
        ),

        // 7. Shared expenses I am part of: pending ones first, then the newest
        pool.query(
          `SELECT e.id AS expense_id, COALESCE(e.title, e.description, 'Expense in ' || g.name) AS title, e.created_at, e.total_amount,
                  g.name AS group_name, e.created_by, u.full_name AS created_by_name,
                  ep.share_amount, ep.status
             FROM expense_participants ep
             JOIN expenses e       ON e.id = ep.expense_id
             JOIN expense_groups g ON g.id = e.group_id
             JOIN users u          ON u.id = e.created_by
            WHERE ep.user_id = $1 AND ep.status <> 'own'
            ORDER BY (ep.status = 'pending') DESC, e.created_at DESC, e.id DESC
            LIMIT 6`,
          [userId]
        ),

        // 8. Expenses I created (open ones first), with paid vs pending money and who is in the split
        pool.query(
          `SELECT e.id AS expense_id, COALESCE(e.title, e.description, 'Expense in ' || g.name) AS title, g.name AS group_name, e.total_amount,
                  COUNT(*) FILTER (WHERE ep.status <> 'own')::int                       AS participant_count,
                  COUNT(*) FILTER (WHERE ep.status = 'paid')::int                       AS paid_count,
                  COALESCE(SUM(ep.share_amount) FILTER (WHERE ep.status = 'paid'), 0)    AS paid_amount,
                  COALESCE(SUM(ep.share_amount) FILTER (WHERE ep.status = 'pending'), 0) AS pending_amount,
                  JSON_AGG(JSON_BUILD_OBJECT('name', u.full_name, 'is_me', u.id = $1, 'status', ep.status)
                           ORDER BY ep.status DESC, u.full_name)                        AS people
             FROM expenses e
             JOIN expense_groups g        ON g.id = e.group_id
             JOIN expense_participants ep ON ep.expense_id = e.id
             JOIN users u                 ON u.id = ep.user_id
            WHERE e.created_by = $1
            GROUP BY e.id, g.name
            ORDER BY (COUNT(*) FILTER (WHERE ep.status = 'pending') > 0) DESC, e.created_at DESC, e.id DESC
            LIMIT 5`,
          [userId]
        ),

        // 9. Recent activity: expenses that include me + payments I made or received
        pool.query(
          `SELECT * FROM (
             SELECT 'expense' AS type, e.id AS expense_id, NULL::int AS payment_id,
                    COALESCE(e.title, e.description, 'Expense in ' || g.name) AS title, e.total_amount AS amount, g.name AS group_name,
                    creator.id AS actor_id, creator.full_name AS actor_name,
                    NULL::int AS other_id, NULL::text AS other_name,
                    NULL::text AS method,
                    e.created_at AS happened_at
               FROM expenses e
               JOIN users creator    ON creator.id = e.created_by
               JOIN expense_groups g ON g.id = e.group_id
              WHERE e.created_by = $1
                 OR EXISTS (SELECT 1 FROM expense_participants ep
                             WHERE ep.expense_id = e.id AND ep.user_id = $1)
             UNION ALL
             SELECT 'payment', p.expense_id, p.id,
                    COALESCE(e.title, e.description, 'Expense in ' || g.name), p.amount, g.name,
                    payer.id, payer.full_name,
                    payee.id, payee.full_name,
                    p.method,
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

        // 10. Totals over every expense I created: money paid vs still pending, open vs fully paid
        pool.query(
          `SELECT COALESCE(SUM(ep.share_amount) FILTER (WHERE ep.status = 'paid'), 0)    AS paid,
                  COALESCE(SUM(ep.share_amount) FILTER (WHERE ep.status = 'pending'), 0) AS pending,
                  COUNT(DISTINCT e.id)::int                                             AS expense_count,
                  COUNT(DISTINCT e.id) FILTER (WHERE ep.status = 'pending')::int        AS open_count
             FROM expenses e
             JOIN expense_participants ep ON ep.expense_id = e.id
            WHERE e.created_by = $1`,
          [userId]
        ),

        // 11. Settle up: per person, what I owe them and what they owe me (pending shares only)
        pool.query(
          `SELECT other.id, other.full_name,
                  SUM(x.i_owe)                    AS i_owe,
                  SUM(x.they_owe)                 AS they_owe,
                  SUM(CASE WHEN x.i_owe > 0 THEN 1 ELSE 0 END)::int    AS i_owe_count,
                  SUM(CASE WHEN x.they_owe > 0 THEN 1 ELSE 0 END)::int AS they_owe_count,
                  -- the oldest share I still owe this person, so the Pay button can open it
                  (ARRAY_AGG(x.expense_id ORDER BY x.created_at, x.expense_id)
                     FILTER (WHERE x.i_owe > 0))[1]                     AS next_expense_id,
                  (ARRAY_AGG(x.i_owe ORDER BY x.created_at, x.expense_id)
                     FILTER (WHERE x.i_owe > 0))[1]                     AS next_share
             FROM (
               -- shares I owe to the creator
               SELECT e.created_by AS other_id, e.id AS expense_id, e.created_at,
                      ep.share_amount AS i_owe, 0::numeric AS they_owe
                 FROM expense_participants ep JOIN expenses e ON e.id = ep.expense_id
                WHERE ep.user_id = $1 AND e.created_by <> $1 AND ep.status = 'pending'
               UNION ALL
               -- shares others owe me on expenses I created
               SELECT ep.user_id, e.id, e.created_at, 0::numeric, ep.share_amount
                 FROM expense_participants ep JOIN expenses e ON e.id = ep.expense_id
                WHERE e.created_by = $1 AND ep.user_id <> $1 AND ep.status = 'pending'
             ) x
             JOIN users other ON other.id = x.other_id
            GROUP BY other.id, other.full_name
            ORDER BY ABS(SUM(x.they_owe) - SUM(x.i_owe)) DESC, other.full_name`,
          [userId]
        ),

        // 12. My share of spending per group (paid + pending), largest first
        pool.query(
          `SELECT g.id, g.name,
                  SUM(ep.share_amount)                                               AS total,
                  COALESCE(SUM(ep.share_amount) FILTER (WHERE ep.status = 'paid'), 0) AS paid,
                  COUNT(*)::int                                                      AS share_count
             FROM expense_participants ep
             JOIN expenses e       ON e.id = ep.expense_id
             JOIN expense_groups g ON g.id = e.group_id
            WHERE ep.user_id = $1 AND ep.status <> 'own'
            GROUP BY g.id, g.name
            ORDER BY SUM(ep.share_amount) DESC, g.name
            LIMIT 6`,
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
      tracking: tracking.rows,
      tracking_totals: trackingTotals.rows[0],
      balances: balances.rows,
      by_group: byGroup.rows,
      activity: activity.rows,
    });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
