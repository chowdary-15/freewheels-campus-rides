import React, { useState, useEffect } from 'react';
import { resetPassword } from '../services/api.js';
import './AuthPages.css';

export default function ResetPasswordPage({ navigate }) {
  const [token,    setToken]    = useState('');
  const [email,    setEmail]    = useState('');
  const [password, setPassword] = useState('');
  const [confirm,  setConfirm]  = useState('');
  const [showPass, setShowPass] = useState(false);
  const [loading,  setLoading]  = useState(false);
  const [error,    setError]    = useState('');
  const [done,     setDone]     = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const t = params.get('token');
    const e = params.get('email');
    if (t) setToken(t);
    if (e) setEmail(decodeURIComponent(e));
    if (!t || !e) setError('Invalid or missing reset link. Please request a new one from the login page.');
  }, []);

  const handleSubmit = async e => {
    e.preventDefault();
    setError('');

    if (!password || !confirm) { setError('Please fill in both fields.'); return; }
    if (password.length < 6)   { setError('Password must be at least 6 characters.'); return; }
    if (password !== confirm)  { setError('Passwords do not match.'); return; }

    setLoading(true);
    try {
      await resetPassword(token, email, password);
      setDone(true);
    } catch (err) {
      setError(err.message || 'Reset failed. The link may have expired.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-shell">
      <div className="auth-form-panel">
        <div className="auth-form fade-up">
          <div className="af-header">
            <div style={{fontFamily:'var(--font-display)',fontSize:22,fontWeight:800,color:'var(--text)',marginBottom:12}}>
              Campus<span style={{color:'var(--accent)'}}>Ride</span>
            </div>
            <h2 className="heading" style={{fontSize:26}}>Set New Password</h2>
            <p className="text-muted mt-8 text-sm">
              {email ? <>Resetting password for <strong>{email}</strong></> : 'Enter your new password below'}
            </p>
          </div>

          {done ? (
            <div style={{textAlign:'center', padding:'24px 0'}}>
              <div style={{fontSize:48, marginBottom:12}}>✅</div>
              <div style={{color:'#88d8a8', fontWeight:700, fontSize:17, marginBottom:8}}>
                Password Reset Successfully!
              </div>
              <p style={{color:'#888', fontSize:13, marginBottom:24}}>
                You can now sign in with your new password.
              </p>
              <button className="btn btn-primary btn-lg btn-full" onClick={() => navigate('login')}>
                Go to Sign In →
              </button>
            </div>
          ) : (
            <form onSubmit={handleSubmit} noValidate>
              {error && <div className="alert alert-error">{error}</div>}

              <div className="field">
                <label>New Password</label>
                <div className="input-wrap">
                  <span className="input-icon">🔒</span>
                  <input
                    className="input input-with-toggle"
                    type={showPass ? 'text' : 'password'}
                    placeholder="At least 6 characters"
                    value={password}
                    onChange={e => setPassword(e.target.value)}
                    autoFocus
                  />
                  <button type="button" className="show-pass-btn"
                    onClick={() => setShowPass(s => !s)} tabIndex={-1}>
                    {showPass ? '🙈' : '👁️'}
                  </button>
                </div>
              </div>

              <div className="field">
                <label>Confirm New Password</label>
                <div className="input-wrap">
                  <span className="input-icon">🔒</span>
                  <input
                    className="input"
                    type={showPass ? 'text' : 'password'}
                    placeholder="Re-enter your new password"
                    value={confirm}
                    onChange={e => setConfirm(e.target.value)}
                  />
                </div>
              </div>

              <button
                type="submit"
                className={`btn btn-primary btn-lg btn-full mt-8 ${loading ? 'btn-loading' : ''}`}
                disabled={loading || !token}>
                {!loading && 'Reset Password →'}
              </button>

              <p className="text-center text-muted text-sm mt-16">
                <button type="button" className="link-btn" onClick={() => navigate('login')}>
                  ← Back to Sign In
                </button>
              </p>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
