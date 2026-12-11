// One expense: totals, each person's share, and who has / hasn't paid.
import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import Avatar from '../components/Avatar.jsx';
import ProgressBar from '../components/ProgressBar.jsx';
import { formatDate, formatRupees } from '../utils/format.js';
import { SPLIT_METHODS } from '../utils/split.js';

export default function ExpenseDetail() {
  const { id } = useParams();
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [expense, setExpense] = useState(null);
  const [participants, setParticipants] = useState([]);
  const [error, setError] = useState('');
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [markingId, setMarkingId] = useState(null); // person whose manual status is being saved
  const [markMessage, setMarkMessage] = useState(null); // { type: 'success' | 'error', text }

  function loadExpense() {
    return api(`/expenses/${id}`).then((data) => {
      setExpense(data.expense);
      setParticipants(data.participants);
    });
  }

  useEffect(() => {
    loadExpense().catch((err) => setError(err.message));
  }, [id]);

  // Creator only: mark a share as paid (cash / offline) or back to not paid.
  async function handleMark(person, paid) {
    setMarkingId(person.id);
    setMarkMessage(null);
    try {
      const data = await api('/payments/manual', {
        method: 'PUT',
        body: { expense_id: expense.id, user_id: person.id, paid },
      });
      await loadExpense();
      setMarkMessage({ type: 'success', text: data.message });
    } catch (err) {
      setMarkMessage({ type: 'error', text: err.message });
    } finally {
      setMarkingId(null);
    }
  }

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
  // People who have to pay: everyone except the creator, whose own share is 'own'
  const payerCount = paid.length + pending.length;
  const isCreator = expense.created_by === user.id;
  const shareAmounts = participants.map((p) => Number(p.share_amount));
  const sameShare = shareAmounts.every((s) => s === shareAmounts[0]);
  const method = SPLIT_METHODS.find((m) => m.value === expense.split_method) || SPLIT_METHODS[0];
  const sharedWith = participants.filter((p) => p.id !== expense.created_by).length;
  const myShare = participants.find((p) => p.id === user.id);
  // Only the creator can mark cash payments, and not once the group is deleted.
  const canMark = isCreator && !expense.group_deleted;

  async function handleDelete() {
    setDeleting(true);
    setDeleteError('');
    try {
      await api(`/expenses/${expense.id}`, { method: 'DELETE' });
      navigate(`/groups/${expense.group_id}`, {
        replace: true,
        state: { deletedMessage: `"${expense.title}" was deleted.` },
      });
    } catch (err) {
      setDeleteError(err.message);
      setDeleting(false);
    }
  }

  return (
    <section>
      {expense.group_deleted ? (
        <Link to="/history" className="back-link">‹ History</Link>
      ) : (
        <Link to={`/groups/${expense.group_id}`} className="back-link">‹ {expense.group_name}</Link>
      )}

      {expense.group_deleted && (
        <p className="form-note banner" role="status">
          The group "{expense.group_name}" was deleted. This expense is kept for your records and can't be changed.
        </p>
      )}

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
          {isCreator && !expense.group_deleted && (
            <div className="expense-actions">
              <Link to={`/expenses/${expense.id}/edit`} className="btn btn-ghost btn-small">Edit</Link>
              <button type="button" className="btn btn-ghost btn-small btn-danger-text"
                onClick={() => { setConfirmingDelete(true); setDeleteError(''); }}>
                Delete
              </button>
            </div>
          )}
        </div>
        <p className="muted">
          {formatDate(expense.created_at)}
          {' · '}Created by {isCreator ? 'you' : expense.created_by_name}
        </p>
        {expense.description && <p className="expense-desc">{expense.description}</p>}
      </header>

      {/* Delete confirmation (creator only). Blocked once anyone has paid. */}
      {confirmingDelete && (
        <div className="panel confirm-box" role="alertdialog" aria-labelledby="confirm-delete-title">
          {paid.length > 0 ? (
            <>
              <p id="confirm-delete-title">
                <strong>This expense can't be deleted.</strong>{' '}
                {paid.length} {paid.length === 1 ? 'person has' : 'people have'} already paid, and
                completed payments are never removed. You can still edit the description.
              </p>
              <div className="confirm-actions">
                <button type="button" className="btn btn-ghost btn-small" onClick={() => setConfirmingDelete(false)}>
                  OK
                </button>
              </div>
            </>
          ) : (
            <>
              <p id="confirm-delete-title">
                <strong>Delete "{expense.title}"?</strong>{' '}
                Everyone's shares for this expense are removed. This can't be undone.
              </p>
              {deleteError && <p className="form-error" role="alert">{deleteError}</p>}
              <div className="confirm-actions">
                <button type="button" className="btn btn-danger btn-small" onClick={handleDelete} disabled={deleting}>
                  {deleting ? 'Deleting…' : 'Delete expense'}
                </button>
                <button type="button" className="btn btn-ghost btn-small" onClick={() => setConfirmingDelete(false)}
                  disabled={deleting}>
                  Cancel
                </button>
              </div>
            </>
          )}
        </div>
      )}

      {/* My own share: pay button when pending, receipt link when paid */}
      {myShare && myShare.status === 'own' && (
        <p className="form-note banner">
          Your own share is {formatRupees(myShare.share_amount)}. You paid this bill, so there is nothing
          for you to pay: you collect the other shares.
        </p>
      )}
      {myShare && myShare.status === 'pending' && (
        <div className="pay-callout">
          <p>
            You owe <strong>{expense.created_by_name}</strong>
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
          {sameShare ? (
            <>
              <span className="muted">Each pays</span>
              <strong>{formatRupees(shareAmounts[0])}</strong>
            </>
          ) : (
            <>
              <span className="muted">Split</span>
              <strong>{method.label}</strong>
            </>
          )}
        </div>
        <div className="split-summary-progress">
          <ProgressBar value={paid.length} max={payerCount} label="Payment progress" />
          <p>
            <strong>{paid.length} of {payerCount} paid</strong>
            <span className="muted"> · {formatRupees(paidAmount)} collected, {formatRupees(pendingAmount)} pending</span>
          </p>
        </div>
      </div>

      {markMessage && (
        <p className={markMessage.type === 'error' ? 'form-error' : 'form-success'} role="status">
          {markMessage.text}
        </p>
      )}

      <div className="status-columns">
        <StatusList
          title="Pending"
          people={pending}
          creatorId={expense.created_by}
          userId={user.id}
          splitMethod={expense.split_method}
          canMark={canMark}
          markingId={markingId}
          onMark={handleMark}
          empty="Everyone has paid."
        />
        <StatusList
          title="Paid"
          people={paid}
          creatorId={expense.created_by}
          userId={user.id}
          splitMethod={expense.split_method}
          showReceipts={isCreator}
          canMark={canMark}
          markingId={markingId}
          onMark={handleMark}
          empty="No payments yet."
        />
      </div>
    </section>
  );
}

// showReceipts: the expense creator can open the receipt of every payment they received.
// splitMethod: weighted / percentage splits show each person's weight or % next to their amount.
// canMark / onMark: the creator's Paid / Not paid control for cash payments. Online payments
// can't be undone, so "Mark not paid" only appears on manual ones.
function StatusList({ title, people, creatorId, userId, empty, splitMethod, showReceipts = false,
  canMark = false, markingId = null, onMark }) {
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
                {isPaid && (p.payment_method === 'manual' ? ' · Manual / Cash' : ' · Online')}
                {p.id === creatorId && ', created this expense'}
              </span>
              {p.payment_id && (showReceipts || p.id === userId) && (
                <Link to={`/payments/${p.payment_id}`} className="small receipt-link">View receipt</Link>
              )}
              {canMark && !isPaid && (
                <button type="button" className="btn btn-ghost btn-small mark-btn"
                  onClick={() => onMark(p, true)} disabled={markingId !== null}>
                  {markingId === p.id ? 'Saving…' : 'Mark as paid (cash)'}
                </button>
              )}
              {canMark && isPaid && p.payment_method === 'manual' && (
                <button type="button" className="btn btn-ghost btn-small mark-btn"
                  onClick={() => onMark(p, false)} disabled={markingId !== null}>
                  {markingId === p.id ? 'Saving…' : 'Mark as not paid'}
                </button>
              )}
            </div>
            <span className="status-amount">
              <span className={`tag ${isPaid ? 'tag-paid' : 'tag-pending'}`}>{formatRupees(p.share_amount)}</span>
              {p.split_value !== null && splitMethod === 'weighted' && (
                <span className="small muted">weight {Number(p.split_value)}</span>
              )}
              {p.split_value !== null && splitMethod === 'percentage' && (
                <span className="small muted">{Number(p.split_value)}%</span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
