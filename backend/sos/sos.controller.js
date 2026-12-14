const mongoose = require('mongoose');
const SOS = require('./sos.model');
const Ride = require('../rides/rides.model');
const User = require('../users/users.model');
const Booking = require('../bookings/bookings.model');
const Tracking = require('../tracking/tracking.model');
const Notification = require('../notifications/notifications.model');
const { sendEmail, isConfigured } = require('../config/mailer');
const { escapeHtml } = require('../config/utils');

const looksLikeEmail = (v) => typeof v === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());
const validLat = (n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 90;
const validLng = (n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 180;

// Resolve how the current user relates to a ride.
async function relation(req, ride) {
  const userId = String(req.user.userId);
  const isAdmin = req.user.role === 'admin';
  const isProvider = String(ride.providerId) === userId;
  let isSeeker = false;
  if (!isProvider && !isAdmin) {
    isSeeker = !!(await Booking.exists({ rideId: ride._id, seekerId: userId, status: 'accepted' }));
  }
  return { isAdmin, isProvider, isSeeker, isParticipant: isProvider || isSeeker };
}

// ── Trigger SOS ───────────────────────────────────────────────────
exports.triggerSOS = async (req, res) => {
  try {
    const { rideId, type, description, location } = req.body || {};
    const userId = String(req.user.userId);

    if (!rideId || !mongoose.isValidObjectId(rideId)) {
      return res.status(400).json({ message: 'A valid rideId is required' });
    }
    const ride = await Ride.findById(rideId);
    if (!ride) return res.status(404).json({ message: 'Ride not found' });

    const rel = await relation(req, ride);
    if (!rel.isParticipant) {
      return res.status(403).json({ message: 'Not authorized for this ride' });
    }

    const existing = await SOS.findOne({ rideId, status: { $in: ['active', 'acknowledged'] } });
    if (existing) {
      return res.status(400).json({ message: 'An SOS is already active for this ride', sosId: existing._id });
    }

    // Location: what the device sent, else the last tracked point, else unknown (0,0).
    let loc = { lat: 0, lng: 0 };
    const lat = Number(location?.lat ?? location?.latitude);
    const lng = Number(location?.lng ?? location?.longitude);
    if (validLat(lat) && validLng(lng)) {
      loc = { lat, lng, address: location?.address };
    } else {
      const tr = await Tracking.findOne({ rideId }).select('locations');
      const last = tr?.locations?.[tr.locations.length - 1];
      if (last) loc = { lat: last.lat, lng: last.lng };
    }

    const allowedTypes = ['medical', 'accident', 'harassment', 'vehicle_breakdown', 'other'];
    const sos = await SOS.create({
      rideId,
      triggeredBy: { userId, role: rel.isProvider ? 'provider' : 'seeker' },
      location: loc,
      type: allowedTypes.includes(type) ? type : 'other',
      description: description ? String(description).slice(0, 500) : undefined,
      status: 'active',
    });

    const user = await User.findById(userId).select('name phone emergencyContact');
    const triggererName = user?.name || 'A rider';
    const mapsLink = loc.lat || loc.lng ? `https://maps.google.com/?q=${loc.lat},${loc.lng}` : null;

    // 1) In-app notifications: other participants + all admins
    const recipients = new Set();
    if (!rel.isProvider) recipients.add(String(ride.providerId));
    const bookings = await Booking.find({ rideId, status: 'accepted' }).select('seekerId');
    bookings.forEach((b) => recipients.add(String(b.seekerId)));
    const admins = await User.find({ role: 'admin' }).select('_id');
    admins.forEach((a) => recipients.add(String(a._id)));
    recipients.delete(userId);

    const notifs = [...recipients].map((id) => ({
      userId: id,
      userType: 'system',
      type: 'SOS_ALERT',
      title: '🚨 SOS emergency on a ride',
      body: `${triggererName} triggered an SOS (${sos.type.replace('_', ' ')}).${mapsLink ? ' Location: ' + mapsLink : ''}`,
      data: { sosId: sos._id, rideId, location: loc },
      priority: 'critical',
      channels: ['in_app', 'socket'],
    }));
    if (notifs.length) {
      await Notification.insertMany(notifs).catch((e) => console.error('SOS notification error:', e.message));
    }

    // 2) Email the user's emergency contact when it is an email address
    let emergencyContactNotified = false;
    if (looksLikeEmail(user?.emergencyContact) && isConfigured()) {
      try {
        await sendEmail({
          to: user.emergencyContact.trim(),
          subject: `🚨 ${String(triggererName).replace(/[\r\n]/g, ' ')} triggered an SOS on FreeWheels`,
          html: `<h2>Emergency alert</h2>
                 <p><b>${escapeHtml(triggererName)}</b>${user.phone ? ` (${escapeHtml(user.phone)})` : ''} triggered an SOS during a ride.</p>
                 ${mapsLink ? `<p>Last known location: <a href="${mapsLink}">${mapsLink}</a></p>` : ''}
                 <p>Please contact them immediately. If they cannot be reached, call your local emergency number.</p>`,
        });
        emergencyContactNotified = true;
        sos.notificationsSent.push({ type: 'email', recipient: user.emergencyContact.trim(), status: 'sent' });
        await sos.save();
      } catch (e) {
        console.error('SOS email failed:', e.message);
      }
    }

    // 3) Real-time: ride room + admin room only (never broadcast to everyone)
    const io = req.app.get('io');
    if (io) {
      const payload = {
        sosId: sos._id,
        rideId,
        triggeredBy: { userId, role: sos.triggeredBy.role, name: triggererName },
        location: sos.location,
        type: sos.type,
        timestamp: sos.createdAt,
      };
      io.to(`ride-${rideId}`).emit('sosTriggered', payload);
      io.to('admins').emit('adminSOSAlert', payload);
      recipients.forEach((id) => io.to(`user-${id}`).emit('app-notification', { title: '🚨 SOS emergency on a ride', body: `${triggererName} triggered an SOS.` }));
    }

    res.status(201).json({
      message: 'SOS triggered successfully',
      sos,
      participantsNotified: recipients.size - admins.filter((a) => String(a._id) !== userId).length,
      adminsNotified: admins.filter((a) => String(a._id) !== userId).length,
      emergencyContactNotified,
      emergencyContactsNotified: emergencyContactNotified ? 1 : 0,
      emergencyContact: user?.emergencyContact || '',
    });
  } catch (error) {
    console.error('SOS trigger error:', error.message);
    res.status(500).json({ message: error.message });
  }
};

// ── Acknowledge (admin, ride provider or ride participant) ────────
exports.acknowledgeSOS = async (req, res) => {
  try {
    const sos = await SOS.findById(req.params.sosId);
    if (!sos) return res.status(404).json({ message: 'SOS not found' });
    const ride = await Ride.findById(sos.rideId);
    const rel = ride ? await relation(req, ride) : { isAdmin: req.user.role === 'admin', isParticipant: false };
    if (!rel.isAdmin && !rel.isParticipant) return res.status(403).json({ message: 'Not authorized' });

    if (sos.status !== 'active') return res.status(400).json({ message: 'SOS is not active' });

    sos.status = 'acknowledged';
    sos.acknowledgedBy = req.user.userId;
    sos.acknowledgedAt = new Date();
    await sos.save();

    const io = req.app.get('io');
    if (io) io.to(`ride-${sos.rideId}`).emit('sosAcknowledged', {
      sosId: sos._id, acknowledgedBy: req.user.userId, timestamp: sos.acknowledgedAt,
    });
    res.json({ message: 'SOS acknowledged', sos });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ── Resolve (admin, the person who triggered it, or the ride provider) ──
exports.resolveSOS = async (req, res) => {
  try {
    const { resolutionNotes, isFalseAlarm } = req.body || {};
    const sos = await SOS.findById(req.params.sosId);
    if (!sos) return res.status(404).json({ message: 'SOS not found' });

    const ride = await Ride.findById(sos.rideId);
    const isAdmin = req.user.role === 'admin';
    const isTriggerer = String(sos.triggeredBy.userId) === String(req.user.userId);
    const isProvider = ride && String(ride.providerId) === String(req.user.userId);
    if (!isAdmin && !isTriggerer && !isProvider) return res.status(403).json({ message: 'Not authorized' });

    if (['resolved', 'false_alarm'].includes(sos.status)) {
      return res.status(400).json({ message: 'SOS is already closed' });
    }

    sos.status = isFalseAlarm ? 'false_alarm' : 'resolved';
    sos.resolvedAt = new Date();
    sos.resolutionNotes = resolutionNotes ? String(resolutionNotes).slice(0, 1000) : undefined;
    await sos.save();

    const io = req.app.get('io');
    if (io) {
      const payload = { sosId: sos._id, status: sos.status, timestamp: sos.resolvedAt };
      io.to(`ride-${sos.rideId}`).emit('sosResolved', payload);
      io.to('admins').emit('sosResolved', payload);
    }
    res.json({ message: 'SOS resolved', sos });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ── Get one SOS ───────────────────────────────────────────────────
exports.getSOS = async (req, res) => {
  try {
    if (!mongoose.isValidObjectId(req.params.sosId)) return res.status(400).json({ message: 'Invalid SOS id' });
    const sos = await SOS.findById(req.params.sosId)
      .populate('triggeredBy.userId', 'name phone')
      .populate('acknowledgedBy', 'name')
      .populate('rideId');
    if (!sos) return res.status(404).json({ message: 'SOS not found' });

    if (req.user.role !== 'admin') {
      const ride = await Ride.findById(sos.rideId?._id || sos.rideId);
      const rel = ride ? await relation(req, ride) : { isParticipant: false };
      if (!rel.isParticipant) return res.status(403).json({ message: 'Not authorized' });
    }
    res.json(sos);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ── Active SOS for a ride (participants / admin) ──────────────────
exports.getActiveSOSForRide = async (req, res) => {
  try {
    const { rideId } = req.params;
    if (!mongoose.isValidObjectId(rideId)) return res.status(400).json({ message: 'Invalid ride id' });
    const ride = await Ride.findById(rideId);
    if (!ride) return res.status(404).json({ message: 'Ride not found' });

    const rel = await relation(req, ride);
    if (!rel.isAdmin && !rel.isParticipant) return res.status(403).json({ message: 'Not authorized' });

    const sos = await SOS.findOne({ rideId, status: { $in: ['active', 'acknowledged'] } })
      .populate('triggeredBy.userId', 'name phone');
    res.json({ hasActiveSOS: !!sos, sos });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ── All SOS alerts (admin only) ───────────────────────────────────
exports.getAllSOS = async (req, res) => {
  try {
    if (req.user.role !== 'admin') return res.status(403).json({ message: 'Admin access required' });

    const page = Math.max(1, parseInt(req.query.page) || 1);
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    const query = {};
    if (req.query.status) query.status = req.query.status;

    const sosList = await SOS.find(query)
      .populate('triggeredBy.userId', 'name phone')
      .populate('rideId', 'pickup drop date')
      .sort({ createdAt: -1 })
      .limit(limit)
      .skip((page - 1) * limit);

    const count = await SOS.countDocuments(query);
    res.json({ sosList, totalPages: Math.ceil(count / limit), currentPage: page, total: count });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ── Emergency contact (stored on the user as `emergencyContact`) ──
exports.updateEmergencyContacts = async (req, res) => {
  try {
    const { emergencyContact, emergencyContacts } = req.body || {};
    let value = emergencyContact;
    if (value === undefined && Array.isArray(emergencyContacts)) value = emergencyContacts[0] || '';
    if (typeof value !== 'string') return res.status(400).json({ message: 'emergencyContact must be a phone number or email' });
    value = value.trim().slice(0, 120);

    await User.updateOne({ _id: req.user.userId }, { $set: { emergencyContact: value } });
    const user = await User.findById(req.user.userId);
    res.json({ message: 'Emergency contact updated', user });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
