// Lists every group the logged-in user belongs to.
import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { api } from '../api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { formatDate, plural } from '../utils/format.js';

export default function Groups() {
  const { user } = useAuth();
  const location = useLocation();
  const [groups, setGroups] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    api('/groups')
      .then((data) => setGroups(data.groups))
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false));
  }, []);

  return (
    <section>
      <div className="page-head">
        <h1 className="page-title">Groups</h1>
        <Link to="/groups/new" className="btn btn-primary">New group</Link>
      </div>

      {location.state?.deletedMessage && (
        <p className="form-success banner" role="status">{location.state.deletedMessage}</p>
      )}

      {loading && <p className="muted">Loading groups…</p>}
      {error && <p className="form-error">{error}</p>}

      {!loading && !error && groups.length === 0 && (
        <div className="panel empty-state">
          <p>You're not in any groups yet. Create one to start splitting expenses.</p>
        </div>
      )}

      <ul className="group-list">
        {groups.map((g) => (
          <li key={g.id}>
            <Link to={`/groups/${g.id}`} className="group-card">
              <h2>{g.name}</h2>
              <p className="muted group-desc">
                Created by {g.created_by === user.id ? 'you' : g.created_by_name} on {formatDate(g.created_at)}
              </p>
              <p className="group-meta">
                <span>{plural(g.member_count, 'member')}</span>
              </p>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
