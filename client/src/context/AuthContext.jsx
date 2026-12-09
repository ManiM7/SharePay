// Keeps track of who is logged in and shares it with every component.
import { createContext, useContext, useEffect, useState } from 'react';
import { api, getSavedUser, saveUser, clearUser } from '../api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(getSavedUser());
  const [checking, setChecking] = useState(Boolean(getSavedUser()));

  // On page load, confirm the saved user still exists in the database.
  useEffect(() => {
    if (!getSavedUser()) return;
    api('/auth/me')
      .then((data) => {
        saveUser(data.user);
        setUser(data.user);
      })
      .catch((err) => {
        // Only log out if the server says the user is invalid,
        // not when the server is simply offline.
        if (err.status === 401) {
          clearUser();
          setUser(null);
        }
      })
      .finally(() => setChecking(false));
  }, []);

  async function login(email, password) {
    const data = await api('/auth/login', { method: 'POST', body: { email, password } });
    saveUser(data.user);
    setUser(data.user);
    return data.user;
  }

  // Creates the account and logs the new user straight in.
  async function signup(fullName, email, password) {
    const data = await api('/auth/signup', {
      method: 'POST',
      body: { full_name: fullName, email, password },
    });
    saveUser(data.user);
    setUser(data.user);
    return data.user;
  }

  function logout() {
    clearUser();
    setUser(null);
  }

  return (
    <AuthContext.Provider value={{ user, checking, login, signup, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
