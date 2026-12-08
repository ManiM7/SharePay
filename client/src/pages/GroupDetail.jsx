// One group's details: info, members, and (for the admin) adding members.
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api } from '../api.js';
import Avatar from '../components/Avatar.jsx';
import MemberPicker from '../components/MemberPicker.jsx';
import { formatDate, plural } from '../utils/format.js';

export default function GroupDetail() {
  const { id } = useParams();
  const [group, setGroup] = useState(null);
  const [members, setMembers] = useState([]);
  const [error, setError] = useState('');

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

  const isAdmin = group.my_role === 'admin';

  return (
    <section>
      <Link to="/groups" className="back-link">‹ Groups</Link>

      <header className="group-header">
        <span className={`type-badge type-${group.group_type.toLowerCase()}`}>{group.group_type}</span>
        <h1 className="page-title">{group.name}</h1>
        {group.description && <p className="group-header-desc">{group.description}</p>}
        <p className="muted">
          Created by {group.created_by_name} on {formatDate(group.created_at)}
        </p>
      </header>

      <div className="detail-grid">
        <div className="panel">
          <h2 className="panel-title">Members <span className="muted">({members.length})</span></h2>
          <ul className="member-list">
            {members.map((m) => (
              <li key={m.id} className="member-row">
                <Avatar name={m.full_name} size={42} />
                <div className="member-info">
                  <strong>
                    {m.full_name}
                    {m.role === 'admin' && <span className="tag tag-admin">Admin</span>}
                  </strong>
                  <span className="muted">@{m.username} · {m.upi_id}</span>
                  <span className="member-contact">
                    <a href={`mailto:${m.email}`}>{m.email}</a>
                    {m.phone && <a href={`tel:${m.phone}`}>{m.phone}</a>}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        </div>

        <div className="detail-side">
          {isAdmin && <AddMembers groupId={group.id} members={members} onAdded={loadGroup} />}

          <div className="panel empty-state">
            <p>Group expenses will appear here in Phase 3.</p>
          </div>
        </div>
      </div>
    </section>
  );
}

// Admin-only panel to add more registered users to the group.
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
