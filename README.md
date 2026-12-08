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
(users table + demo users in Phase 1).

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

## API (so far)
| Method | Route | Description |
|---|---|---|
| GET  | /api/health | Server + database status |
| POST | /api/auth/login | Log in with `{ username, password }` |
| GET  | /api/auth/me | Current user (needs `x-user-id` header) |
| GET  | /api/auth/demo-users | Demo accounts for the login page |
