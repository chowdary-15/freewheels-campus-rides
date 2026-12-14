// Single source of truth for the JWT secret so signing and verifying always agree.
const jwt = require('jsonwebtoken');

let warned = false;

function getJwtSecret() {
  if (process.env.JWT_SECRET) return process.env.JWT_SECRET;
  if (process.env.NODE_ENV === 'production') {
    throw new Error('JWT_SECRET is not set. Refusing to run in production without it.');
  }
  if (!warned) {
    console.warn('⚠️  JWT_SECRET is not set - using an insecure development secret. Set it in backend/.env');
    warned = true;
  }
  return 'dev-only-insecure-secret-change-me';
}

const signToken = (payload, expiresIn = '7d') => jwt.sign(payload, getJwtSecret(), { expiresIn });
const verifyToken = (token) => jwt.verify(token, getJwtSecret());

module.exports = { getJwtSecret, signToken, verifyToken };
