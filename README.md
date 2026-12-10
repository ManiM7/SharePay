# SharePay – Community Expense Split

A prototype web app for splitting shared expenses (restaurants, trips, hotels) within a
group (equally, by exact amounts, by weight or by percentage) and tracking who has paid.

**Stack:** React (Vite) · Node.js + Express · PostgreSQL

> Prototype only: passwords are stored as bcrypt hashes, but the API trusts the `x-user-id` header, so login is not fully secure.
> Anyone calling the API directly can act as another user, which bypasses the privacy and creator-only rules below.

## How it works
There is only one role: **user**. The person who creates a group or an expense can manage it;
there is no admin.

1. A user signs up (or logs in) with email and password, and creates a group, adding other registered users.
2. Any group member adds an expense: the total amount, an optional description, the people in the
   split (at least 2; the creator can include themselves) and how to split it:

   | Method | How the shares are worked out |
   |---|---|
   | **Equal** | Everyone pays the same. |
   | **Manual** | The creator types each person's amount; they must add up exactly to the total. |
   | **Weighted** | Each person gets a weight (default 1, e.g. 2 = double share); shares are in proportion to the weights. |
   | **Percentage** | Each person gets a percentage; they must add up to exactly 100%. |

   All money is calculated in whole paise, never floating point. When a split leaves leftover paise,
   they are handed out one at a time in a fixed order (creator first, then the largest remainders),
   so the shares always add up exactly to the total. Every share must be more than ₹0.
3. **Only the people in the split** (and the expense creator) can see the expense. Group members who
   were left out don't see it in the group, dashboard, history or notifications, and the API returns
   404 if they request it by id. They stay in the group as normal.
4. Every participant, including the creator if selected, sees a pending share and clicks **Pay**.
5. The payment is simulated and stored in PostgreSQL; duplicate payments are blocked.
6. Everyone in the split sees who has paid and who is pending; the creator tracks progress on the dashboard.
7. The expense creator can edit it (amount, description, people, split method and values) or delete it.
   Once anyone has paid, everything except the description is locked and the expense can't be
   deleted, so completed payments are never changed.

### Group rules
| Action | Who can do it |
|---|---|
| Add members | Any member |
| Remove another member | Group creator only (blocked while that person has unsettled payments) |
| Leave the group | Any member except the creator |
| Delete the group | Group creator only, and only when every share in the group is paid |

Deleting a group hides it for everyone and stops new expenses and members, but its past expenses,
payments and receipts stay in everyone's history (the group is marked with `deleted_at`, not erased).

## Project structure

```
SharePay/
├── server/            Express REST API
│   ├── sql/                 schema.sql (full setup) and reset.sql
│   ├── scripts/reset.js     npm run reset: back to demo users only
│   ├── src/index.js         server entry point
│   ├── src/db.js            PostgreSQL connection pool
│   ├── src/middleware/      x-user-id "logged in user" check
│   └── src/routes/          API routes per feature
└── client/            React app (Vite)
    └── src/
        ├── api.js           fetch helper for the backend
        ├── context/         logged-in user state
        ├── components/      layout, avatar, icons, route guard
        └── pages/           one file per screen
```

## Setup

### 1. Database
Create an empty database called `sharepay_db` in PostgreSQL, then run
[`server/sql/schema.sql`](server/sql/schema.sql) in it (for example in pgAdmin's Query Tool).
It creates all 7 tables (`users`, `expense_groups`, `group_members`, `expenses`,
`expense_participants`, `payments`, `notifications`) and inserts the 6 demo users.
Groups, expenses and payments are created in the app.

**Upgrading a database created with an older `schema.sql`?** Run these once; they only add
columns and keep all existing data (existing expenses become `equal` splits):
```sql
ALTER TABLE expenses ALTER COLUMN title DROP NOT NULL;
ALTER TABLE expenses ADD COLUMN IF NOT EXISTS split_method VARCHAR(10) NOT NULL DEFAULT 'equal'
  CONSTRAINT expenses_split_method_check CHECK (split_method IN ('equal', 'manual', 'weighted', 'percentage'));
ALTER TABLE expense_participants ADD COLUMN IF NOT EXISTS split_value NUMERIC(8,2)
  CONSTRAINT expense_participants_split_value_check CHECK (split_value IS NULL OR split_value > 0);
ALTER TABLE expense_groups ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMP;
```

### 2. Backend
```bash
cd server
cp .env.example .env     # then put your PostgreSQL password in .env
npm install
npm run dev              # http://localhost:5000
```
Check: open http://localhost:5000/api/health → `{"status":"ok","database":"connected"}`

### 3. Frontend (in a second terminal)
```bash
cd client
npm install
npm run dev              # http://localhost:5173
```

## Demo accounts
Create your own account on the **Sign up** page, or log in with a demo account. All demo users use the password **demo123**:
`mani@gmail.com`, `hari@gmail.com`, `ashwin@gmail.com`, `vijay@gmail.com`, `ammar@gmail.com`, `raja@gmail.com`

## Reset the demo
To start a demo from a clean state, run this in the `server` folder:
```bash
npm run reset
```
It **permanently deletes** every group, expense, payment and notification and keeps the demo users
(the SQL is in [`server/sql/reset.sql`](server/sql/reset.sql) if you prefer to run it by hand).

## Payments
Payments are simulated: review the amount and click **Confirm payment**.
No real money moves, but the payment is stored in PostgreSQL and the share is marked paid.

## API
| Method | Route | Description |
|---|---|---|
| GET  | /api/health | Server + database status |
| POST | /api/auth/signup | Create an account with `{ full_name, email, password }` |
| POST | /api/auth/login | Log in with `{ email, password }` |
| GET  | /api/auth/me | Current user (needs `x-user-id` header) |
| GET  | /api/users | All registered users (member picker) |
| GET  | /api/groups | Groups the current user belongs to (deleted groups are left out) |
| POST | /api/groups | Create a group `{ name, member_ids }` |
| GET  | /api/groups/:id | Group details and members (members only) |
| POST | /api/groups/:id/members | Add members `{ user_ids }` (any group member) |
| DELETE | /api/groups/:id/members/:userId | Leave (any member except the creator) or remove another member (group creator only); blocked while that person has unsettled payments |
| DELETE | /api/groups/:id | Delete a group (group creator only, once every share is paid); history is kept |
| POST | /api/expenses | Create an expense `{ group_id, description?, total_amount, participant_ids, split_method, split_values? }` |
| PUT  | /api/expenses/:id | Edit an expense (creator only, same body); once anyone has paid only the description can change |
| DELETE | /api/expenses/:id | Delete an expense (creator only, blocked once anyone has paid) |
| GET  | /api/expenses/group/:groupId | The group's expenses you created or are part of, with paid/pending progress |
| GET  | /api/expenses/:id | One expense with every participant's share and status (creator and participants only; others get 404) |

`split_method` is `equal`, `manual`, `weighted` or `percentage`. For the last three,
`split_values` gives one value per participant, as text with up to 2 decimals:
`{ "3": "800", "5": "1200" }` (manual ₹ amounts), `{ "3": "2", "5": "1" }` (weights) or
`{ "3": "40", "5": "60" }` (percentages). The server always recalculates the shares itself.

| Method | Route | Description |
|---|---|---|
| POST | /api/payments | Pay your pending share (simulated) `{ expense_id }` |
| GET  | /api/payments/:id | Payment receipt (payer or receiver only) |
| GET  | /api/dashboard | Balance, stats, shared expenses, creator tracking and recent activity |
| GET  | /api/history | All your shares (pending + paid) with payment details and totals |
| GET  | /api/notifications | Latest 50 notifications + unread count |
| GET  | /api/notifications/unread-count | Unread count for the menu badge |
| PATCH | /api/notifications/:id/read | Mark one notification as read |
| PATCH | /api/notifications/read-all | Mark all notifications as read |
