// backend/admin/admin.controller.js - CORRECTED
const User = require('../users/users.model');
const Ride = require('../rides/rides.model');
const Booking = require('../bookings/bookings.model');
const Incident = require('../incidents/incidents.model');
const Setting = require('./settings.model');
const Notification = require('../notifications/notifications.model');
const { publicUser } = require('../config/kycStorage');
const { escapeRegex } = require('../config/utils');

const capPage = (q) => {
  const page = Math.max(1, parseInt(q.page) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(q.limit) || 20));
  return { page, limit };
};

// ── Guard: only admin role ────────────────────────────────────────
function requireAdmin(req, res) {
  if (req.user?.role !== 'admin') {
    res.status(403).json({ message: 'Admin access required' });
    return false;
  }
  return true;
}

// ── GET /api/admin/stats ──────────────────────────────────────────
exports.getStats = async (req, res) => {
  try {
    const [
      totalUsers,
      totalProviders,
      totalSeekers,
      totalRides,
      activeRides,
      completedRides,
      totalBookings,
      pendingKYC,
      openIncidents,
      highIncidents,
    ] = await Promise.all([
      User.countDocuments({ role: { $ne: 'admin' } }),
      User.countDocuments({ role: { $in: ['provider', 'both'] } }),
      User.countDocuments({ role: { $in: ['seeker', 'both'] } }),
      Ride.countDocuments(),
      Ride.countDocuments({ status: 'active' }),
      Ride.countDocuments({ status: 'completed' }),
      Booking.countDocuments(),
      User.countDocuments({ kycStatus: 'pending' }),
      Incident.countDocuments({ status: 'open' }),
      Incident.countDocuments({ severity: { $in: ['high', 'critical'] }, status: { $ne: 'resolved' } }),
    ]);

    res.json({
      totalUsers,
      totalProviders,
      totalSeekers,
      totalRides,
      activeRides,
      completedRides,
      totalBookings,
      pendingKYC,
      openIncidents,
      highIncidents,
    });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// ── GET /api/admin/users ──────────────────────────────────────────
exports.getUsers = async (req, res) => {
  try {
    const { role, kyc } = req.query;
    const search = typeof req.query.search === 'string' ? req.query.search.slice(0, 80) : '';

    const filter = { role: { $ne: 'admin' } };
    if (role === 'provider') {
      filter.role = { $in: ['provider', 'both'] };
    } else if (role) {
      filter.role = role;
    }
    if (typeof kyc === 'string' && kyc) filter.kycStatus = kyc;
    if (search) {
      const rx = escapeRegex(search);
      filter.$or = [
        { name: { $regex: rx, $options: 'i' } },
        { email: { $regex: rx, $options: 'i' } },
      ];
    }

    const users = await User.find(filter)
      .sort({ createdAt: -1 })
      .limit(500);

    // Document payloads are never listed; admins open them one by one via /api/kyc/document.
    res.json(users.map(publicUser));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// ── PUT /api/admin/users/:id/suspend ─────────────────────────────
exports.suspendUser = async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: 'User not found' });
    if (user.role === 'admin') return res.status(400).json({ message: 'Cannot suspend admin' });

    user.suspended = !user.suspended;
    await user.save();

    res.json({ message: user.suspended ? 'User suspended' : 'User reactivated', user: publicUser(user) });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// ── GET /api/admin/rides ──────────────────────────────────────────
exports.getAllRides = async (req, res) => {
  try {
    const { page, limit } = capPage(req.query);
    const filter = {};
    if (typeof req.query.status === 'string' && req.query.status) filter.status = req.query.status;

    const rides = await Ride.find(filter)
      .populate('providerId', 'name email college')
      .sort({ createdAt: -1 })
      .skip((page - 1) * limit)
      .limit(limit);

    const total = await Ride.countDocuments(filter);

    res.json({ rides, total, page, pages: Math.ceil(total / limit) });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// ── DELETE /api/admin/rides/:id ───────────────────────────────────
exports.deleteRide = async (req, res) => {
  try {
    const ride = await Ride.findByIdAndDelete(req.params.id);
    if (!ride) return res.status(404).json({ message: 'Ride not found' });
    await Booking.updateMany({ rideId: req.params.id, status: { $in: ['pending', 'accepted'] } }, { status: 'cancelled' });
    res.json({ message: 'Ride deleted and bookings cancelled' });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// ── GET /api/admin/kyc ────────────────────────────────────────────
exports.getPendingKYC = async (req, res) => {
  try {
    const users = await User.find({ kycStatus: 'pending' })
      .sort({ createdAt: -1 })
      .limit(200);
    res.json(users.map(publicUser));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// ── PUT /api/admin/kyc/:userId ────────────────────────────────────
exports.reviewKYC = async (req, res) => {
  try {
    const { status, remarks } = req.body || {};
    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ message: 'Status must be approved or rejected' });
    }

    const user = await User.findById(req.params.userId);
    if (!user) return res.status(404).json({ message: 'User not found' });

    user.kycStatus = status;
    user.kycVerifiedAt = new Date();
    user.kycRemarks = typeof remarks === 'string' ? remarks.slice(0, 500) : '';
    await user.save();

    await Notification.create({
      userId: user._id,
      userType: 'system',
      type: status === 'approved' ? 'KYC_APPROVED' : 'KYC_REJECTED',
      title: status === 'approved' ? '✅ KYC approved' : '❌ KYC rejected',
      body: status === 'approved'
        ? 'Your documents were verified. You can now use all features.'
        : `Your documents were rejected${user.kycRemarks ? `: ${user.kycRemarks}` : '.'} Please resubmit.`,
    }).catch(() => {});

    res.json({ message: `KYC ${status}`, user: publicUser(user) });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// ── GET /api/admin/incidents ──────────────────────────────────────
exports.getAllIncidents = async (req, res) => {
  try {
    const incidents = await Incident.find()
      .populate('reportedBy', 'name email')
      .populate('rideId', 'date time pickup drop')
      .sort({ createdAt: -1 });
    res.json(incidents);
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// ── PUT /api/admin/incidents/:id/status ──────────────────────────
exports.updateIncidentStatus = async (req, res) => {
  try {
    const { status } = req.body || {};
    const allowed = ['open', 'under_review', 'resolved', 'exported_to_authorities'];
    if (!allowed.includes(status)) return res.status(400).json({ message: 'Invalid status' });

    const incident = await Incident.findByIdAndUpdate(
      req.params.id,
      { status, ...(status === 'resolved' ? { resolvedAt: new Date() } : {}) },
      { new: true }
    );
    if (!incident) return res.status(404).json({ message: 'Incident not found' });
    res.json({ message: 'Status updated', incident });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// ── ADMIN SETTINGS (persisted in MongoDB) ────────────────────────
const KEY_RE = /^[a-zA-Z0-9_.-]{1,100}$/;

exports.getSetting = async (req, res) => {
  try {
    const { key } = req.params;
    if (!KEY_RE.test(key)) return res.status(400).json({ message: 'Invalid key' });
    const doc = await Setting.findOne({ key });
    res.json({ key, value: doc ? doc.value : null });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

exports.setSetting = async (req, res) => {
  try {
    const { key, value } = req.body || {};
    if (typeof key !== 'string' || !KEY_RE.test(key)) return res.status(400).json({ message: 'Invalid key' });
    if (JSON.stringify(value ?? null).length > 10000) return res.status(400).json({ message: 'Value too large' });
    await Setting.findOneAndUpdate({ key }, { value }, { upsert: true, new: true, setDefaultsOnInsert: true });
    res.json({ key, value });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

exports.getAllSettings = async (req, res) => {
  try {
    const docs = await Setting.find().limit(500);
    res.json(Object.fromEntries(docs.map((d) => [d.key, d.value])));
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

exports.deleteUser = async (req, res) => {
  try {
    if (!require('mongoose').isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid user id' });
    const user = await User.findById(req.params.id);

    if (!user) return res.status(404).json({ message: 'User not found' });
    if (user.role === 'admin') {
      return res.status(400).json({ message: 'Cannot delete admin' });
    }

    // Leave no dangling data behind:
    //  - their upcoming rides are cancelled (with the passengers' bookings)
    //  - seats they had booked on other rides are released
    const Alert = require('../alerts/alerts.model');
    const ownRides = await Ride.find({ providerId: user._id, status: { $in: ['active', 'in-progress'] } }).select('_id');
    const ownRideIds = ownRides.map((r) => r._id);
    if (ownRideIds.length) {
      await Booking.updateMany({ rideId: { $in: ownRideIds }, status: { $in: ['pending', 'accepted'] } }, { status: 'cancelled' });
      await Ride.updateMany({ _id: { $in: ownRideIds } }, { status: 'cancelled' });
    }
    const theirBookings = await Booking.find({ seekerId: user._id, status: { $in: ['pending', 'accepted'] } });
    for (const b of theirBookings) {
      await Ride.updateOne({ _id: b.rideId, status: 'active' }, { $inc: { seatsAvailable: b.seats || 1 } });
      b.status = 'cancelled';
      await b.save();
    }
    await Notification.deleteMany({ userId: user._id });
    await Alert.deleteMany({ userId: user._id });

    await User.deleteOne({ _id: user._id });

    res.json({ message: 'User deleted successfully' });

  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// Block a user
exports.blockUser = async (req, res) => {
  try {
    const { id } = req.params;
    if (!require('mongoose').isValidObjectId(id)) return res.status(400).json({ message: 'Invalid user id' });
    if (id === String(req.user.userId)) return res.status(400).json({ message: 'You cannot block yourself' });
    const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 200) : '';

    const result = await User.updateOne({ _id: id }, { $set: {
        blocked: true,
        blockReason: reason || 'Violation of terms',
        blockedAt: new Date(),
        blockedBy: req.user.userId, // Admin who blocked
        suspended: true // Also suspend while blocked
      } });
    const user = result.matchedCount ? await User.findById(id) : null;

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.json({
      message: `User ${user.name} has been blocked`,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        blocked: user.blocked,
        blockReason: user.blockReason,
        blockedAt: user.blockedAt
      }
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Unblock a user
exports.unblockUser = async (req, res) => {
  try {
    const { id } = req.params;
    if (!require('mongoose').isValidObjectId(id)) return res.status(400).json({ message: 'Invalid user id' });

    const result = await User.updateOne({ _id: id }, { $set: {
        blocked: false,
        blockReason: '',
        blockedAt: null,
        blockedBy: null,
        suspended: false // Unsuspend when unblocking
      } });
    const user = result.matchedCount ? await User.findById(id) : null;

    if (!user) {
      return res.status(404).json({ message: 'User not found' });
    }

    res.json({
      message: `User ${user.name} has been unblocked`,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        blocked: user.blocked
      }
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Get all blocked users
exports.getBlockedUsers = async (req, res) => {
  try {
    const blockedUsers = await User.find({ blocked: true })
      .select('name email phone college blocked blockReason blockedAt createdAt')
      .populate('blockedBy', 'name email')
      .sort({ blockedAt: -1 });

    res.json(blockedUsers);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};