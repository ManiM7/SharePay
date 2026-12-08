// Form to create a group and choose its members.
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import MemberPicker from '../components/MemberPicker.jsx';

const GROUP_TYPES = ['Trip', 'Restaurant', 'Hotel', 'Home', 'Other'];

export default function NewGroup() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [name, setName] = useState('');
  const [groupType, setGroupType] = useState('Trip');
  const [description, setDescription] = useState('');
  const [memberIds, setMemberIds] = useState([]);
  const [people, setPeople] = useState([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // Everyone except me can be picked (I am added automatically as admin).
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
        body: { name, group_type: groupType, description, member_ids: memberIds },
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

        <fieldset className="type-options">
          <legend>Type</legend>
          {GROUP_TYPES.map((type) => (
            <label key={type} className={`type-option${groupType === type ? ' is-selected' : ''}`}>
              <input
                type="radio"
                name="group_type"
                value={type}
                checked={groupType === type}
                onChange={() => setGroupType(type)}
              />
              {type}
            </label>
          ))}
        </fieldset>

        <label htmlFor="description">
          Description <span className="muted">(optional)</span>
        </label>
        <textarea
          id="description"
          className="input"
          rows={2}
          maxLength={255}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
        />

        <p className="field-label">
          Members <span className="muted">· {memberIds.length} selected, plus you</span>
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
