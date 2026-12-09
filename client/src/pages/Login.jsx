// Login page: email/password form plus one-tap demo accounts.
import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../api.js';
import Avatar from '../components/Avatar.jsx';
import AuthStory from '../components/AuthStory.jsx';

export default function Login() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();

  const [email, setEmail] = useState('');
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

  async function signIn(mail, pass) {
    setError('');
    if (!mail.trim() || !pass) {
      setError('Enter both email and password.');
      return;
    }
    setSubmitting(true);
    try {
      await login(mail, pass);
      navigate(location.state?.from || '/', { replace: true });
    } catch (err) {
      setError(err.message);
      setSubmitting(false);
    }
  }

  function handleSubmit(event) {
    event.preventDefault();
    signIn(email, password);
  }

  function loginAsDemo(demoUser) {
    setEmail(demoUser.email);
    setPassword(demo.password);
    signIn(demoUser.email, demo.password);
  }

  return (
    <div className="login">
      <AuthStory />

      <main className="login-form-wrap">
        <div className="login-card">
          <div className="brand login-mobile-brand">
            <span className="brand-mark">₹</span>SharePay
          </div>
          <h1>Log in</h1>
          <p className="muted">Split expenses with your friends and groups.</p>

          <form onSubmit={handleSubmit} noValidate>
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              autoComplete="email"
              autoCapitalize="none"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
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

          <p className="auth-switch">
            New to SharePay? <Link to="/signup">Create an account</Link>
          </p>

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
                      <small>{u.email}</small>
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
