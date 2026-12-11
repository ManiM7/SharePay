// Dashboard: balance, payment progress, stats, things to pay/collect, charts, settle up, recent activity.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import Avatar from '../components/Avatar.jsx';
import ProgressBar from '../components/ProgressBar.jsx';
import { PaidPendingBar, PaidPendingLegend, RankedBars } from '../components/Charts.jsx';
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

  const { summary, shared, tracking, tracking_totals: totals, balances, by_group: byGroup, activity } = data;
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
          {shared.length > 0 && (
            <Link to="/history" className="panel-foot-link">See all your shares in History ›</Link>
          )}
        </div>

        {/* Expenses I created: money paid vs pending, overall and per expense */}
        <div className="panel">
          <div className="panel-head">
            <h2 className="panel-title">Tracking your expenses</h2>
            {totals.expense_count > 0 && (
              <span className="muted small">
                {totals.open_count} open, {totals.expense_count - totals.open_count} fully paid
              </span>
            )}
          </div>
          {tracking.length === 0 ? (
            <>
              <p className="muted">
                Expenses you create show up here, with how much has been paid and who is still pending.
              </p>
              <Link to="/groups" className="btn btn-ghost btn-small empty-action">Add an expense</Link>
            </>
          ) : (
            <>
              <div className="track-overview">
                <p className="track-headline">
                  <strong>{formatRupees(totals.paid)}</strong>
                  <span className="muted"> paid of {formatRupees(Number(totals.paid) + Number(totals.pending))}</span>
                </p>
                <PaidPendingBar paid={totals.paid} pending={totals.pending} size="thick"
                  label="All expenses you created" />
                <PaidPendingLegend paid={totals.paid} pending={totals.pending} />
                <p className="muted small track-received">
                  Received from others so far: <strong>{formatRupees(summary.received_amount)}</strong>{' '}
                  ({plural(summary.received_payments, 'payment')})
                </p>
              </div>

              <ul className="track-list">
                {tracking.map((item) => {
                  const done = Number(item.pending_amount) === 0;
                  const paidPeople = item.people.filter((p) => p.status === 'paid');
                  const pendingPeople = item.people.filter((p) => p.status === 'pending');
                  return (
                    <li key={item.expense_id}>
                      <div className="track-row-head">
                        <Link to={`/expenses/${item.expense_id}`} className="dash-item-main">
                          <strong>{item.title}</strong>
                          <span className="muted small">
                            {item.group_name}, {item.paid_count} of {item.participant_count} paid
                          </span>
                        </Link>
                        {done ? (
                          <span className="tag tag-paid">Fully paid</span>
                        ) : (
                          <span className="track-amount">
                            <strong>{formatRupees(item.pending_amount)}</strong>
                            <span className="muted small"> pending</span>
                          </span>
                        )}
                      </div>
                      <PaidPendingBar paid={item.paid_amount} pending={item.pending_amount} label={item.title}>
                        <p className="tip-title">{item.title}</p>
                        <p><strong>{formatRupees(item.paid_amount)}</strong> paid by {nameList(paidPeople)}</p>
                        {pendingPeople.length > 0 && (
                          <p><strong>{formatRupees(item.pending_amount)}</strong> pending from {nameList(pendingPeople)}</p>
                        )}
                      </PaidPendingBar>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
        </div>

        {/* Recent activity */}
        <div className="panel dash-activity">
          <h2 className="panel-title">Recent activity</h2>
          {activity.length === 0 ? (
            <>
              <p className="muted">Nothing yet. Create a group and add an expense to get started.</p>
              <Link to="/groups/new" className="btn btn-primary btn-small empty-action">Create a group</Link>
            </>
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

        <div className="dash-side">
          {/* Settle up: what I owe each person and what they owe me */}
          <div className="panel">
            <h2 className="panel-title">Settle up</h2>
            {balances.length === 0 ? (
              <p className="muted">You're all settled up. Nobody owes you and you owe nobody.</p>
            ) : (
              <ul className="settle-list">
                {balances.map((b) => {
                  const iOwe = Number(b.i_owe);
                  const theyOwe = Number(b.they_owe);
                  const net = theyOwe - iOwe;
                  return (
                    <li key={b.id}>
                      <Avatar name={b.full_name} size={36} />
                      <div className="settle-text">
                        <strong>{b.full_name}</strong>
                        <span className="muted small">
                          {iOwe > 0 && theyOwe > 0
                            ? `You owe ${formatRupees(iOwe)}, they owe ${formatRupees(theyOwe)}`
                            : iOwe > 0
                              ? `${plural(b.i_owe_count, 'share')} to pay`
                              : `${plural(b.they_owe_count, 'share')} pending`}
                        </span>
                      </div>
                      <div className="settle-side">
                        <span className={`tag ${net >= 0 ? 'tag-paid' : 'tag-pending'}`}>
                          {net >= 0 ? 'Owes you' : 'You owe'} {formatRupees(Math.abs(net))}
                        </span>
                        {iOwe > 0 && b.next_expense_id && (
                          <Link to={`/expenses/${b.next_expense_id}/pay`} className="btn btn-pay btn-small">
                            Pay {formatRupees(b.next_share)}
                          </Link>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            {balances.some((b) => Number(b.i_owe) > 0 && Number(b.they_owe) > 0) && (
              <p className="muted small settle-note">
                Shares are paid one by one, so the amount shown is the difference: it is not deducted automatically.
              </p>
            )}
          </div>

          {/* My share of spending per group */}
          <div className="panel">
            <h2 className="panel-title">Your spending by group</h2>
            {byGroup.length === 0 ? (
              <p className="muted">Your share of each group's expenses will show here.</p>
            ) : (
              <RankedBars
                label="Your share of spending per group"
                rows={byGroup.map((g) => ({
                  key: g.id,
                  label: g.name,
                  value: g.total,
                  tip: (
                    <>
                      <p className="tip-title">{g.name}</p>
                      <p><strong>{formatRupees(g.total)}</strong> your share in {plural(g.share_count, 'expense')}</p>
                      <p><strong>{formatRupees(g.paid)}</strong> paid, {formatRupees(Number(g.total) - Number(g.paid))} pending</p>
                    </>
                  ),
                }))}
              />
            )}
          </div>
        </div>
      </div>
    </section>
  );
}

// ["Hari", "You", "Ammar"] -> "Hari, you and Ammar"
function nameList(people) {
  const names = people.map((p) => (p.is_me ? 'you' : p.name));
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

// Turns an activity row into a readable sentence from my point of view.
function describeActivity(a, myId) {
  const actor = a.actor_id === myId ? 'You' : a.actor_name;
  if (a.type === 'payment') {
    if (a.actor_id === a.other_id) return `${actor} paid ${a.actor_id === myId ? 'your' : 'their'} own share of ${a.title}`;
    const cash = a.method === 'manual' ? ' (cash)' : '';
    return a.actor_id === myId
      ? `You paid ${a.other_name} for ${a.title}${cash}`
      : `${actor} paid you for ${a.title}${cash}`;
  }
  return `${actor} added ${a.title}`;
}
