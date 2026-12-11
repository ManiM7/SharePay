// Expense list shown on a group's page, with an "Add expense" button.
// The server only returns expenses the user created or is part of.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';
import ProgressBar from './ProgressBar.jsx';
import { formatDate, formatRupees } from '../utils/format.js';

export default function GroupExpenses({ groupId }) {
  const [expenses, setExpenses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api(`/expenses/group/${groupId}`)
      .then((data) => setExpenses(data.expenses))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, [groupId]);

  const groupTotal = expenses.reduce((sum, e) => sum + Number(e.total_amount), 0);

  return (
    <div className="panel">
      <div className="panel-head">
        <div>
          <h2 className="panel-title">Expenses</h2>
          {expenses.length > 0 && (
            <p className="muted">{formatRupees(groupTotal)} spent together</p>
          )}
        </div>
        <Link to={`/groups/${groupId}/expenses/new`} className="btn btn-primary">Add expense</Link>
      </div>

      {loading && <p className="muted">Loading expenses…</p>}
      {error && <p className="form-error">{error}</p>}
      {!loading && !error && expenses.length === 0 && (
        <p className="muted expense-empty">No expenses that include you yet. Add a bill to split it with the group.</p>
      )}

      <ul className="expense-list">
        {expenses.map((e) => (
          <li key={e.id}>
            <Link to={`/expenses/${e.id}`} className="expense-row">
              <div className="expense-main">
                <strong>{e.title}</strong>
                <span className="muted">
                  {formatDate(e.created_at)}
                </span>
                <span className="muted">Created by {e.created_by_name}</span>
              </div>
              <div className="expense-amounts">
                <strong className="amount">{formatRupees(e.total_amount)}</strong>
                {e.my_status === 'own' ? (
                  <span className="tag tag-paid">You: {formatRupees(e.my_share)} own share</span>
                ) : e.my_share !== null ? (
                  <span className={`tag ${e.my_status === 'paid' ? 'tag-paid' : 'tag-pending'}`}>
                    You: {formatRupees(e.my_share)} {e.my_status === 'paid' ? 'paid' : 'due'}
                  </span>
                ) : (
                  <span className="muted small">You're not in this split</span>
                )}
              </div>
              <div className="expense-progress">
                <ProgressBar value={e.paid_count} max={e.participant_count} label={`${e.title} payment progress`} />
                <span className="small muted">{e.paid_count} of {e.participant_count} paid</span>
              </div>
            </Link>
            {e.my_status === 'pending' && (
              <Link to={`/expenses/${e.id}/pay`} className="btn btn-pay btn-small row-pay">
                Pay {formatRupees(e.my_share)}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
