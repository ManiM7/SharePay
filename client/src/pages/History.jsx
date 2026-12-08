// Payment history: every share I have, split into Pending and Paid tabs.
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api.js';
import { formatDate, formatDateTime, formatRupees, plural } from '../utils/format.js';

const TABS = [
  { id: 'pending', label: 'Pending' },
  { id: 'paid', label: 'Paid' },
];

export default function History() {
  // The active tab lives in the URL (?tab=paid) so it survives a refresh.
  const [searchParams, setSearchParams] = useSearchParams();
  const tab = searchParams.get('tab') === 'paid' ? 'paid' : 'pending';

  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [groupId, setGroupId] = useState('all');
  const [search, setSearch] = useState('');

  useEffect(() => {
    api('/history')
      .then(setData)
      .catch((err) => setError(err.message));
  }, []);

  if (error) {
    return (
      <section>
        <h1 className="page-title">Payment history</h1>
        <p className="form-error">{error}</p>
      </section>
    );
  }
  if (!data) return <p className="muted">Loading history…</p>;

  const { summary, items } = data;

  // Groups that appear in my history, for the filter dropdown
  const groups = [...new Map(items.map((i) => [i.group_id, i.group_name])).entries()];

  const term = search.trim().toLowerCase();
  const visible = items.filter(
    (i) =>
      i.status === tab &&
      (groupId === 'all' || String(i.group_id) === groupId) &&
      (!term || i.title.toLowerCase().includes(term))
  );
  const filtersActive = groupId !== 'all' || term !== '';

  return (
    <section>
      <h1 className="page-title">Payment history</h1>

      {/* Tabs double as the pending / paid summary */}
      <div className="history-tabs" role="tablist" aria-label="Payment status">
        {TABS.map((t) => {
          const count = summary[`${t.id}_count`];
          const amount = summary[`${t.id}_amount`];
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              className={`history-tab is-${t.id}${tab === t.id ? ' is-active' : ''}`}
              onClick={() => setSearchParams(t.id === 'paid' ? { tab: 'paid' } : {})}
            >
              <span className="history-tab-label">
                {t.label} <span className="history-tab-count">{count}</span>
              </span>
              <strong>{formatRupees(amount)}</strong>
            </button>
          );
        })}
      </div>

      <div className="history-filters">
        <label className="sr-only" htmlFor="group-filter">Group</label>
        <select id="group-filter" className="input" value={groupId} onChange={(e) => setGroupId(e.target.value)}>
          <option value="all">All groups</option>
          {groups.map(([id, name]) => (
            <option key={id} value={String(id)}>{name}</option>
          ))}
        </select>
        <label className="sr-only" htmlFor="history-search">Search expenses</label>
        <input id="history-search" type="search" className="input" placeholder="Search by expense title"
          value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <div className="panel history-panel" role="tabpanel">
        {visible.length === 0 ? (
          <EmptyHistory tab={tab} filtersActive={filtersActive} hasAny={items.length > 0} />
        ) : (
          <>
            <p className="muted small history-count">
              Showing {plural(visible.length, tab === 'paid' ? 'paid share' : 'pending share')}
            </p>
            <table className="history-table">
              <thead>
                <tr>
                  <th scope="col">Expense</th>
                  <th scope="col">Group</th>
                  <th scope="col" className="num">Total</th>
                  <th scope="col" className="num">Your share</th>
                  <th scope="col">Status</th>
                  <th scope="col">Date</th>
                  <th scope="col"><span className="sr-only">Action</span></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((i) => (
                  <HistoryRow key={i.id} item={i} />
                ))}
              </tbody>
            </table>
          </>
        )}
      </div>
    </section>
  );
}

function HistoryRow({ item }) {
  const isPaid = item.status === 'paid';
  return (
    <tr>
      <td data-label="Expense" className="history-expense">
        <Link to={`/expenses/${item.expense_id}`}>{item.title}</Link>
        <span className="muted small">
          {item.location ? `${item.location}, ` : ''}split {item.participant_count} ways
        </span>
      </td>
      <td data-label="Group">
        <Link to={`/groups/${item.group_id}`} className="plain-link">{item.group_name}</Link>
      </td>
      <td data-label="Total" className="num">{formatRupees(item.total_amount)}</td>
      <td data-label="Your share" className="num history-share">{formatRupees(item.share_amount)}</td>
      <td data-label="Status">
        <span className={`tag ${isPaid ? 'tag-paid' : 'tag-pending'}`}>{isPaid ? 'Paid' : 'Pending'}</span>
        <span className="muted small history-status-note">
          {item.is_bill_payer
            ? 'You paid the bill'
            : isPaid
              ? `${item.payment_method || 'Paid'} to ${item.created_by_name}`
              : `Owed to ${item.created_by_name}`}
        </span>
      </td>
      <td data-label={isPaid ? 'Paid on' : 'Bill date'}>
        {isPaid && item.paid_at ? formatDateTime(item.paid_at) : formatDate(item.expense_date)}
      </td>
      <td className="history-action">
        {!isPaid && (
          <Link to={`/expenses/${item.expense_id}/pay`} className="btn btn-pay btn-small">
            Pay {formatRupees(item.share_amount)}
          </Link>
        )}
        {isPaid && item.payment_id && (
          <Link to={`/payments/${item.payment_id}`} className="btn btn-ghost btn-small" title={item.transaction_ref}>
            Receipt
          </Link>
        )}
      </td>
    </tr>
  );
}

function EmptyHistory({ tab, filtersActive, hasAny }) {
  let text;
  if (!hasAny) text = 'No shared expenses yet. When someone adds you to an expense, it shows up here.';
  else if (filtersActive) text = 'Nothing matches these filters. Try another group or search term.';
  else if (tab === 'pending') text = 'No pending payments. You are all paid up.';
  else text = 'No paid shares yet. Payments you make will appear here.';
  return <p className="empty-state">{text}</p>;
}
