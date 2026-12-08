-- SharePay: reset to a clean demo state.
-- Deletes every group, expense, payment and notification and restarts their ids at 1.
-- The demo users are kept.
TRUNCATE notifications, payments, expense_participants, expenses, group_members, expense_groups
  RESTART IDENTITY;
