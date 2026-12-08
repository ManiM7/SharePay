// All page routes of the app.
import { Navigate, Route, Routes } from 'react-router-dom';
import ProtectedRoute from './components/ProtectedRoute.jsx';
import Layout from './components/Layout.jsx';
import Login from './pages/Login.jsx';
import Dashboard from './pages/Dashboard.jsx';
import ComingSoon from './pages/ComingSoon.jsx';

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />

      {/* Everything inside here needs a logged-in user */}
      <Route element={<ProtectedRoute />}>
        <Route element={<Layout />}>
          <Route path="/" element={<Dashboard />} />
          <Route
            path="/groups"
            element={<ComingSoon title="Groups" text="Create groups and add members. Arrives in Phase 3." />}
          />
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
