// Form to add a shared expense to a group: total amount, optional description, who is in
// the split and how it is split (equal, manual, weighted, percentage).
// The same form edits an existing expense (route /expenses/:id/edit, prop `editing`).
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import Avatar from '../components/Avatar.jsx';
import { formatRupees } from '../utils/format.js';
import { SPLIT_METHODS, calculateShares, creatorFirst, toPaise } from '../utils/split.js';

const MAX_PAISE = 1000000 * 100; // ₹10,00,000

export default function NewExpense({ editing = false }) {
  const { id } = useParams(); // group id when adding, expense id when editing
  const { user } = useAuth();
  const navigate = useNavigate();

  const [groupId, setGroupId] = useState(editing ? null : id);
  const [group, setGroup] = useState(null);
  const [members, setMembers] = useState([]);
  const [loadError, setLoadError] = useState('');

  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [participantIds, setParticipantIds] = useState([]);
  const [splitMethod, setSplitMethod] = useState('equal');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  // Editing only: how many people have already paid. If any have, the amount, the people
  // and the split method are locked so completed payments stay correct.
  const [paidCount, setPaidCount] = useState(0);
  const locked = editing && paidCount > 0;

  // Adding: load the group's members; everyone is ticked by default.
  useEffect(() => {
    if (editing) return;
    api(`/groups/${id}`)
      .then((data) => {
        setGroup(data.group);
        setMembers(data.members);
        setParticipantIds(data.members.map((m) => m.id));
      })
      .catch((err) => setLoadError(err.message));
  }, [editing, id]);

  // Editing: load the expense, fill in the form, then load its group's members.
  useEffect(() => {
    if (!editing) return;
    api(`/expenses/${id}`)
      .then(async (data) => {
        const { expense, participants } = data;
        if (expense.created_by !== user.id) {
          throw new Error('Only the person who created this expense can edit it.');
        }
        setAmount(String(Number(expense.total_amount)));
        setDescription(expense.description || '');
        setSplitMethod(expense.split_method || 'equal');
        setParticipantIds(participants.map((p) => p.id));
        setPaidCount(participants.filter((p) => p.status === 'paid').length);

        const groupData = await api(`/groups/${expense.group_id}`);
        setGroupId(expense.group_id);
        setGroup(groupData.group);
        // Keep anyone in the split who has since left the group, so they stay visible.
        const memberIds = groupData.members.map((m) => m.id);
        const formerMembers = participants
          .filter((p) => !memberIds.includes(p.id))
          .map((p) => ({ id: p.id, full_name: `${p.full_name} (left group)`, email: p.email }));
        setMembers([...groupData.members, ...formerMembers]);
      })
      .catch((err) => setLoadError(err.message));
  }, [editing, id, user.id]);

  const totalPaise = toPaise(amount);
  const count = participantIds.length;
  const amountProblem = getAmountProblem(amount, totalPaise);

  // Each selected person's share, worked out with the same rules the server uses.
  // Creator first, so any leftover paise go to the creator (when they are in the split).
  const ordered = creatorFirst(participantIds, user.id);
  const split = !amountProblem && count >= 2 ? calculateShares(splitMethod, totalPaise, ordered) : null;
  const shares = split?.shares || null;
  const shareList = shares ? ordered.map((pid) => shares[pid]) : [];
  const isUneven = shareList.length > 1 && Math.max(...shareList) !== Math.min(...shareList);

  function toggleParticipant(id) {
    setParticipantIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    if (amountProblem) return setError(amountProblem);
    if (count < 2) return setError('Select at least 2 people to split with.');
    if (split?.error) return setError(split.error);

    setSaving(true);
    if (editing) {
      try {
        const data = await api(`/expenses/${id}`, {
          method: 'PUT',
          body: {
            description,
            total_amount: amount.trim(),
            participant_ids: participantIds,
            split_method: splitMethod,
          },
        });
        navigate(`/expenses/${id}`, { state: { updatedMessage: data.message } });
      } catch (err) {
        setError(err.message);
        setSaving(false);
      }
      return;
    }
    try {
      const data = await api('/expenses', {
        method: 'POST',
        body: {
          group_id: Number(groupId),
          description,
          total_amount: amount.trim(),
          participant_ids: participantIds,
          split_method: splitMethod,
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
        <Link to={editing ? `/expenses/${id}` : '/groups'} className="back-link">
          ‹ {editing ? 'Expense' : 'Groups'}
        </Link>
        <div className="panel empty-state"><p>{loadError}</p></div>
      </section>
    );
  }
  if (!group) return <p className="muted">{editing ? 'Loading expense…' : 'Loading group…'}</p>;

  return (
    <section>
      {editing ? (
        <Link to={`/expenses/${id}`} className="back-link">‹ Expense</Link>
      ) : (
        <Link to={`/groups/${groupId}`} className="back-link">‹ {group.name}</Link>
      )}
      <h1 className="page-title">{editing ? 'Edit expense' : 'Add expense'}</h1>

      {locked && (
        <p className="form-note banner" role="status">
          {paidCount} {paidCount === 1 ? 'person has' : 'people have'} already paid, so the amount and
          the people in the split and the split method can't be changed. You can still edit the description.
        </p>
      )}

      <form className="expense-form" onSubmit={handleSubmit} noValidate>
        <div className="panel form">
          {/* Total amount: the main input, shown large with a ₹ sign */}
          <div className={`amount-box${locked ? ' is-locked' : ''}${amount && amountProblem ? ' is-error' : ''}`}>
            <label htmlFor="amount">Total amount</label>
            <div className="amount-field">
              <span className="amount-currency" aria-hidden="true">₹</span>
              <input id="amount" className="input-amount" inputMode="decimal" placeholder="0"
                autoComplete="off" value={amount} onChange={(e) => setAmount(e.target.value)} disabled={locked}
                aria-invalid={Boolean(amount && amountProblem)} aria-describedby="amount-hint" />
            </div>
            <p id="amount-hint" className={`field-hint${amount && amountProblem ? ' is-error' : ''}`}>
              {amount && amountProblem ? amountProblem : 'Up to 2 decimals, maximum ₹10,00,000.'}
            </p>
          </div>

          <label htmlFor="description">Description <span className="muted">(optional)</span></label>
          <textarea id="description" className="input" rows={2} maxLength={255}
            placeholder="e.g. Dinner at the beach"
            value={description} onChange={(e) => setDescription(e.target.value)} />

          <fieldset className="split-methods" disabled={locked}>
            <legend>How should it be split?</legend>
            <div className="split-method-options" role="radiogroup">
              {SPLIT_METHODS.map((m) => (
                <label key={m.value}
                  className={`split-method${splitMethod === m.value ? ' is-selected' : ''}${m.ready ? '' : ' is-disabled'}`}>
                  <input type="radio" name="split_method" value={m.value} checked={splitMethod === m.value}
                    disabled={!m.ready} onChange={() => setSplitMethod(m.value)} />
                  <span className="split-method-label">{m.label}</span>
                  <span className="split-method-hint">{m.ready ? m.hint : 'Coming soon'}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="participants" disabled={locked}>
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
                    {shares && shares[m.id] !== undefined && (
                      <span className="participant-share">{formatRupees(shares[m.id] / 100)}</span>
                    )}
                  </label>
                </li>
              ))}
            </ul>
            {count < 2 && <p className="small field-hint is-error">Select at least 2 people.</p>}
            {split?.error && <p className="small field-hint is-error">{split.error}</p>}
            {shares && (
              <p className="split-summary-line" aria-live="polite">
                {formatRupees(totalPaise / 100)} split equally between {count} people
                {!isUneven && <> · <strong>{formatRupees(shareList[0] / 100)} each</strong></>}
                {isUneven && (
                  <span className="muted">
                    {' '}· the extra paise go to {participantIds.includes(user.id) ? 'you' : 'the first person'} so
                    the shares add up to exactly {formatRupees(totalPaise / 100)}
                  </span>
                )}
              </p>
            )}
          </fieldset>

          <div className="expense-form-footer">
            <p className="small muted">
              {editing
                ? 'Changing the amount or the people splits the total again for everyone.'
                : 'Everyone selected, including you if you are selected, gets a pending share to pay.'}
            </p>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="btn btn-primary btn-block" type="submit" disabled={saving}>
              {editing
                ? (saving ? 'Saving changes…' : 'Save changes')
                : (saving ? 'Creating expense…' : 'Create and share expense')}
            </button>
          </div>
        </div>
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
