// Payment confirmation / receipt screen.
import { useEffect, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { formatDateTime, formatRupees } from '../utils/format.js';

export default function PaymentSuccess() {
  const { id } = useParams();
  const { user } = useAuth();
  const location = useLocation();
  const [payment, setPayment] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api(`/payments/${id}`)
      .then((data) => setPayment(data.payment))
      .catch((err) => setError(err.message));
  }, [id]);

  if (error) {
    return (
      <section className="pay-page">
        <Link to="/" className="back-link">‹ Dashboard</Link>
        <div className="panel empty-state"><p>{error}</p></div>
      </section>
    );
  }
  if (!payment) return <p className="muted">Loading receipt…</p>;

  const justPaid = location.state?.justPaid;
  const iPaid = payment.payer_id === user.id;
  const ownShare = payment.payer_id === payment.payee_id; // creator paid their own share (older expenses)
  const manual = payment.method === 'manual'; // cash / offline, marked paid by the creator

  return (
    <section className="pay-page">
      <div className={`panel receipt${justPaid ? ' is-fresh' : ''}`}>
        <div className="receipt-top">
          <span className="success-mark" aria-hidden="true">
            <svg viewBox="0 0 52 52" width="64" height="64">
              <circle cx="26" cy="26" r="24" />
              <path d="M15 27 l7 7 l15 -16" />
            </svg>
          </span>
          <h1>{justPaid ? 'Payment successful' : manual ? 'Cash payment record' : 'Payment receipt'}</h1>
          <p className="receipt-amount">{formatRupees(payment.amount)}</p>
          <p className="muted">
            {ownShare ? 'Your own share' : iPaid ? `Paid to ${payment.payee_name}` : `Received from ${payment.payer_name}`}
          </p>
        </div>

        <dl className="receipt-details">
          <div><dt>For</dt><dd>{payment.expense_title}</dd></div>
          <div><dt>Group</dt><dd>{payment.group_name}</dd></div>
          <div><dt>From</dt><dd>{payment.payer_name}</dd></div>
          <div><dt>To</dt><dd>{payment.payee_name}</dd></div>
          <div><dt>Payment</dt><dd>{manual ? 'Manual / Cash (marked by the expense creator)' : 'Simulated (demo)'}</dd></div>
          <div><dt>Date</dt><dd>{formatDateTime(payment.paid_at)}</dd></div>
          <div><dt>Transaction ID</dt><dd className="txn-ref">{payment.transaction_ref}</dd></div>
        </dl>

        <div className="receipt-actions">
          <Link to={`/expenses/${payment.expense_id}`} className="btn btn-primary">View expense</Link>
          <Link to={`/groups/${payment.group_id}`} className="btn btn-ghost">Go to group</Link>
        </div>
      </div>
    </section>
  );
}
