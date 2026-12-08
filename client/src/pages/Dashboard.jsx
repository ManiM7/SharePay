// Dashboard: balance, payment progress, stats, things to pay/collect, recent activity.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import Avatar from '../components/Avatar.jsx';
import ProgressBar from '../components/ProgressBar.jsx';
import { formatDate, formatDateTime, formatRupees, plural } from '../utils/format.js';

export default function Dashboard() {
  const { user } = useAuth();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api('/dashboard')
      .then(setData)
      .catch((err) => setError(err.message));
  }, []);

  const firstName = user.full_name.split(' ')[0];

  if (error) {
    return (
      <section>
        <h1 className="page-title">Hi, {firstName}</h1>
        <p className="form-error">{error}</p>
      </section>
    );
  }
  if (!data) return <p className="muted">Loading your dashboard…</p>;

  const { summary, shared, collecting, activity } = data;
  const shareTotal = Number(summary.my_share_total);
  const sharePaid = Number(summary.my_share_paid);
  const percentPaid = shareTotal > 0 ? Math.round((sharePaid / shareTotal) * 100) : 0;

  return (
    <section className="dashboard">
      <h1 className="page-title">Hi, {firstName}</h1>

      {/* Balance: what I owe vs what I'm owed */}
      <div className="balance">
        <div className="balance-side">
          <span className="balance-label">You owe</span>
          <strong className="balance-amount">{formatRupees(summary.you_owe)}</strong>
          <span className="balance-note">
            {summary.you_owe_count > 0 ? `across ${plural(summary.you_owe_count, 'expense')}` : 'All settled'}
          </span>
        </div>
        <div className="balance-side">
          <span className="balance-label">Owed to you</span>
          <strong className="balance-amount">{formatRupees(summary.owed_to_you)}</strong>
          <span className="balance-note">
            {summary.owed_to_you_count > 0
              ? `${plural(summary.owed_to_you_count, 'share')} still pending`
              : 'Nothing pending'}
          </span>
        </div>
        <div className="balance-progress">
          <ProgressBar value={sharePaid} max={shareTotal} label="Your shares paid" />
          <p>
            {shareTotal > 0
              ? `${percentPaid}% of your shares paid: ${formatRupees(sharePaid)} of ${formatRupees(shareTotal)}`
              : 'No shared expenses yet'}
          </p>
        </div>
      </div>

      {/* Stats */}
      <dl className="stats">
        <div>
          <dt>Total shared</dt>
          <dd>{formatRupees(summary.spent_together)}</dd>
          <span>{plural(summary.expense_count, 'expense')}</span>
        </div>
        <div>
          <dt>Pending payments</dt>
          <dd>{summary.you_owe_count}</dd>
          <span>{formatRupees(summary.you_owe)} to pay</span>
        </div>
        <div>
          <dt>Completed payments</dt>
          <dd>{summary.completed_payments}</dd>
          <span>{formatRupees(summary.completed_amount)} paid</span>
        </div>
        <div>
          <dt>Active groups</dt>
          <dd>{summary.active_groups}</dd>
          <Link to="/groups">View groups</Link>
        </div>
      </dl>

      <div className="dash-grid">
        {/* Shared expenses I am part of (pending first), with my share and status */}
        <div className="panel">
          <h2 className="panel-title">Shared with you</h2>
          {shared.length === 0 ? (
            <p className="muted">No shared expenses yet. When someone adds you to an expense, it appears here.</p>
          ) : (
            <ul className="dash-list">
              {shared.map((item) => (
                <li key={item.expense_id}>
                  <Link to={`/expenses/${item.expense_id}`} className="dash-item-main">
                    <strong>{item.title}</strong>
                    <span className="muted small">
                      {item.group_name}, total {formatRupees(item.total_amount)}
                      {item.created_by !== user.id && `, by ${item.created_by_name}`}
                    </span>
                  </Link>
                  {item.status === 'pending' ? (
                    <Link to={`/expenses/${item.expense_id}/pay`} className="btn btn-pay btn-small">
                      Pay {formatRupees(item.share_amount)}
                    </Link>
                  ) : (
                    <span className="tag tag-paid">Paid {formatRupees(item.share_amount)}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Expenses I created that still have pending shares */}
        <div className="panel">
          <h2 className="panel-title">Tracking your expenses</h2>
          {collecting.length === 0 ? (
            <p className="muted">No pending payments on expenses you created.</p>
          ) : (
            <ul className="dash-list">
              {collecting.map((item) => (
                <li key={item.expense_id} className="collect-item">
                  <Link to={`/expenses/${item.expense_id}`} className="dash-item-main">
                    <strong>{item.title}</strong>
                    <span className="muted small">
                      {item.paid_count} of {item.participant_count} paid, {formatRupees(item.pending_amount)} pending
                    </span>
                  </Link>
                  <ProgressBar value={item.paid_count} max={item.participant_count} label={`${item.title} progress`} />
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Recent activity */}
        <div className="panel dash-activity">
          <h2 className="panel-title">Recent activity</h2>
          {activity.length === 0 ? (
            <p className="muted">Nothing yet. Create a group and add an expense to get started.</p>
          ) : (
            <ul className="activity-list">
              {activity.map((a) => (
                <li key={`${a.type}-${a.payment_id || a.expense_id}`}>
                  <Avatar name={a.actor_name} size={36} />
                  <div className="activity-text">
                    <p>{describeActivity(a, user.id)}</p>
                    <span className="muted small">
                      {a.group_name}, {a.type === 'payment' ? formatDateTime(a.happened_at) : formatDate(a.happened_at)}
                    </span>
                  </div>
                  <Link
                    to={a.type === 'payment' ? `/payments/${a.payment_id}` : `/expenses/${a.expense_id}`}
                    className={`activity-amount ${a.type === 'payment' ? 'is-payment' : ''}`}
                  >
                    {formatRupees(a.amount)}
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* Profile */}
        <div className="panel dash-profile">
          <div className="dash-profile-head">
            <Avatar name={user.full_name} size={48} />
            <div>
              <strong>{user.full_name}</strong>
              <span className="muted small">@{user.username}</span>
            </div>
          </div>
          <dl className="profile-list">
            <div><dt>Email</dt><dd>{user.email}</dd></div>
            <div><dt>Phone</dt><dd>{user.phone || '—'}</dd></div>
            <div><dt>UPI ID</dt><dd>{user.upi_id || '—'}</dd></div>
            <div><dt>Received</dt><dd>{formatRupees(summary.received_amount)} from {plural(summary.received_payments, 'payment')}</dd></div>
          </dl>
        </div>
      </div>
    </section>
  );
}

// Turns an activity row into a readable sentence from my point of view.
function describeActivity(a, myId) {
  const actor = a.actor_id === myId ? 'You' : a.actor_name;
  if (a.type === 'payment') {
    if (a.actor_id === a.other_id) return `${actor} paid ${a.actor_id === myId ? 'your' : 'their'} own share of ${a.title}`;
    return a.actor_id === myId
      ? `You paid ${a.other_name} for ${a.title}`
      : `${actor} paid you for ${a.title}`;
  }
  return `${actor} added ${a.title}`;
}
