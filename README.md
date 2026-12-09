# SharePay – Community Expense Split

A prototype web app for splitting shared expenses (restaurants, trips, hotels) equally
within a group and tracking who has paid.

**Stack:** React (Vite) · Node.js + Express · PostgreSQL

> Prototype only: passwords are stored as bcrypt hashes, but the API trusts the `x-user-id` header, so login is not fully secure.

## How it works
There is only one role: **user**. Every user has the same permissions.

1. A user signs up (or logs in) with email and password, and creates a group, adding other registered users.
2. Any group member adds an expense: title, total amount, an optional description and the participants
   (the creator can include themselves).
3. The total is split equally (calculated in paise, so the shares always add up exactly).
4. Every participant, including the creator if selected, sees a pending share and clicks **Pay**.
5. The payment is simulated and stored in PostgreSQL; duplicate payments are blocked.
6. Everyone sees who has paid and who is pending; the creator tracks progress on the dashboard.
7. The creator can edit or delete their expense. Once anyone has paid, the amount and people
   are locked and the expense can't be deleted, so completed payments are never changed.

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
| GET  | /api/groups | Groups the current user belongs to |
| POST | /api/groups | Create a group `{ name, member_ids }` |
| GET  | /api/groups/:id | Group details and members (members only) |
| POST | /api/groups/:id/members | Add members `{ user_ids }` (any group member) |
| DELETE | /api/groups/:id/members/:userId | Remove a member or leave (any group member; blocked while they have unsettled payments) |
| POST | /api/expenses | Create an expense and split it equally `{ group_id, title, description?, total_amount, participant_ids }` |
| PUT  | /api/expenses/:id | Edit an expense (creator only); amount and people are locked once anyone has paid |
| DELETE | /api/expenses/:id | Delete an expense (creator only, blocked once anyone has paid) |
| GET  | /api/expenses/group/:groupId | A group's expenses with paid/pending progress |
| GET  | /api/expenses/:id | One expense with every participant's share and status |
| POST | /api/payments | Pay your pending share (simulated) `{ expense_id }` |
| GET  | /api/payments/:id | Payment receipt (payer or receiver only) |
| GET  | /api/dashboard | Balance, stats, shared expenses, creator tracking and recent activity |
| GET  | /api/history | All your shares (pending + paid) with payment details and totals |
| GET  | /api/notifications | Latest 50 notifications + unread count |
| GET  | /api/notifications/unread-count | Unread count for the menu badge |
| PATCH | /api/notifications/:id/read | Mark one notification as read |
| PATCH | /api/notifications/read-all | Mark all notifications as read |
