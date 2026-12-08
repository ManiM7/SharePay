// Simulated payment screen: pick a demo method, enter the demo PIN, pay.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import Avatar from '../components/Avatar.jsx';
import { formatRupees } from '../utils/format.js';

const METHODS = [
  { id: 'UPI', title: 'UPI', detail: (user) => `From ${user.upi_id || 'your UPI ID'}` },
  { id: 'Card', title: 'Debit card', detail: () => 'Demo Visa ending 4242' },
  { id: 'Wallet', title: 'Wallet', detail: () => 'SharePay demo wallet' },
];

const PROCESSING_TIME_MS = 1400; // short pause so the payment feels like it is being processed
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export default function PayShare() {
  const { id: expenseId } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [expense, setExpense] = useState(null);
  const [myShare, setMyShare] = useState(null);
  const [loadError, setLoadError] = useState('');

  const [method, setMethod] = useState('UPI');
  const [pin, setPin] = useState('');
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

  async function handlePay(event) {
    event.preventDefault();
    setError('');
    if (!/^\d{4}$/.test(pin)) return setError('Enter your 4-digit PIN.');

    setProcessing(true);
    try {
      // Run the API call and the "processing" pause together.
      const [data] = await Promise.all([
        api('/payments', { method: 'POST', body: { expense_id: Number(expenseId), method, pin } }),
        wait(PROCESSING_TIME_MS),
      ]);
      navigate(`/payments/${data.payment_id}`, { replace: true, state: { justPaid: true } });
    } catch (err) {
      setError(err.message);
      setPin('');
      setProcessing(false);
    }
  }

  if (loadError) return <Problem text={loadError} backTo="/groups" backLabel="Groups" />;
  if (!expense) return <p className="muted">Loading…</p>;

  const backTo = `/expenses/${expense.id}`;
  if (!myShare) {
    return <Problem text="You are not part of this expense, so there is nothing to pay." backTo={backTo} backLabel={expense.title} />;
  }
  if (myShare.status === 'paid') {
    return <Problem text="Your share of this expense is already paid." backTo={backTo} backLabel={expense.title} />;
  }

  if (processing) {
    return (
      <section className="pay-processing" role="status" aria-live="polite">
        <span className="spinner" aria-hidden="true" />
        <h1>Processing payment…</h1>
        <p className="muted">Paying {formatRupees(myShare.share_amount)} to {expense.created_by_name}</p>
      </section>
    );
  }

  return (
    <section className="pay-page">
      <Link to={backTo} className="back-link">‹ {expense.title}</Link>

      <div className="panel pay-card">
        <div className="pay-to">
          <Avatar name={expense.created_by_name} size={56} />
          <p className="muted">Paying</p>
          <h1>{expense.created_by_name}</h1>
          <p className="muted small">{expense.created_by_upi}</p>
        </div>

        <p className="pay-amount">{formatRupees(myShare.share_amount)}</p>
        <p className="pay-for muted">
          Your share of {expense.title} ({expense.group_name})
        </p>

        <form onSubmit={handlePay} noValidate>
          <fieldset className="pay-methods">
            <legend>Pay with</legend>
            {METHODS.map((m) => (
              <label key={m.id} className={`pay-method${method === m.id ? ' is-selected' : ''}`}>
                <input type="radio" name="method" value={m.id} checked={method === m.id}
                  onChange={() => setMethod(m.id)} />
                <span>
                  <strong>{m.title}</strong>
                  <small>{m.detail(user)}</small>
                </span>
              </label>
            ))}
          </fieldset>

          <label htmlFor="pin" className="pin-label">Enter PIN</label>
          <input
            id="pin"
            className="input pin-input"
            type="password"
            inputMode="numeric"
            autoComplete="off"
            maxLength={4}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, ''))}
            aria-describedby="pin-hint"
          />
          <p id="pin-hint" className="field-hint">Demo PIN: 1234. No real money is moved.</p>

          {error && <p className="form-error" role="alert">{error}</p>}

          <button type="submit" className="btn btn-pay btn-block">
            Pay {formatRupees(myShare.share_amount)}
          </button>
        </form>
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
