// Form to add a shared expense to a group: total amount, optional description, who is in
// the split and how it is split (equal, manual, weighted, percentage).
// The same form edits an existing expense (route /expenses/:id/edit, prop `editing`).
import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import Avatar from '../components/Avatar.jsx';
import { formatRupees } from '../utils/format.js';
import {
  SPLIT_METHODS, calculateShares, creatorFirst, formatPercent, toPaise,
} from '../utils/split.js';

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
  // Manual split: the ₹ amount typed for each person, { [userId]: '800' }. People with no
  // typed amount share the rest of the total equally (worked out, not stored here).
  const [manualAmounts, setManualAmounts] = useState({});
  // Weighted split: each person's weight, { [userId]: '2' }. Anyone without one has weight 1.
  const [weights, setWeights] = useState({});
  // Percentage split: the % typed for each person, { [userId]: '40' }. People with no
  // typed % share the rest of 100% equally (worked out, not stored here).
  const [percents, setPercents] = useState({});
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
        if (expense.split_method === 'manual') {
          setManualAmounts(Object.fromEntries(participants.map((p) => [p.id, String(Number(p.share_amount))])));
        }
        if (expense.split_method === 'percentage') {
          setPercents(Object.fromEntries(participants.map((p) => [p.id, String(Number(p.split_value))])));
        }
        if (expense.split_method === 'weighted') {
          setWeights(Object.fromEntries(participants.map((p) => [p.id, String(Number(p.split_value ?? 1))])));
        }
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
  // The creator's own share is never paid, so at least one other person must be selected.
  const payerCount = participantIds.filter((pid) => pid !== user.id).length;
  const peopleProblem = count === 0
    ? 'Select at least 1 person.'
    : payerCount === 0
      ? 'Select at least one person other than you: your own share is never paid.'
      : '';

  // Each selected person's share, worked out with the same rules the server uses.
  // Creator first, so any leftover paise go to the creator (when they are in the split).
  const ordered = creatorFirst(participantIds, user.id);
  const isManual = splitMethod === 'manual';
  const isWeighted = splitMethod === 'weighted';
  const isPercentage = splitMethod === 'percentage';
  const hasInputs = isManual || isWeighted || isPercentage;
  const weightOf = (pid) => weights[pid] ?? '1';
  let values = {};
  if (isManual) values = manualAmounts;
  if (isWeighted) values = Object.fromEntries(ordered.map((pid) => [pid, weightOf(pid)]));
  if (isPercentage) values = percents;
  const split = !amountProblem && count >= 1 ? calculateShares(splitMethod, totalPaise, ordered, values) : null;
  // One person selected: they pay the whole amount, so no amounts / % need to be typed.
  const single = Boolean(split?.single);
  const shares = split?.shares || null;
  const shareList = shares ? ordered.map((pid) => shares[pid]) : [];
  const isUneven = shareList.length > 1 && Math.max(...shareList) !== Math.min(...shareList);
  // Manual: what is left after the typed amounts (negative = typed more than the total)
  const leftPaise = isManual && split && !single ? split.leftPaise : 0;
  // Percentage: what is left of 100% after the typed % (hundredths, negative = over 100%)
  const leftPercent = isPercentage && split && !single ? split.leftUnits : 0;
  // The "must add up to the total" problem is shown by the tally line, not as a separate error.
  const splitProblem = split?.error && !split.sumOff ? split.error : '';
  const canSubmit = !split?.error && !peopleProblem;

  function toggleParticipant(id) {
    setParticipantIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));
  }

  function chooseMethod(method) {
    // Switching to manual starts with nobody assigned: everyone shows ₹0 until the creator
    // types an amount, then the rest is shared equally by the others.
    if (method === 'manual' && splitMethod !== 'manual') {
      setManualAmounts({});
    }
    // Same for percentages: everyone starts at 0% until the creator types one.
    if (method === 'percentage' && splitMethod !== 'percentage') {
      setPercents({});
    }
    setSplitMethod(method);
  }

  // Only the selected people's values are sent.
  function splitValuesToSend() {
    if (!hasInputs) return undefined;
    if (single) {
      // The whole amount goes to the one person; send values that say so.
      const only = ordered[0];
      if (isManual) return { [only]: amount.trim() };
      if (isPercentage) return { [only]: '100' };
    }
    // Manual: send every person's final amount, typed or shared automatically.
    if (isManual && shares) {
      return Object.fromEntries(ordered.map((pid) => [pid, (shares[pid] / 100).toFixed(2)]));
    }
    // Percentage: send every person's final %, typed or shared automatically.
    if (isPercentage && shares) {
      return Object.fromEntries(ordered.map((pid) => [pid, formatPercent(split.percents[pid])]));
    }
    return Object.fromEntries(ordered.map((pid) => [pid, String(values[pid] ?? '').trim()]));
  }

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    if (amountProblem) return setError(amountProblem);
    if (peopleProblem) return setError(peopleProblem);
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
            split_values: splitValuesToSend(),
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
          split_values: splitValuesToSend(),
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
                  className={`split-method${splitMethod === m.value ? ' is-selected' : ''}`}>
                  <input type="radio" name="split_method" value={m.value} checked={splitMethod === m.value}
                    onChange={() => chooseMethod(m.value)} />
                  <span className="split-method-label">{m.label}</span>
                  <span className="split-method-hint">{m.hint}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="participants" disabled={locked}>
            <legend>
              Split between <span className="muted">({count} of {members.length} selected)</span>
            </legend>
            <p className="field-hint participants-hint">
              Only the people you tick will see this expense and get a payment request. Everyone else
              stays in the group but won't see it.
            </p>
            <div className="participant-actions">
              <button type="button" className="link-btn" onClick={() => setParticipantIds(members.map((m) => m.id))}>
                Select all
              </button>
              <button type="button" className="link-btn" onClick={() => setParticipantIds([])}>
                Clear
              </button>
            </div>
            <ul className={`participant-list${hasInputs ? ' has-inputs' : ''}`}>
              {members.map((m) => {
                const selected = participantIds.includes(m.id);
                return (
                  <li key={m.id} className={`participant-option${selected ? ' is-selected' : ''}`}>
                    <label className="participant-toggle">
                      <input type="checkbox" checked={selected} onChange={() => toggleParticipant(m.id)} />
                      <Avatar name={m.full_name} size={34} />
                      <span className="participant-name">
                        {m.full_name}
                        {m.id === user.id && <span className="muted"> (you)</span>}
                      </span>
                    </label>
                    {selected && isManual && !single && (() => {
                      // An empty box is "automatic": it shows the shared amount as its placeholder.
                      const auto = Boolean(split?.isAuto?.[m.id]);
                      const autoText = auto ? String((split.amounts[m.id] ?? 0) / 100) : '0';
                      return (
                        <span className={`share-input${auto ? ' is-auto' : ''}`}
                          title={auto ? 'Shared automatically. Type an amount to fix it.' : 'Clear to share automatically'}>
                          <span aria-hidden="true">₹</span>
                          <input inputMode="decimal" placeholder={autoText} autoComplete="off"
                            aria-label={auto
                              ? `Amount for ${m.full_name}, automatic ₹${autoText}`
                              : `Amount for ${m.full_name}`}
                            value={manualAmounts[m.id] ?? ''}
                            onChange={(e) => setManualAmounts((v) => ({ ...v, [m.id]: e.target.value }))} />
                        </span>
                      );
                    })()}
                    {selected && isWeighted && (
                      <span className="share-input weight-input">
                        <span aria-hidden="true">×</span>
                        <input inputMode="decimal" placeholder="1" autoComplete="off"
                          aria-label={`Weight for ${m.full_name}`}
                          value={weightOf(m.id)}
                          onChange={(e) => setWeights((w) => ({ ...w, [m.id]: e.target.value }))} />
                      </span>
                    )}
                    {selected && isPercentage && !single && (() => {
                      // An empty box is "automatic": it shows the shared % as its placeholder.
                      const auto = Boolean(split?.isAuto?.[m.id]);
                      const autoText = auto ? formatPercent(split.percents[m.id] ?? 0) : '0';
                      return (
                        <span className={`share-input weight-input percent-input${auto ? ' is-auto' : ''}`}
                          title={auto ? 'Shared automatically. Type a % to fix it.' : 'Clear to share automatically'}>
                          <input inputMode="decimal" placeholder={autoText} autoComplete="off"
                            aria-label={auto
                              ? `Percentage for ${m.full_name}, automatic ${autoText}%`
                              : `Percentage for ${m.full_name}`}
                            value={percents[m.id] ?? ''}
                            onChange={(e) => setPercents((v) => ({ ...v, [m.id]: e.target.value }))} />
                          <span aria-hidden="true">%</span>
                        </span>
                      );
                    })()}
                    {selected && (!isManual || single) && (
                      <span className="participant-share">
                        {/* Percentage with one person: show their 100% instead of the ₹ amount */}
                        {single && isPercentage
                          ? '100%'
                          : shares && shares[m.id] !== undefined ? formatRupees(shares[m.id] / 100) : '–'}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
            {peopleProblem && <p className="small field-hint is-error">{peopleProblem}</p>}
            {splitProblem && <p className="small field-hint is-error">{splitProblem}</p>}
            {single && (
              <p className="split-summary-line" aria-live="polite">
                Only one person selected:{' '}
                {isPercentage
                  ? <><strong>100%</strong> ({formatRupees(totalPaise / 100)})</>
                  : <strong>{formatRupees(totalPaise / 100)}</strong>}
                {' '}is assigned to them.
              </p>
            )}
            {isManual && split && !single && (
              <>
                <p className={`split-tally ${leftPaise < 0 || (split.error && !split.sumOff)
                  ? 'is-over' : !split.anyTyped || (split.autoCount === 0 && leftPaise > 0) ? 'is-left' : 'is-done'}`}
                  aria-live="polite">
                  <span>Entered {formatRupees(split.typedPaise / 100)} of {formatRupees(totalPaise / 100)}</span>
                  <strong>
                    {!split.anyTyped && 'Enter an amount for someone'}
                    {split.anyTyped && leftPaise < 0 && `${formatRupees(-leftPaise / 100)} over the total`}
                    {split.anyTyped && leftPaise >= 0 && split.autoCount > 0 &&
                      `${formatRupees(leftPaise / 100)} shared equally by ${split.autoCount} ${split.autoCount === 1 ? 'person' : 'people'}`}
                    {split.anyTyped && leftPaise > 0 && split.autoCount === 0 && `${formatRupees(leftPaise / 100)} left to assign`}
                    {split.anyTyped && leftPaise === 0 && split.autoCount === 0 && 'Fully assigned'}
                  </strong>
                </p>
                <p className="small field-hint">
                  Type a fixed amount for anyone. Empty boxes (dashed) share the rest equally; clear a box to make it automatic again.
                </p>
              </>
            )}
            {isPercentage && split && !single && (
              <>
                <p className={`split-tally ${leftPercent < 0 || (split.error && !split.sumOff)
                  ? 'is-over' : !split.anyTyped || (split.autoCount === 0 && leftPercent > 0) ? 'is-left' : 'is-done'}`}
                  aria-live="polite">
                  <span>Entered {formatPercent(split.typedUnits)}% of 100%</span>
                  <strong>
                    {!split.anyTyped && 'Enter a percentage for someone'}
                    {split.anyTyped && leftPercent < 0 && `${formatPercent(-leftPercent)}% over 100%`}
                    {split.anyTyped && leftPercent >= 0 && split.autoCount > 0 &&
                      `${formatPercent(leftPercent)}% shared equally by ${split.autoCount} ${split.autoCount === 1 ? 'person' : 'people'}`}
                    {split.anyTyped && leftPercent > 0 && split.autoCount === 0 && `${formatPercent(leftPercent)}% left to assign`}
                    {split.anyTyped && leftPercent === 0 && split.autoCount === 0 && 'Adds up to 100%'}
                  </strong>
                </p>
                <p className="small field-hint">
                  Type a fixed % for anyone. Empty boxes (dashed) share the rest of 100% equally; clear a box to make it automatic again.
                </p>
              </>
            )}
            {isWeighted && shares && !single && (
              <p className="split-summary-line" aria-live="polite">
                Total weight {split.totalWeight} · one weight {split.perWeightExact ? '=' : '≈'}{' '}
                <strong>{formatRupees(split.perWeight / 100)}</strong>
                {!split.perWeightExact && (
                  <span className="muted"> · leftover paise go to the largest remainders, so the shares add up
                    to exactly {formatRupees(totalPaise / 100)}</span>
                )}
              </p>
            )}
            {splitMethod === 'equal' && shares && !single && (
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
                ? 'Changing the amount, the people or the split recalculates everyone\'s share.'
                : 'Everyone selected except you gets a pending share to pay. If you include yourself, your share counts in the split but you never pay it. You can always see and manage expenses you create.'}
            </p>
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="btn btn-primary btn-block" type="submit" disabled={saving || !canSubmit}>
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
