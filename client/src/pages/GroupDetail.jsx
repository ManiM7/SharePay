// One group's details: info, members, expenses, and adding/removing members.
// Any member can add people; members other than the creator can leave. Only the group's
// creator can remove other members and delete the group (once every share in it is paid).
import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import Avatar from '../components/Avatar.jsx';
import MemberPicker from '../components/MemberPicker.jsx';
import GroupExpenses from '../components/GroupExpenses.jsx';
import { formatDate, plural } from '../utils/format.js';

export default function GroupDetail() {
  const { id } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [group, setGroup] = useState(null);
  const [members, setMembers] = useState([]);
  const [error, setError] = useState('');
  // Removing a member: whose removal is being confirmed, plus the result message
  const [removingId, setRemovingId] = useState(null);
  const [removeBusy, setRemoveBusy] = useState(false);
  const [removeMessage, setRemoveMessage] = useState({ type: '', text: '' });
  // Deleting the group (creator only)
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState('');

  const loadGroup = useCallback(() => {
    return api(`/groups/${id}`)
      .then((data) => {
        setGroup(data.group);
        setMembers(data.members);
      })
      .catch((err) => setError(err.message));
  }, [id]);

  useEffect(() => {
    loadGroup();
  }, [loadGroup]);

  if (error) {
    return (
      <section>
        <Link to="/groups" className="back-link">‹ Groups</Link>
        <div className="panel empty-state"><p>{error}</p></div>
      </section>
    );
  }
  if (!group) return <p className="muted">Loading group…</p>;

  const isGroupCreator = group.created_by === user.id;

  async function handleDeleteGroup() {
    setDeleting(true);
    setDeleteError('');
    try {
      const data = await api(`/groups/${group.id}`, { method: 'DELETE' });
      navigate('/groups', { replace: true, state: { deletedMessage: data.message } });
    } catch (err) {
      setDeleteError(err.message);
      setDeleting(false);
    }
  }

  async function handleRemove(member) {
    setRemoveBusy(true);
    setRemoveMessage({ type: '', text: '' });
    try {
      const data = await api(`/groups/${group.id}/members/${member.id}`, { method: 'DELETE' });
      if (data.left) {
        navigate('/groups', { replace: true });
        return;
      }
      setRemovingId(null);
      setRemoveMessage({ type: 'success', text: data.message });
      await loadGroup();
    } catch (err) {
      setRemoveMessage({ type: 'error', text: err.message });
    } finally {
      setRemoveBusy(false);
    }
  }

  return (
    <section>
      <Link to="/groups" className="back-link">‹ Groups</Link>

      {location.state?.deletedMessage && (
        <p className="form-success banner" role="status">{location.state.deletedMessage}</p>
      )}

      <header className="group-header">
        <div className="expense-title-row">
          <h1 className="page-title">{group.name}</h1>
          {isGroupCreator && (
            <button type="button" className="btn btn-ghost btn-small btn-danger-text"
              onClick={() => { setConfirmingDelete(true); setDeleteError(''); }}>
              Delete group
            </button>
          )}
        </div>
        <p className="muted">
          Created by {isGroupCreator ? 'you' : group.created_by_name} on {formatDate(group.created_at)}
        </p>
      </header>

      {/* Delete confirmation (group creator only). The server refuses while any share is unpaid. */}
      {confirmingDelete && (
        <div className="panel confirm-box" role="alertdialog" aria-labelledby="confirm-group-delete">
          <p id="confirm-group-delete">
            <strong>Delete "{group.name}"?</strong>{' '}
            The group disappears for every member and no new expenses can be added. Past expenses,
            payments and receipts stay in everyone's history. A group can only be deleted once every
            share in it has been paid.
          </p>
          {deleteError && <p className="form-error" role="alert">{deleteError}</p>}
          <div className="confirm-actions">
            <button type="button" className="btn btn-danger btn-small" onClick={handleDeleteGroup} disabled={deleting}>
              {deleting ? 'Deleting…' : 'Delete group'}
            </button>
            <button type="button" className="btn btn-ghost btn-small" onClick={() => setConfirmingDelete(false)}
              disabled={deleting}>
              Cancel
            </button>
          </div>
        </div>
      )}

      <GroupExpenses groupId={group.id} />

      {/* Any member can add people; others can leave; only the group's creator can remove members */}
      <div className="detail-grid">
        <div className="panel">
          <h2 className="panel-title">Members <span className="muted">({members.length})</span></h2>
          <ul className="member-list">
            {members.map((m) => {
              const isMe = m.id === user.id;
              const confirming = removingId === m.id;
              // Members can leave (except the creator, who deletes the group instead);
              // removing someone else needs the group's creator.
              const canRemove = isMe ? !isGroupCreator : isGroupCreator;
              return (
                <li key={m.id} className="member-row">
                  <Avatar name={m.full_name} size={42} />
                  <div className="member-info">
                    <strong>
                      {m.full_name}
                      {isMe && <span className="muted"> (you)</span>}
                    </strong>
                    <span className="member-contact">
                      <a href={`mailto:${m.email}`}>{m.email}</a>
                    </span>
                  </div>
                  {members.length > 1 && canRemove && (
                    <div className="member-actions">
                      {confirming ? (
                        <>
                          <button type="button" className="btn btn-danger btn-small" disabled={removeBusy}
                            onClick={() => handleRemove(m)}>
                            {removeBusy ? 'Removing…' : isMe ? 'Leave group' : 'Remove'}
                          </button>
                          <button type="button" className="btn btn-ghost btn-small" disabled={removeBusy}
                            onClick={() => setRemovingId(null)}>
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button type="button" className="btn btn-ghost btn-small btn-danger-text"
                          aria-label={isMe ? 'Leave this group' : `Remove ${m.full_name}`}
                          onClick={() => { setRemovingId(m.id); setRemoveMessage({ type: '', text: '' }); }}>
                          {isMe ? 'Leave' : 'Remove'}
                        </button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {removingId && (
            <p className="small muted member-confirm-hint">
              {removingId === user.id
                ? 'Leave this group? You will no longer see its expenses.'
                : `Remove ${members.find((m) => m.id === removingId)?.full_name} from this group?`}
            </p>
          )}
          {removeMessage.text && (
            <p className={removeMessage.type === 'error' ? 'form-error' : 'form-success'} role="status">
              {removeMessage.text}
            </p>
          )}
        </div>

        <AddMembers groupId={group.id} members={members} onAdded={loadGroup} />
      </div>
    </section>
  );
}

// Panel to add more registered users to the group (available to every member).
function AddMembers({ groupId, members, onAdded }) {
  const [people, setPeople] = useState([]);
  const [selected, setSelected] = useState([]);
  const [message, setMessage] = useState({ type: '', text: '' });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api('/users').then((data) => setPeople(data.users));
  }, []);

  const memberIds = members.map((m) => m.id);
  const notInGroup = people.filter((p) => !memberIds.includes(p.id));

  async function handleAdd() {
    setSaving(true);
    setMessage({ type: '', text: '' });
    try {
      const data = await api(`/groups/${groupId}/members`, {
        method: 'POST',
        body: { user_ids: selected },
      });
      setSelected([]);
      setMessage({ type: 'success', text: data.message });
      await onAdded();
    } catch (err) {
      setMessage({ type: 'error', text: err.message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="panel">
      <h2 className="panel-title">Add members</h2>
      {notInGroup.length === 0 ? (
        <p className="muted">Every registered user is already in this group.</p>
      ) : (
        <>
          <MemberPicker users={notInGroup} selectedIds={selected} onChange={setSelected} />
          <button
            type="button"
            className="btn btn-primary btn-block"
            disabled={saving || selected.length === 0}
            onClick={handleAdd}
          >
            {saving ? 'Adding…' : selected.length ? `Add ${plural(selected.length, 'member')}` : 'Select people to add'}
          </button>
        </>
      )}
      {message.text && (
        <p className={message.type === 'error' ? 'form-error' : 'form-success'} role="status">
          {message.text}
        </p>
      )}
    </div>
  );
}
