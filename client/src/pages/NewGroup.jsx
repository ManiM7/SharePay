// Form to create a group: a name and the registered users taking part.
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import MemberPicker from '../components/MemberPicker.jsx';

export default function NewGroup() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [memberIds, setMemberIds] = useState([]);
  const [people, setPeople] = useState([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Everyone except me can be picked (I am added to the group automatically).
  useEffect(() => {
    api('/users')
      .then((data) => setPeople(data.users.filter((u) => u.id !== user.id)))
      .catch((err) => setError(err.message));
  }, [user.id]);

  async function handleSubmit(event) {
    event.preventDefault();
    setError('');

    if (name.trim().length < 2) return setError('Group name must be at least 2 characters.');
    if (memberIds.length === 0) return setError('Add at least one member.');

    setSaving(true);
    try {
      const data = await api('/groups', {
        method: 'POST',
        body: { name, member_ids: memberIds },
      });
      navigate(`/groups/${data.id}`);
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  }

  return (
    <section className="narrow">
      <Link to="/groups" className="back-link">‹ Groups</Link>
      <h1 className="page-title">New group</h1>

      <form className="panel form" onSubmit={handleSubmit} noValidate>
        <label htmlFor="name">Group name</label>
        <input
          id="name"
          className="input"
          maxLength={60}
          placeholder="e.g. Ooty weekend trip"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />

        <p className="field-label">
          Members <span className="muted">({memberIds.length} selected, plus you)</span>
        </p>
        <MemberPicker users={people} selectedIds={memberIds} onChange={setMemberIds} />

        {error && <p className="form-error" role="alert">{error}</p>}

        <button className="btn btn-primary btn-block" type="submit" disabled={saving}>
          {saving ? 'Creating group…' : 'Create group'}
        </button>
      </form>
    </section>
  );
}
