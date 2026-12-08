// App shell: sidebar on desktop, top bar + bottom tab bar on mobile.
import { useEffect, useState } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../api.js';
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
  const location = useLocation();
  const [unread, setUnread] = useState(0);

  // Refresh the unread badge whenever the page changes. The notifications page
  // also sends a "notifications-changed" event after marking items as read.
  useEffect(() => {
    let cancelled = false;
    function loadCount() {
      api('/notifications/unread-count')
        .then((data) => { if (!cancelled) setUnread(data.unread_count); })
        .catch(() => {});
    }
    loadCount();
    window.addEventListener('notifications-changed', loadCount);
    return () => {
      cancelled = true;
      window.removeEventListener('notifications-changed', loadCount);
    };
  }, [location.pathname]);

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
              {to === '/notifications' && <UnreadBadge count={unread} />}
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
            <span className="tab-icon">
              <Icon />
              {to === '/notifications' && <UnreadBadge count={unread} />}
            </span>
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

function UnreadBadge({ count }) {
  if (!count) return null;
  return (
    <span className="badge">
      {count > 99 ? '99+' : count}
      <span className="sr-only"> unread</span>
    </span>
  );
}
