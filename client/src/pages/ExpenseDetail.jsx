// One expense: totals, each person's share, and who has / hasn't paid.
import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import Avatar from '../components/Avatar.jsx';
import ProgressBar from '../components/ProgressBar.jsx';
import { formatDate, formatRupees } from '../utils/format.js';

export default function ExpenseDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const location = useLocation();
  const [expense, setExpense] = useState(null);
  const [participants, setParticipants] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    api(`/expenses/${id}`)
      .then((data) => {
        setExpense(data.expense);
        setParticipants(data.participants);
      })
      .catch((err) => setError(err.message));
  }, [id]);

  if (error) {
    return (
      <section>
        <Link to="/groups" className="back-link">‹ Groups</Link>
        <div className="panel empty-state"><p>{error}</p></div>
      </section>
    );
  }
  if (!expense) return <p className="muted">Loading expense…</p>;

  const paid = participants.filter((p) => p.status === 'paid');
  const pending = participants.filter((p) => p.status === 'pending');
  const paidAmount = paid.reduce((sum, p) => sum + Number(p.share_amount), 0);
  const pendingAmount = pending.reduce((sum, p) => sum + Number(p.share_amount), 0);
  const isCreator = expense.created_by === user.id;
  const shareAmounts = participants.map((p) => Number(p.share_amount));
  const sameShare = shareAmounts.every((s) => s === shareAmounts[0]);
  const sharedWith = participants.filter((p) => p.id !== expense.created_by).length;
  const myShare = participants.find((p) => p.id === user.id);

  return (
    <section>
      <Link to={`/groups/${expense.group_id}`} className="back-link">‹ {expense.group_name}</Link>

      {location.state?.justCreated && (
        <p className="form-success banner" role="status">
          Expense created and shared with {sharedWith} {sharedWith === 1 ? 'person' : 'people'}.
        </p>
      )}
      {location.state?.updatedMessage && (
        <p className="form-success banner" role="status">{location.state.updatedMessage}</p>
      )}

      <header className="expense-header">
        <div className="expense-title-row">
          <h1 className="page-title">{expense.title}</h1>
          {isCreator && (
            <Link to={`/expenses/${expense.id}/edit`} className="btn btn-ghost btn-small">Edit</Link>
          )}
        </div>
        <p className="muted">
          {formatDate(expense.created_at)}
          {' · '}Created by {isCreator ? 'you' : expense.created_by_name}
        </p>
        {expense.description && <p className="expense-desc">{expense.description}</p>}
      </header>

      {/* My own share: pay button when pending, receipt link when paid */}
      {myShare && myShare.status === 'pending' && (
        <div className="pay-callout">
          <p>
            {isCreator ? 'Your own share' : <>You owe <strong>{expense.created_by_name}</strong></>}
            <span className="pay-callout-amount">{formatRupees(myShare.share_amount)}</span>
          </p>
          <Link to={`/expenses/${expense.id}/pay`} className="btn btn-pay">
            Pay {formatRupees(myShare.share_amount)}
          </Link>
        </div>
      )}
      {myShare && myShare.status === 'paid' && myShare.payment_id && (
        <p className="form-success banner">
          You paid your share of {formatRupees(myShare.share_amount)}.{' '}
          <Link to={`/payments/${myShare.payment_id}`}>View receipt</Link>
        </p>
      )}

      <div className="split-summary panel">
        <div className="split-summary-total">
          <span className="muted">Total</span>
          <strong>{formatRupees(expense.total_amount)}</strong>
        </div>
        <div>
          <span className="muted">People</span>
          <strong>{participants.length}</strong>
        </div>
        <div>
          <span className="muted">{sameShare ? 'Each pays' : 'Each pays about'}</span>
          <strong>{formatRupees(Math.min(...shareAmounts))}</strong>
        </div>
        <div className="split-summary-progress">
          <ProgressBar value={paid.length} max={participants.length} label="Payment progress" />
          <p>
            <strong>{paid.length} of {participants.length} paid</strong>
            <span className="muted"> · {formatRupees(paidAmount)} collected, {formatRupees(pendingAmount)} pending</span>
          </p>
        </div>
      </div>

      <div className="status-columns">
        <StatusList
          title="Pending"
          people={pending}
          creatorId={expense.created_by}
          userId={user.id}
          empty="Everyone has paid."
        />
        <StatusList
          title="Paid"
          people={paid}
          creatorId={expense.created_by}
          userId={user.id}
          showReceipts={isCreator}
          empty="No payments yet."
        />
      </div>
    </section>
  );
}

// showReceipts: the expense creator can open the receipt of every payment they received.
function StatusList({ title, people, creatorId, userId, empty, showReceipts = false }) {
  const isPaid = title === 'Paid';
  return (
    <div className={`panel status-list ${isPaid ? 'is-paid' : 'is-pending'}`}>
      <h2 className="panel-title">
        {title} <span className="muted">({people.length})</span>
      </h2>
      {people.length === 0 && <p className="muted">{empty}</p>}
      <ul>
        {people.map((p) => (
          <li key={p.id} className="status-row">
            <Avatar name={p.full_name} size={38} />
            <div className="status-person">
              <strong>
                {p.full_name}
                {p.id === userId && <span className="muted"> (you)</span>}
              </strong>
              <span className="muted small">
                {isPaid ? `Paid on ${formatDate(p.paid_at)}` : p.email}
                {p.id === creatorId && ', created this expense'}
              </span>
              {p.payment_id && (showReceipts || p.id === userId) && (
                <Link to={`/payments/${p.payment_id}`} className="small receipt-link">View receipt</Link>
              )}
            </div>
            <span className={`tag ${isPaid ? 'tag-paid' : 'tag-pending'}`}>{formatRupees(p.share_amount)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
