// App shell: sidebar on desktop, top bar + bottom tab bar on mobile.
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import Avatar from './Avatar.jsx';
import { BellIcon, GroupIcon, HistoryIcon, HomeIcon, LogoutIcon } from './Icons.jsx';

const NAV_ITEMS = [
  { to: '/', label: 'Dashboard', icon: HomeIcon, end: true },
  { to: '/groups', label: 'Groups', icon: GroupIcon },
  { to: '/history', label: 'History', icon: HistoryIcon },
  { to: '/notifications', label: 'Alerts', icon: BellIcon },
];

export default function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();

  function handleLogout() {
    logout();
    navigate('/login', { replace: true });
  }

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">₹</span>SharePay
        </div>

        <nav className="side-nav" aria-label="Main">
          {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className="side-link">
              <Icon />
              {label}
            </NavLink>
          ))}
        </nav>

        <div className="side-user">
          <Avatar name={user.full_name} size={38} />
          <div className="side-user-text">
            <strong>{user.full_name}</strong>
            <span>@{user.username}</span>
          </div>
          <button className="icon-btn" onClick={handleLogout} aria-label="Log out" title="Log out">
            <LogoutIcon />
          </button>
        </div>
      </aside>

      <header className="topbar">
        <div className="brand">
          <span className="brand-mark">₹</span>SharePay
        </div>
        <button className="icon-btn" onClick={handleLogout} aria-label="Log out" title="Log out">
          <LogoutIcon />
        </button>
      </header>

      <main className="content">
        <Outlet />
      </main>

      <nav className="tabbar" aria-label="Main">
        {NAV_ITEMS.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end} className="tab-link">
            <Icon />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
