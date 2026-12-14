import React, { useState } from "react";
import * as api from "../services/api.js";
import "./ResetPassword.css";

const Brand = () => (
  <div className="auth-brand">
    <span className="brand-campus">Free</span>
    <span className="brand-ride">Wheels</span>
  </div>
);

// `token` comes from the emailed link: https://<site>/reset-password?token=...
export default function ResetPassword({ navigate, token = "" }) {
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [success, setSuccess] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError("");

    if (password.length < 8) return setError("Password must be at least 8 characters long");
    if (password !== confirm) return setError("Passwords do not match");

    try {
      setLoading(true);
      await api.resetPassword(token, password);
      setSuccess(true);
    } catch (err) {
      setError(err.message || "Something went wrong");
    } finally {
      setLoading(false);
    }
  };

  if (!token) {
    return (
      <div className="auth-shell">
        <div className="auth-card">
          <Brand />
          <h1 className="auth-title">Invalid reset link</h1>
          <p className="auth-subtitle">
            This password reset link is missing or incomplete. Request a new one from the sign-in page.
          </p>
          <button className="auth-submit" onClick={() => navigate("login")}>Back to Sign In →</button>
        </div>
      </div>
    );
  }

  if (success) {
    return (
      <div className="auth-shell">
        <div className="auth-card">
          <Brand />
          <h1 className="auth-title">Password Updated</h1>
          <p className="auth-subtitle">Your password has been updated. Please sign in with the new password.</p>
          <button className="auth-submit" onClick={() => navigate("login")}>Go To Login →</button>
        </div>
      </div>
    );
  }

  return (
    <div className="auth-shell">
      <div className="auth-card">
        <Brand />
        <h1 className="auth-title">Reset Password</h1>
        <p className="auth-subtitle">Choose a new password for your account.</p>

        {error && (
          <div style={{ background: "#2b1010", color: "#ff6b6b", padding: "12px", borderRadius: "10px", marginBottom: "20px", textAlign: "center" }}>
            {error}
          </div>
        )}

        <form onSubmit={submit}>
          <label className="auth-label">NEW PASSWORD</label>
          <input className="auth-input" type="password" placeholder="Enter New Password" autoComplete="new-password"
                 value={password} onChange={(e) => setPassword(e.target.value)} />
          <small className="password-hint">Password must be at least 8 characters long</small>

          <label className="auth-label">CONFIRM PASSWORD</label>
          <input className="auth-input" type="password" placeholder="Confirm Password" autoComplete="new-password"
                 value={confirm} onChange={(e) => setConfirm(e.target.value)} />

          <button type="submit" className="auth-submit" disabled={loading}>
            {loading ? "Updating..." : "Reset Password →"}
          </button>

          <div className="auth-divider"><span>or</span></div>
          <div className="auth-footer">
            Remember your password?
            <button type="button" className="link-btn" onClick={() => navigate("login")}>Sign In →</button>
          </div>
        </form>
      </div>
    </div>
  );
}
