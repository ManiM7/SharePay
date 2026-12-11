// In-app notifications list with read/unread status.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { GroupIcon } from '../components/Icons.jsx';
import { formatDateTime, timeAgo } from '../utils/format.js';

// How each notification type looks
const TYPE_STYLE = {
  group_added: { label: 'Added to group', symbol: <GroupIcon /> },
  group_removed: { label: 'Removed from group', symbol: <GroupIcon /> },
  payment_request: { label: 'Payment request', symbol: '₹' },
  payment_received: { label: 'Payment received', symbol: '✓' },
  payment_marked: { label: 'Payment status updated', symbol: '✓' },
};

// Where tapping a notification takes you
function linkFor(n) {
  if ((n.type === 'payment_received' || n.type === 'payment_marked') && n.payment_id) return `/payments/${n.payment_id}`;
  if (n.expense_id) return `/expenses/${n.expense_id}`;
  if (n.group_id) return `/groups/${n.group_id}`;
  return '/';
}

// Lets the menu badge know it should refresh its count
function announceChange() {
  window.dispatchEvent(new Event('notifications-changed'));
}

export default function Notifications() {
  const [items, setItems] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [marking, setMarking] = useState(false);

  useEffect(() => {
    api('/notifications')
      .then((data) => {
        setItems(data.notifications);
        setUnreadCount(data.unread_count);
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  function markOneRead(n) {
    if (n.is_read) return;
    // Update the screen straight away, then save to the server.
    setItems((list) => list.map((x) => (x.id === n.id ? { ...x, is_read: true } : x)));
    setUnreadCount((count) => Math.max(0, count - 1));
    api(`/notifications/${n.id}/read`, { method: 'PATCH' })
      .then(announceChange)
      .catch(() => {});
  }

  async function markAllRead() {
    setMarking(true);
    try {
      await api('/notifications/read-all', { method: 'PATCH' });
      setItems((list) => list.map((x) => ({ ...x, is_read: true })));
      setUnreadCount(0);
      announceChange();
    } catch (err) {
      setError(err.message);
    } finally {
      setMarking(false);
    }
  }

  const visible = filter === 'unread' ? items.filter((n) => !n.is_read) : items;

  return (
    <section className="narrow-wide">
      <div className="page-head">
        <h1 className="page-title">Notifications</h1>
        <button type="button" className="btn btn-ghost btn-small" onClick={markAllRead}
          disabled={marking || unreadCount === 0}>
          Mark all as read
        </button>
      </div>

      <div className="segmented" role="group" aria-label="Show">
        <button type="button" className={filter === 'all' ? 'is-active' : ''} aria-pressed={filter === 'all'}
          onClick={() => setFilter('all')}>
          All
        </button>
        <button type="button" className={filter === 'unread' ? 'is-active' : ''} aria-pressed={filter === 'unread'}
          onClick={() => setFilter('unread')}>
          Unread {unreadCount > 0 && <span className="segmented-count">{unreadCount}</span>}
        </button>
      </div>

      {loading && <p className="muted">Loading notifications…</p>}
      {error && <p className="form-error">{error}</p>}

      {!loading && !error && visible.length === 0 && (
        <div className="panel empty-state">
          <p>
            {filter === 'unread'
              ? 'No unread notifications. You are all caught up.'
              : 'No notifications yet. You will hear about new groups, expenses and payments here.'}
          </p>
        </div>
      )}

      {visible.length > 0 && (
        <ul className="panel notif-list">
          {visible.map((n) => {
            const style = TYPE_STYLE[n.type] || { label: 'Notification', symbol: '•' };
            return (
              <li key={n.id}>
                <Link
                  to={linkFor(n)}
                  className={`notif-item type-${n.type}${n.is_read ? '' : ' is-unread'}`}
                  onClick={() => markOneRead(n)}
                >
                  <span className="notif-symbol" aria-hidden="true">{style.symbol}</span>
                  <span className="notif-body">
                    <span className="notif-message">{n.message}</span>
                    <span className="notif-meta">
                      {style.label}, <time dateTime={n.created_at} title={formatDateTime(n.created_at)}>{timeAgo(n.created_at)}</time>
                    </span>
                  </span>
                  {!n.is_read && <span className="unread-dot"><span className="sr-only">Unread</span></span>}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
