// All page routes of the app.
import { Navigate, Route, Routes } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import ComingSoon from './pages/ComingSoon.jsx';
import Groups from './pages/Groups.jsx';
import NewGroup from './pages/NewGroup.jsx';
import GroupDetail from './pages/GroupDetail.jsx';
import NewExpense from './pages/NewExpense.jsx';
import ExpenseDetail from './pages/ExpenseDetail.jsx';
import PayShare from './pages/PayShare.jsx';
import PaymentSuccess from './pages/PaymentSuccess.jsx';

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />

      {/* Everything inside here needs a logged-in user */}
      <Route element={<ProtectedRoute />}>
        <Route element={<Layout />}>
          <Route path="/" element={<Dashboard />} />
          <Route path="/groups" element={<Groups />} />
          <Route path="/groups/new" element={<NewGroup />} />
          <Route path="/groups/:id" element={<GroupDetail />} />
          <Route path="/groups/:id/expenses/new" element={<NewExpense />} />
          <Route path="/expenses/:id" element={<ExpenseDetail />} />
          <Route path="/expenses/:id/pay" element={<PayShare />} />
          <Route path="/payments/:id" element={<PaymentSuccess />} />
          <Route
            path="/history"
            element={<ComingSoon title="Payment history" text="Your paid and pending shares. Arrives in Phase 6." />}
          />
          <Route
            path="/notifications"
            element={<ComingSoon title="Notifications" text="Updates about groups, expenses and payments. Arrives in Phase 7." />}
          />
        </Route>
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
