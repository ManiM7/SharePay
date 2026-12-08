// Login page: username/password form plus one-tap demo accounts.
import { useEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../api.js';
import Avatar from '../components/Avatar.jsx';

// Example bill shown on the left panel to explain what the app does.
const EXAMPLE_SPLIT = ['Arjun', 'Priya', 'Rahul', 'Sneha', 'Vikram'];

export default function Login() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [demo, setDemo] = useState({ users: [], password: '' });

  useEffect(() => {
    api('/auth/demo-users')
      .then(setDemo)
      .catch(() => setDemo({ users: [], password: '' }));
  }, []);

  // Already logged in? Go straight to the app.
  if (user) return <Navigate to="/" replace />;

  async function signIn(name, pass) {
    setError('');
    if (!name.trim() || !pass) {
      setError('Enter both username and password.');
      return;
    }
    setSubmitting(true);
    try {
      await login(name, pass);
      navigate(location.state?.from || '/', { replace: true });
    } catch (err) {
      setError(err.message);
      setSubmitting(false);
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    signIn(username, password);
  }

  function loginAsDemo(demoUser) {
    setUsername(demoUser.username);
    setPassword(demo.password);
    signIn(demoUser.username, demo.password);
  }

  return (
    <div className="login">
      <aside className="login-story" aria-hidden="true">
        <div className="brand brand-light">
          <span className="brand-mark">₹</span>SharePay
        </div>

        <div className="slip">
          <p className="slip-place">Beach-side dinner, Kovalam</p>
          <p className="slip-total">₹2,500</p>
          <p className="slip-math">split between 5 friends</p>
          <ul className="slip-rows">
            {EXAMPLE_SPLIT.map((name, i) => (
              <li key={name}>
                <Avatar name={name} size={28} />
                <span>{name}</span>
                <span className={i < 3 ? 'tag tag-paid' : 'tag tag-pending'}>
                  {i < 3 ? 'Paid' : 'Pending'}
                </span>
                <strong>₹500</strong>
              </li>
            ))}
          </ul>
        </div>

        <p className="login-story-text">
          One bill, everyone's fair share, and a clear list of who has paid.
        </p>
      </aside>

      <main className="login-form-wrap">
        <div className="login-card">
          <div className="brand login-mobile-brand">
            <span className="brand-mark">₹</span>SharePay
          </div>
          <h1>Log in</h1>
          <p className="muted">Split expenses with your friends and groups.</p>

          <form onSubmit={handleSubmit} noValidate>
            <label htmlFor="username">Username</label>
            <input
              id="username"
              autoComplete="username"
              autoCapitalize="none"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
            />

            <label htmlFor="password">Password</label>
            <input
              id="password"
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />

            {error && (
              <p className="form-error" role="alert">
                {error}
              </p>
            )}

            <button className="btn btn-primary btn-block" type="submit" disabled={submitting}>
              {submitting ? 'Logging in…' : 'Log in'}
            </button>
          </form>

          {demo.users.length > 0 && (
            <div className="demo">
              <p className="demo-title">
                Try a demo account <span className="muted">(password: {demo.password})</span>
              </p>
              <div className="demo-grid">
                {demo.users.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    className="demo-user"
                    onClick={() => loginAsDemo(u)}
                    disabled={submitting}
                  >
                    <Avatar name={u.full_name} size={32} />
                    <span className="demo-user-text">
                      <strong>{u.full_name}</strong>
                      <small>@{u.username}</small>
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
