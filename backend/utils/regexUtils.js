/**
 * Escapes a string for safe use inside a RegExp / MongoDB $regex query.
 *
 * Without this, user-supplied input passed directly into `new RegExp(...)`
 * is a ReDoS (Regular Expression Denial of Service) vulnerability — a
 * crafted input like `(a+)+$` can cause catastrophic backtracking and hang
 * the Node.js event loop for the entire server, not just the one request.
 *
 * It is also a correctness bug even without malicious intent: an email
 * containing regex-special characters (rare, but `+` is valid in the local
 * part of an email address, e.g. `user+tag@example.com`) would silently
 * fail to match itself when used unescaped in a regex.
 *
 * Usage:
 *   const { escapeRegex } = require('../utils/regexUtils');
 *   User.findOne({ email: { $regex: new RegExp(`^${escapeRegex(email)}$`, 'i') } });
 *
 * For simple case-insensitive exact-match lookups like this, consider
 * `User.findOne({ email: email.toLowerCase() })` instead, now that the
 * User schema normalizes email with `lowercase: true` on save — $regex is
 * only needed here for legacy rows saved before that normalization existed.
 */
function escapeRegex(input) {
  if (typeof input !== 'string') return '';
  return input.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

module.exports = { escapeRegex };
