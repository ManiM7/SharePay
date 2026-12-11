

-- 1. Users (one role: every user has the same permissions)
CREATE TABLE users (
  id          SERIAL PRIMARY KEY,
  password_hash VARCHAR(60) NOT NULL,          -- bcrypt hash, never the plain password
  full_name   VARCHAR(100) NOT NULL,
  email       VARCHAR(120) NOT NULL UNIQUE,   -- login identifier
  created_at  TIMESTAMP    NOT NULL DEFAULT NOW()
);

-- 2. Groups and their members
CREATE TABLE expense_groups (
  id          SERIAL PRIMARY KEY,
  name        VARCHAR(60) NOT NULL,
  created_by  INTEGER     NOT NULL REFERENCES users(id),
  created_at  TIMESTAMP   NOT NULL DEFAULT NOW(),
  deleted_at  TIMESTAMP                    -- set when the creator deletes the group (history is kept)
);

CREATE TABLE group_members (
  id          SERIAL PRIMARY KEY,
  group_id    INTEGER   NOT NULL REFERENCES expense_groups(id) ON DELETE CASCADE,
  user_id     INTEGER   NOT NULL REFERENCES users(id),
  joined_at   TIMESTAMP NOT NULL DEFAULT NOW(),
  UNIQUE (group_id, user_id)                   -- a user joins a group only once
);

-- 3. Expenses and each participant's share
CREATE TABLE expenses (
  id            SERIAL PRIMARY KEY,
  group_id      INTEGER       NOT NULL REFERENCES expense_groups(id) ON DELETE CASCADE,
  title         VARCHAR(80),                 -- older expenses only; new ones use the description
  description   VARCHAR(255),                -- optional
  total_amount  NUMERIC(10,2) NOT NULL CHECK (total_amount > 0),
  created_by    INTEGER       NOT NULL REFERENCES users(id),
  created_at    TIMESTAMP     NOT NULL DEFAULT NOW(),
  split_method  VARCHAR(10)   NOT NULL DEFAULT 'equal'
                CONSTRAINT expenses_split_method_check
                CHECK (split_method IN ('equal', 'manual', 'weighted', 'percentage'))
);

CREATE TABLE expense_participants (
  id            SERIAL PRIMARY KEY,
  expense_id    INTEGER       NOT NULL REFERENCES expenses(id) ON DELETE CASCADE,
  user_id       INTEGER       NOT NULL REFERENCES users(id),
  share_amount  NUMERIC(10,2) NOT NULL CHECK (share_amount >= 0),
  split_value   NUMERIC(8,2)                 -- weight or percentage; NULL for equal/manual
                CONSTRAINT expense_participants_split_value_check
                CHECK (split_value IS NULL OR split_value > 0),
  status        VARCHAR(10)   NOT NULL DEFAULT 'pending'
                CONSTRAINT expense_participants_status_check
                CHECK (status IN ('pending', 'paid', 'own')),  -- 'own': the creator's share, nothing to pay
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
  method           VARCHAR(10)   NOT NULL DEFAULT 'online'   -- 'manual': cash / offline, marked by the creator
                   CONSTRAINT payments_method_check CHECK (method IN ('online', 'manual')),
  paid_at          TIMESTAMP     NOT NULL DEFAULT NOW()
);

-- 5. In-app notifications
CREATE TABLE notifications (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER      NOT NULL REFERENCES users(id),
  type        VARCHAR(20)  NOT NULL
              CONSTRAINT notifications_type_check
              CHECK (type IN ('group_added', 'group_removed', 'expense_created', 'payment_request',
                              'payment_received', 'payment_marked')),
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

-- Demo users (password for all: demo123, stored as bcrypt hashes)
INSERT INTO users (password_hash, full_name, email) VALUES
  ('$2b$10$XsaHNwf6/ckFaU3aNyf59u2.obmRAYRtcOD4hqjxQ2Ib82AtI/0Wq', 'Manikandan',     'mani@gmail.com'),
  ('$2b$10$WHEea5.WKEK5pd.OF4p5meuUroEGqJUT6QzkBUzSh3ji3c4tC485O', 'Hari vignesh',   'hari@gmail.com'),
  ('$2b$10$QNjBu6TgvMNRmSotFpSb6O0GrW3Nn5olWtLNvoq7B0Jv1sbKaEWFa', 'Ashwin',         'ashwin@gmail.com'),
  ('$2b$10$2B7hdCGisdJ6vt3LwMOjIeBKWGSl9nfJgscCYK4AKfb8nLvLDFrGm', 'Vijay Karthick', 'vijay@gmail.com'),
  ('$2b$10$EoCs3.99yDny/hWFA1WW4eySZLVNYs1DGxI.bvDl2ruUkBKnvppLu', 'Ammar Ali',      'ammar@gmail.com'),
  ('$2b$10$giILpXshwiMS85D7Mr6wAOq4XORd3VGfyidPCTq2En9wb9cOU13c.', 'Raja Ram',       'raja@gmail.com');

-- Check: should return 6
SELECT COUNT(*) AS users FROM users;
