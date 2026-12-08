# SharePay – Community Expense Split

A prototype web app for splitting shared expenses (restaurants, trips, hotels) equally
within a group and tracking who has paid.

**Stack:** React (Vite) · Node.js + Express · PostgreSQL

> Prototype only: passwords are stored as plain text and login is not secure.

## Project structure

```
SharePay/
├── server/            Express REST API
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
Create the `sharepay_db` database in PostgreSQL and run the SQL for each phase
(Phase 1: users + demo users, Phase 2: expense_groups + group_members + demo groups, Phase 3: expenses + expense_participants + demo expenses, Phase 4: payments, Phase 7: notifications).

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
All demo users use the password **demo123**:
`arjun`, `priya`, `rahul`, `sneha`, `vikram`, `ananya`

## Demo payments
Payments are simulated: pick UPI, Card or Wallet and enter the demo PIN **1234**.
No real money moves, but the payment is stored in PostgreSQL and the share is marked paid.

## API (so far)
| Method | Route | Description |
|---|---|---|
| GET  | /api/health | Server + database status |
| POST | /api/auth/login | Log in with `{ username, password }` |
| GET  | /api/auth/me | Current user (needs `x-user-id` header) |
| GET  | /api/auth/demo-users | Demo accounts for the login page |
| GET  | /api/users | All registered users (member picker) |
| GET  | /api/groups | Groups the current user belongs to |
| POST | /api/groups | Create a group `{ name, group_type, description, member_ids }` |
| GET  | /api/groups/:id | Group details and members (members only) |
| POST | /api/groups/:id/members | Add members `{ user_ids }` (group admin only) |
| POST | /api/expenses | Create an expense and split it equally `{ group_id, title, location, description, total_amount, expense_date, participant_ids }` |
| GET  | /api/expenses/group/:groupId | A group's expenses with paid/pending progress |
| GET  | /api/expenses/:id | One expense with every participant's share and status |
| POST | /api/payments | Pay your pending share (simulated) `{ expense_id, method, pin }` |
| GET  | /api/payments/:id | Payment receipt (payer or receiver only) |
| GET  | /api/dashboard | Balance, stats, pending shares, collections and recent activity |
| GET  | /api/history | All your shares (pending + paid) with payment details and totals |
| GET  | /api/notifications | Latest 50 notifications + unread count |
| GET  | /api/notifications/unread-count | Unread count for the menu badge |
| PATCH | /api/notifications/:id/read | Mark one notification as read |
| PATCH | /api/notifications/read-all | Mark all notifications as read |
