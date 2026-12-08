// Form to add a shared expense to a group, with a live equal-split preview.
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import Avatar from '../components/Avatar.jsx';
import { formatRupees, todayString } from '../utils/format.js';
import { splitEqually, toPaise } from '../utils/split.js';

const MAX_PAISE = 1000000 * 100; // ₹10,00,000

export default function NewExpense() {
  const { id: groupId } = useParams();
  const { user } = useAuth();
  const navigate = useNavigate();

  const [group, setGroup] = useState(null);
  const [members, setMembers] = useState([]);
  const [loadError, setLoadError] = useState('');

  const [title, setTitle] = useState('');
  const [location, setLocation] = useState('');
  const [amount, setAmount] = useState('');
  const [expenseDate, setExpenseDate] = useState(todayString());
  const [description, setDescription] = useState('');
  const [participantIds, setParticipantIds] = useState([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Load the group's members; everyone is ticked by default.
  useEffect(() => {
    api(`/groups/${groupId}`)
      .then((data) => {
        setGroup(data.group);
        setMembers(data.members);
        setParticipantIds(data.members.map((m) => m.id));
      })
      .catch((err) => setLoadError(err.message));
  }, [groupId]);

  // ----- live split preview -----
  const totalPaise = toPaise(amount);
  const count = participantIds.length;
  const shares = totalPaise ? splitEqually(totalPaise, count) : [];
  const amountProblem = getAmountProblem(amount, totalPaise);
  const isUneven = shares.length > 1 && shares[0] !== shares[shares.length - 1];

  function toggleParticipant(id) {
    setParticipantIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    if (title.trim().length < 2) return setError('Title must be at least 2 characters.');
    if (amountProblem) return setError(amountProblem);
    if (count < 2) return setError('Select at least 2 people to split with.');
    if (totalPaise < count) return setError('Amount is too small to split between these people.');

    setSaving(true);
    try {
      const data = await api('/expenses', {
        method: 'POST',
        body: {
          group_id: Number(groupId),
          title,
          location,
          description,
          total_amount: amount.trim(),
          expense_date: expenseDate,
          participant_ids: participantIds,
        },
      });
      navigate(`/expenses/${data.id}`, { state: { justCreated: true } });
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  if (loadError) {
    return (
      <section>
        <Link to="/groups" className="back-link">‹ Groups</Link>
        <div className="panel empty-state"><p>{loadError}</p></div>
      </section>
    );
  }
  if (!group) return <p className="muted">Loading group…</p>;

  return (
    <section>
      <Link to={`/groups/${groupId}`} className="back-link">‹ {group.name}</Link>
      <h1 className="page-title">Add expense</h1>

      <form className="expense-form" onSubmit={handleSubmit} noValidate>
        <div className="panel form">
          <label htmlFor="title">What was it for?</label>
          <input id="title" className="input" maxLength={80} placeholder="e.g. Dinner at the beach"
            value={title} onChange={(e) => setTitle(e.target.value)} />

          <label htmlFor="amount">Total amount (₹)</label>
          <input id="amount" className="input input-amount" inputMode="decimal" placeholder="0"
            value={amount} onChange={(e) => setAmount(e.target.value)}
            aria-invalid={Boolean(amount && amountProblem)} aria-describedby="amount-hint" />
          <p id="amount-hint" className={`field-hint${amount && amountProblem ? ' is-error' : ''}`}>
            {amount && amountProblem ? amountProblem : 'Up to 2 decimals, maximum ₹10,00,000.'}
          </p>

          <div className="field-row">
            <div>
              <label htmlFor="location">Location <span className="muted">(optional)</span></label>
              <input id="location" className="input" maxLength={100} placeholder="e.g. Baga Beach, Goa"
                value={location} onChange={(e) => setLocation(e.target.value)} />
            </div>
            <div>
              <label htmlFor="date">Date</label>
              <input id="date" type="date" className="input" max={todayString()}
                value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} />
            </div>
          </div>

          <label htmlFor="description">Description <span className="muted">(optional)</span></label>
          <textarea id="description" className="input" rows={2} maxLength={255}
            value={description} onChange={(e) => setDescription(e.target.value)} />

          <fieldset className="participants">
            <legend>
              Split between <span className="muted">({count} of {members.length} selected)</span>
            </legend>
            <div className="participant-actions">
              <button type="button" className="link-btn" onClick={() => setParticipantIds(members.map((m) => m.id))}>
                Select all
              </button>
              <button type="button" className="link-btn" onClick={() => setParticipantIds([])}>
                Clear
              </button>
            </div>
            <ul className="participant-list">
              {members.map((m) => (
                <li key={m.id}>
                  <label className={`participant-option${participantIds.includes(m.id) ? ' is-selected' : ''}`}>
                    <input type="checkbox" checked={participantIds.includes(m.id)}
                      onChange={() => toggleParticipant(m.id)} />
                    <Avatar name={m.full_name} size={34} />
                    <span className="participant-name">
                      {m.full_name}
                      {m.id === user.id && <span className="muted"> (you)</span>}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </fieldset>
        </div>

        {/* Live split preview */}
        <aside className="panel split-preview" aria-live="polite">
          <h2 className="panel-title">Split</h2>
          <dl className="split-figures">
            <div><dt>Total</dt><dd>{totalPaise && !amountProblem ? formatRupees(totalPaise / 100) : '₹0'}</dd></div>
            <div><dt>People</dt><dd>{count}</dd></div>
          </dl>
          <p className="split-each">
            <span className="split-each-amount">
              {shares.length && !amountProblem && count >= 2 ? formatRupees(shares[shares.length - 1] / 100) : '₹0'}
            </span>
            <span className="muted"> each</span>
          </p>
          {isUneven && !amountProblem && (
            <p className="small muted">
              The extra paise go to {participantIds.includes(user.id) ? 'you' : 'the first person'}, so the
              shares add up to exactly {formatRupees(totalPaise / 100)}.
            </p>
          )}
          {count < 2 && <p className="small field-hint is-error">Select at least 2 people.</p>}
          <p className="small muted split-note">
            You paid the bill, so your own share is marked paid. Everyone else gets a pending payment.
          </p>

          {error && <p className="form-error" role="alert">{error}</p>}
          <button className="btn btn-primary btn-block" type="submit" disabled={saving}>
            {saving ? 'Creating expense…' : 'Create and share expense'}
          </button>
        </aside>
      </form>
    </section>
  );
}

// Returns a message describing what is wrong with the amount, or '' if it is fine.
function getAmountProblem(text, paise) {
  if (!text.trim()) return 'Enter the total amount.';
  if (paise === null) return 'Use numbers only, with up to 2 decimals (e.g. 2500.50).';
  if (paise <= 0) return 'Amount must be more than ₹0.';
  if (paise > MAX_PAISE) return 'Amount can be at most ₹10,00,000.';
  return '';
}
