-- SharePay: complete database setup.
-- Run this once in an empty database called sharepay_db (for example in pgAdmin's Query Tool).
-- Only the demo users are inserted. Groups, expenses, payments and notifications
-- are created by using the app.

-- 1. Users (one role: every user has the same permissions)
CREATE TABLE users (
  id          SERIAL PRIMARY KEY,
  username    VARCHAR(50)  NOT NULL UNIQUE,
  password    VARCHAR(50)  NOT NULL,          -- plain text: prototype only
  full_name   VARCHAR(100) NOT NULL,
  email       VARCHAR(120) NOT NULL UNIQUE,
  phone       VARCHAR(15),
  upi_id      VARCHAR(60),
  created_at  TIMESTAMP    NOT NULL DEFAULT NOW()
);

-- 2. Groups and their members
CREATE TABLE expense_groups (
  id          SERIAL PRIMARY KEY,
  name        VARCHAR(60) NOT NULL,
  created_by  INTEGER     NOT NULL REFERENCES users(id),
  created_at  TIMESTAMP   NOT NULL DEFAULT NOW()
);

CREATE TABLE group_members (
  id          SERIAL PRIMARY KEY,
  group_id    INTEGER   NOT NULL REFERENCES expense_groups(id) ON DELETE CASCADE,
  user_id     INTEGER   NOT NULL REFERENCES users(id),
  joined_at   TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE (group_id, user_id)                   -- a user joins a group only once
);

-- 3. Expenses and each participant's equal share
CREATE TABLE expenses (
  id            SERIAL PRIMARY KEY,
  group_id      INTEGER       NOT NULL REFERENCES expense_groups(id) ON DELETE CASCADE,
  title         VARCHAR(80)   NOT NULL,
  location      VARCHAR(100),
  description   VARCHAR(255),
  total_amount  NUMERIC(10,2) NOT NULL CHECK (total_amount > 0),
  created_by    INTEGER       NOT NULL REFERENCES users(id),
  created_at    TIMESTAMP     NOT NULL DEFAULT NOW()
);

CREATE TABLE expense_participants (
  id            SERIAL PRIMARY KEY,
  expense_id    INTEGER       NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  user_id       INTEGER       NOT NULL REFERENCES users(id),
  share_amount  NUMERIC(10,2) NOT NULL CHECK (share_amount >= 0),
  status        VARCHAR(10)   NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid')),
  paid_at       TIMESTAMP,
  UNIQUE (expense_id, user_id)
);

-- 4. Simulated payments (UNIQUE participant_id = a share can be paid only once)
CREATE TABLE payments (
  id               SERIAL PRIMARY KEY,
  participant_id   INTEGER       NOT NULL UNIQUE REFERENCES expense_participants(id) ON DELETE CASCADE,
  expense_id       INTEGER       NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  payer_id         INTEGER       NOT NULL REFERENCES users(id),
  payee_id         INTEGER       NOT NULL REFERENCES users(id),
  amount           NUMERIC(10,2) NOT NULL CHECK (amount > 0),
  transaction_ref  VARCHAR(30)   NOT NULL UNIQUE,
  status           VARCHAR(10)   NOT NULL DEFAULT 'success' CHECK (status = 'success'),
  paid_at          TIMESTAMP     NOT NULL DEFAULT NOW()
);

-- 5. In-app notifications
CREATE TABLE notifications (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER      NOT NULL REFERENCES users(id),
  type        VARCHAR(20)  NOT NULL
              CHECK (type IN ('group_added', 'expense_created', 'payment_request', 'payment_received')),
  message     VARCHAR(255) NOT NULL,
  group_id    INTEGER REFERENCES expense_groups(id) ON DELETE CASCADE,
  expense_id  INTEGER REFERENCES expenses(id) ON DELETE CASCADE,
  payment_id  INTEGER REFERENCES payments(id) ON DELETE CASCADE,
  actor_id    INTEGER REFERENCES users(id),
  is_read     BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMP    NOT NULL DEFAULT NOW()
);

-- Indexes for the most common lookups
CREATE INDEX idx_group_members_user         ON group_members (user_id);
CREATE INDEX idx_expenses_group             ON expenses (group_id);
CREATE INDEX idx_expense_participants_user  ON expense_participants (user_id);
CREATE INDEX idx_payments_payer             ON payments (payer_id);
CREATE INDEX idx_payments_payee             ON payments (payee_id);
CREATE INDEX idx_notifications_user         ON notifications (user_id, is_read, created_at DESC);

-- Demo users (password for all: demo123)
INSERT INTO users (username, password, full_name, email, phone, upi_id) VALUES
  ('arjun',  'demo123', 'Arjun Kumar',  'arjun@sharepay.demo',  '9876500001', 'arjun@okdemo'),
  ('priya',  'demo123', 'Priya Sharma', 'priya@sharepay.demo',  '9876500002', 'priya@okdemo'),
  ('rahul',  'demo123', 'Rahul Verma',  'rahul@sharepay.demo',  '9876500003', 'rahul@okdemo'),
  ('sneha',  'demo123', 'Sneha Iyer',   'sneha@sharepay.demo',  '9876500004', 'sneha@okdemo'),
  ('vikram', 'demo123', 'Vikram Singh', 'vikram@sharepay.demo', '9876500005', 'vikram@okdemo'),
  ('ananya', 'demo123', 'Ananya Reddy', 'ananya@sharepay.demo', '9876500006', 'ananya@okdemo');

-- Check: should return 6
SELECT COUNT(*) AS users FROM users;
