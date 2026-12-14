const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const User = require('../users/users.model');
const { validateCollegeEmail } = require('../config/collegeDomains');
const { signToken } = require('../config/jwt');
const { sendEmail, isConfigured } = require('../config/mailer');
const { isValidEmail, escapeHtml } = require('../config/utils');
const mongoose = require('mongoose');
const { validateImage, storeDocument } = require('../config/kycStorage');

const ROLES = ['provider', 'seeker', 'both', 'admin'];
const MIN_PASSWORD = 8;
const normalizeEmail = (e) => String(e || '').trim().toLowerCase();

const safeEqual = (a, b) => {
  const ba = Buffer.from(String(a ?? ''));
  const bb = Buffer.from(String(b ?? ''));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
};

const publicUser = (user) => ({
  id: user._id,
  _id: user._id,
  name: user.name,
  email: user.email,
  role: user.role,
  college: user.college,
  phone: user.phone,
  kycStatus: user.kycStatus,
});

// ── Register ──────────────────────────────────────────────────────
const register = async (req, res) => {
  try {
    const {
      name, email, password, phone, role, college,
      aadhar, drivingLicense, collegeIdCard,
      vehiclePhoto, vehicleNumber,
      emergencyContact, adminKey,
    } = req.body || {};

    if (!name || !String(name).trim()) return res.status(400).json({ message: 'Name is required' });
    if (!isValidEmail(email)) return res.status(400).json({ message: 'A valid email address is required' });
    if (!password || String(password).length < MIN_PASSWORD) {
      return res.status(400).json({ message: `Password must be at least ${MIN_PASSWORD} characters long` });
    }
    if (!phone || !String(phone).trim()) return res.status(400).json({ message: 'Phone number is required' });
    if (!ROLES.includes(role)) return res.status(400).json({ message: 'Invalid role' });
    if (role !== 'admin' && (!college || !String(college).trim())) {
      return res.status(400).json({ message: 'College is required' });
    }

    // Admin registration requires the secret key from the environment.
    if (role === 'admin') {
      if (!process.env.ADMIN_KEY) {
        return res.status(403).json({ message: 'Admin registration is disabled on this server.' });
      }
      if (!safeEqual(adminKey, process.env.ADMIN_KEY)) {
        return res.status(403).json({ message: 'Invalid admin key. You are not authorized to register as admin.' });
      }
    }

    const cleanEmail = normalizeEmail(email);

    // Optional KYC documents supplied at sign-up must be real images.
    for (const [label, value] of [['Aadhar', aadhar], ['College ID', collegeIdCard], ['Driving licence', drivingLicense], ['Vehicle photo', vehiclePhoto]]) {
      if (value) {
        const err = validateImage(value);
        if (err) return res.status(400).json({ message: `${label} ${err}` });
      }
    }

    // Previously blocked email / phone cannot re-register.
    const blockedUser = await User.findOne({ email: cleanEmail, blocked: true });
    if (blockedUser) {
      return res.status(403).json({ message: 'This account has been blocked. Please contact support for assistance.' });
    }
    const blockedPhone = await User.findOne({ phone: String(phone).trim(), blocked: true });
    if (blockedPhone) {
      return res.status(403).json({ message: 'This phone number has been blocked. Please contact support.' });
    }

    // College email domain validation (admins skip it)
    if (role !== 'admin') {
      const { valid, message } = validateCollegeEmail(cleanEmail, college, role);
      if (!valid) {
        return res.status(400).json({ message: message || 'Please use your official college email address' });
      }
    }

    const existing = await User.findOne({ email: cleanEmail });
    if (existing) return res.status(400).json({ message: 'User already exists' });

    const hasKycDocs = !!(aadhar || collegeIdCard || drivingLicense);
    const kycStatus = hasKycDocs ? 'pending' : 'not_submitted';

    const hashedPassword = await bcrypt.hash(String(password), 10);

    const newId = new mongoose.Types.ObjectId();
    const user = new User({
      _id: newId,
      name: String(name).trim(),
      email: cleanEmail,
      password: hashedPassword,
      phone: String(phone).trim(),
      role,
      college: role === 'admin' ? undefined : String(college).trim(),
      kycStatus: role === 'admin' ? 'not_required' : kycStatus,
      kycDocuments: {
        aadhar: await storeDocument(aadhar, String(newId), 'aadhar'),
        drivingLicense: await storeDocument(drivingLicense, String(newId), 'drivingLicense'),
        collegeIdCard: await storeDocument(collegeIdCard, String(newId), 'collegeIdCard'),
        selfie: null,
        vehiclePhoto: await storeDocument(vehiclePhoto, String(newId), 'vehiclePhoto'),
        vehicleNumber: vehicleNumber ? String(vehicleNumber).toUpperCase() : null,
      },
      kycSubmittedAt: hasKycDocs ? new Date() : undefined,
      emergencyContact: emergencyContact || '',
    });

    await user.save();

    const token = signToken({ userId: user._id });
    res.status(201).json({ token, user: publicUser(user) });
  } catch (error) {
    console.error('❌ Registration error:', error.message);
    res.status(500).json({ message: error.message });
  }
};

// ── Login ─────────────────────────────────────────────────────────
const login = async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ message: 'Email and password are required' });
    }

    const user = await User.findOne({ email: normalizeEmail(email) }).select('+password');
    // Same message for unknown email and wrong password (no account enumeration).
    const invalid = () => res.status(400).json({ message: 'Incorrect email or password. Please try again.' });
    if (!user) return invalid();

    if (user.blocked) {
      return res.status(403).json({
        message: `Your account has been blocked${user.blockReason ? `. Reason: ${user.blockReason}` : ''}. Contact support for assistance.`,
      });
    }

    const isMatch = await bcrypt.compare(String(password), user.password);
    if (!isMatch) return invalid();

    const token = signToken({ userId: user._id });
    res.json({ token, user: publicUser(user) });
  } catch (error) {
    console.error('❌ Login error:', error.message);
    res.status(500).json({ message: error.message });
  }
};

// ── Current user ──────────────────────────────────────────────────
const getMe = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId);
    if (!user) return res.status(404).json({ message: 'User not found' });
    res.json({ ...user.toObject(), id: user._id });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ── Forgot password: email a single-use, expiring reset link ──────
const forgotPassword = async (req, res) => {
  // Always the same response so the endpoint cannot be used to discover accounts.
  const generic = { message: 'If an account exists for that email, a reset link has been sent.' };
  try {
    const { email } = req.body || {};
    if (!isValidEmail(email)) return res.json(generic);

    const user = await User.findOne({ email: normalizeEmail(email) });
    if (!user || user.blocked) return res.json(generic);

    const rawToken = crypto.randomBytes(32).toString('hex');
    user.resetPasswordToken = crypto.createHash('sha256').update(rawToken).digest('hex');
    user.resetPasswordExpire = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
    await user.save({ validateBeforeSave: false });

    const base = (process.env.FRONTEND_URL || 'http://localhost:3000').replace(/\/$/, '');
    const resetUrl = `${base}/reset-password?token=${rawToken}`;

    try {
      await sendEmail({
        to: user.email,
        subject: 'FreeWheels - Reset your password',
        html: `<h2>Password reset</h2>
               <p>Hi ${escapeHtml(user.name)}, we received a request to reset your password.</p>
               <p><a href="${resetUrl}">Click here to choose a new password</a></p>
               <p>This link expires in 1 hour. If you didn't request it, you can ignore this email.</p>`,
      });
    } catch (mailErr) {
      console.error('❌ Reset email failed:', mailErr.message);
    }

    // Local development without an email provider: hand the link back so the flow is testable.
    if (!isConfigured() && process.env.NODE_ENV !== 'production') {
      console.log('🔗 Dev reset link:', resetUrl);
      return res.json({ ...generic, devResetUrl: resetUrl });
    }
    res.json(generic);
  } catch (error) {
    console.error('❌ Forgot password error:', error.message);
    res.json(generic);
  }
};

// ── Reset password with token ─────────────────────────────────────
const resetPassword = async (req, res) => {
  try {
    const token = req.params.token || req.body?.token;
    const { password } = req.body || {};

    if (!token) return res.status(400).json({ message: 'Reset token is required' });
    if (!password || String(password).length < MIN_PASSWORD) {
      return res.status(400).json({ message: `Password must be at least ${MIN_PASSWORD} characters long` });
    }

    const hashed = crypto.createHash('sha256').update(String(token)).digest('hex');
    const user = await User.findOne({
      resetPasswordToken: hashed,
      resetPasswordExpire: { $gt: new Date() },
    }).select('+resetPasswordToken +resetPasswordExpire');

    if (!user) return res.status(400).json({ message: 'Reset link is invalid or has expired' });

    user.password = await bcrypt.hash(String(password), 10);
    user.resetPasswordToken = undefined;
    user.resetPasswordExpire = undefined;
    user.passwordChangedAt = new Date();   // invalidates every JWT issued before this moment
    await user.save({ validateBeforeSave: false });

    res.json({ message: 'Password updated successfully' });
  } catch (error) {
    console.error('❌ Reset password error:', error.message);
    res.status(500).json({ message: error.message });
  }
};

module.exports = { register, login, getMe, forgotPassword, resetPassword };
