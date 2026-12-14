const express = require('express');
const router = express.Router();
require('../middleware/idParams')(router);
const auth = require('../middleware/auth');
const rateLimit = require('express-rate-limit');
const controller = require('./auth.controller');
const v = require('./auth.validators');

// Each sensitive endpoint gets its OWN limiter (10 requests / 15 min / IP), so a burst of
// failed logins does not lock someone out of "forgot password" or registration.
const limiter = (opts = {}) => rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: Number(process.env.AUTH_RATE_LIMIT_MAX) || (process.env.NODE_ENV === 'test' ? 1000 : 10),
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { message: 'Too many attempts. Please try again in a few minutes.' },
  ...opts,
});

const registerLimit = limiter();
const loginLimit = limiter({ skipSuccessfulRequests: true });   // only failed logins count
const forgotLimit = limiter();
const resetLimit = limiter();

router.post('/register', registerLimit, v.register, controller.register);
router.post('/login', loginLimit, v.login, controller.login);
router.get('/me', auth, controller.getMe);

// Token-based password reset
router.post('/forgot-password', forgotLimit, v.forgot, controller.forgotPassword);
router.post('/reset-password', resetLimit, v.reset, controller.resetPassword);
router.post('/reset-password/:token', resetLimit, v.reset, controller.resetPassword);

module.exports = router;
