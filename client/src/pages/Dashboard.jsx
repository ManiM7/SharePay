// Phase 1: shows the logged-in user's profile.
// Phase 2 will add expense totals, payment progress and recent activity.
import { useAuth } from '../context/AuthContext.jsx';
import Avatar from '../components/Avatar.jsx';

export default function Dashboard() {
  const { user } = useAuth();
  const firstName = user.full_name.split(' ')[0];
  const memberSince = new Date(user.created_at).toLocaleDateString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

  return (
    <section>
      <h1 className="page-title">Hi, {firstName}</h1>

      <div className="panel profile">
        <Avatar name={user.full_name} size={64} />
        <div className="profile-main">
          <h2>{user.full_name}</h2>
          <p className="muted">@{user.username}</p>
        </div>
        <dl className="profile-details">
          <div><dt>Email</dt><dd>{user.email}</dd></div>
          <div><dt>Phone</dt><dd>{user.phone || '—'}</dd></div>
          <div><dt>UPI ID</dt><dd>{user.upi_id || '—'}</dd></div>
          <div><dt>Member since</dt><dd>{memberSince}</dd></div>
        </dl>
      </div>

      <div className="panel empty-state">
        <p>Your expense summary and payment progress will appear here in Phase 5.</p>
      </div>
    </section>
  );
}
