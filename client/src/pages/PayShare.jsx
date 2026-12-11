// Simulated payment screen: shows who you pay and how much, then one confirmation.
// No real money moves; the server records the payment in PostgreSQL.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import Avatar from '../components/Avatar.jsx';
import { formatRupees } from '../utils/format.js';

const PROCESSING_TIME_MS = 1400; // short pause so the payment feels like it is being processed
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export default function PayShare() {
  const { id: expenseId } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [expense, setExpense] = useState(null);
  const [myShare, setMyShare] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [processing, setProcessing] = useState(false);

  useEffect(() => {
    api(`/expenses/${expenseId}`)
      .then((data) => {
        setExpense(data.expense);
        setMyShare(data.participants.find((p) => p.id === user.id) || null);
      })
      .catch((err) => setLoadError(err.message));
  }, [expenseId, user.id]);

  async function handleConfirm() {
    setError('');
    setProcessing(true);
    try {
      // Run the API call and the "processing" pause together.
      const [data] = await Promise.all([
        api('/payments', { method: 'POST', body: { expense_id: Number(expenseId) } }),
        wait(PROCESSING_TIME_MS),
      ]);
      navigate(`/payments/${data.payment_id}`, { replace: true, state: { justPaid: true } });
    } catch (err) {
      setError(err.message);
      setProcessing(false);
    }
  }

  if (loadError) return <Problem text={loadError} backTo="/groups" backLabel="Groups" />;
  if (!expense) return <p className="muted">Loading…</p>;

  const backTo = `/expenses/${expense.id}`;
  if (!myShare) {
    return <Problem text="You are not part of this expense, so there is nothing to pay." backTo={backTo} backLabel={expense.title} />;
  }
  if (myShare.status === 'own') {
    return <Problem text="This is your own expense, so you have nothing to pay." backTo={backTo} backLabel={expense.title} />;
  }
  if (myShare.status === 'paid') {
    return <Problem text="Your share of this expense is already paid." backTo={backTo} backLabel={expense.title} />;
  }

  const ownExpense = expense.created_by === user.id;

  if (processing) {
    return (
      <section className="pay-processing" role="status" aria-live="polite">
        <span className="spinner" aria-hidden="true" />
        <h1>Processing payment…</h1>
        <p className="muted">
          Paying {formatRupees(myShare.share_amount)}{ownExpense ? ' (your own share)' : ` to ${expense.created_by_name}`}
        </p>
      </section>
    );
  }

  return (
    <section className="pay-page">
      <Link to={backTo} className="back-link">‹ {expense.title}</Link>

      <div className="panel pay-card">
        <div className="pay-to">
          <Avatar name={expense.created_by_name} size={56} />
          <p className="muted">{ownExpense ? 'Your own share for' : 'Paying'}</p>
          <h1>{ownExpense ? expense.title : expense.created_by_name}</h1>
        </div>

        <p className="pay-amount">{formatRupees(myShare.share_amount)}</p>
        <p className="pay-for muted">
          Your share of {expense.title} ({expense.group_name})
        </p>

        <p className="field-hint pay-demo-note">Demo payment: no real money is moved.</p>

        {error && <p className="form-error" role="alert">{error}</p>}

        <button type="button" className="btn btn-pay btn-block" onClick={handleConfirm}>
          Confirm payment of {formatRupees(myShare.share_amount)}
        </button>
      </div>
    </section>
  );
}

function Problem({ text, backTo, backLabel }) {
  return (
    <section className="pay-page">
      <Link to={backTo} className="back-link">‹ {backLabel}</Link>
      <div className="panel empty-state"><p>{text}</p></div>
    </section>
  );
}
