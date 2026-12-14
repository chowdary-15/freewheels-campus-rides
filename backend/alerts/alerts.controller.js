const Alert = require('./alerts.model');
const Ride = require('../rides/rides.model');
const User = require('../users/users.model');

// Create new alert
const validPoint = (p) =>
  Array.isArray(p?.coordinates) && p.coordinates.length === 2 &&
  p.coordinates.every((n) => typeof n === 'number' && Number.isFinite(n)) &&
  Math.abs(p.coordinates[0]) <= 180 && Math.abs(p.coordinates[1]) <= 90;
const radius = (v, d = 5000) => Math.min(Math.max(Number(v) || d, 200), 50000);

exports.createAlert = async (req, res) => {
  try {
    const {
      pickup, drop, pickupRadius, dropRadius,
      date, timeRange, recurringDays,
      notifyEmail, notifyPush, name
    } = req.body || {};

    if (!validPoint(pickup) || !validPoint(drop)) {
      return res.status(400).json({ message: 'Valid pickup and drop coordinates are required' });
    }
    if (date && isNaN(new Date(date).getTime())) {
      return res.status(400).json({ message: 'Invalid date' });
    }
    const activeCount = await Alert.countDocuments({ userId: req.user.userId, isActive: true });
    if (activeCount >= 20) {
      return res.status(400).json({ message: 'You can have at most 20 active alerts' });
    }

    const alert = new Alert({
      userId: req.user.userId,
      pickup: { type: 'Point', coordinates: pickup.coordinates },
      drop: { type: 'Point', coordinates: drop.coordinates },
      pickupRadius: radius(pickupRadius),
      dropRadius: radius(dropRadius),
      date: date || undefined,
      timeRange: timeRange && typeof timeRange === 'object'
        ? { start: String(timeRange.start || ''), end: String(timeRange.end || '') } : undefined,
      recurringDays: Array.isArray(recurringDays)
        ? recurringDays.map(Number).filter((n) => n >= 0 && n <= 6).slice(0, 7) : undefined,
      notifyEmail: notifyEmail !== false,
      notifyPush: notifyPush !== false,
      name: typeof name === 'string' ? name.slice(0, 80) : undefined
    });

    await alert.save();

    // Matching is best-effort: saving the alert must not fail if the geo query does.
    let matches = [];
    try { matches = await checkForMatches(alert, req); } catch (e) { console.error('Alert match check failed:', e.message); }

    res.status(201).json({
      message: 'Alert created successfully',
      alert,
      immediateMatches: matches.length
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.getMyAlerts = async (req, res) => {
  try {
    const alerts = await Alert.find({ userId: req.user.userId })
      .sort({ createdAt: -1 });
    res.json(alerts);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Update alert
exports.updateAlert = async (req, res) => {
  try {
    const b = req.body || {};
    const updates = {};
    if (b.isActive !== undefined) updates.isActive = !!b.isActive;
    if (b.name !== undefined) updates.name = String(b.name).slice(0, 80);
    if (b.pickupRadius !== undefined) updates.pickupRadius = radius(b.pickupRadius);
    if (b.dropRadius !== undefined) updates.dropRadius = radius(b.dropRadius);
    if (b.notifyEmail !== undefined) updates.notifyEmail = !!b.notifyEmail;
    if (b.notifyPush !== undefined) updates.notifyPush = !!b.notifyPush;
    if (b.date !== undefined) {
      if (b.date && isNaN(new Date(b.date).getTime())) return res.status(400).json({ message: 'Invalid date' });
      updates.date = b.date || null;
    }
    if (b.timeRange && typeof b.timeRange === 'object') {
      updates.timeRange = { start: String(b.timeRange.start || ''), end: String(b.timeRange.end || '') };
    }
    if (Array.isArray(b.recurringDays)) {
      updates.recurringDays = b.recurringDays.map(Number).filter((n) => n >= 0 && n <= 6).slice(0, 7);
    }
    if (validPoint(b.pickup)) updates.pickup = { type: 'Point', coordinates: b.pickup.coordinates };
    if (validPoint(b.drop)) updates.drop = { type: 'Point', coordinates: b.drop.coordinates };

    const alert = await Alert.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.userId },
      updates,
      { new: true, runValidators: true }
    );

    if (!alert) return res.status(404).json({ message: 'Alert not found' });
    res.json(alert);
  } catch (error) {
    if (error.name === 'CastError') return res.status(400).json({ message: 'Invalid alert id' });
    res.status(500).json({ message: error.message });
  }
};

exports.deleteAlert = async (req, res) => {
  try {
    const alert = await Alert.findOneAndDelete({ 
      _id: req.params.id, 
      userId: req.user.userId 
    });
    
    if (!alert) return res.status(404).json({ message: 'Alert not found' });
    res.json({ message: 'Alert deleted' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Check for matches (internal function)
// Check for matches (internal function) - FIXED
const checkForMatches = async (alert, req) => {
  try {
    // Use $geoNear for pickup (primary) and $geoWithin for drop (secondary)
    // OR use $and with distance calculation
    
    // Option 1: Use pickup as primary geo search, filter drop by manual distance
    const query = {
      status: 'active',
      seatsAvailable: { $gt: 0 },
      ...(req?.user?.college && req.user.role !== 'admin' ? { college: req.user.college } : {}),
      pickup: {
        $near: {
          $geometry: alert.pickup,
          $maxDistance: alert.pickupRadius
        }
      }
    };
    
    // Date filter
    if (alert.date) {
      const searchDate = new Date(alert.date);
      query.date = { 
        $gte: searchDate, 
        $lt: new Date(searchDate.getTime() + 86400000) 
      };
    } else {
      query.date = { $gte: new Date() };
    }
    
    // First get rides near pickup
    let rides = await Ride.find(query)
      .populate('providerId', 'name rating')
      .limit(50);
    
    // Manually filter by drop distance (since we can't use two $near)
    rides = rides.filter(ride => {
      if (!ride.drop || !ride.drop.coordinates) return false;
      
      const dropLng = ride.drop.coordinates[0];
      const dropLat = ride.drop.coordinates[1];
      const alertDropLng = alert.drop.coordinates[0];
      const alertDropLat = alert.drop.coordinates[1];
      
      // Calculate distance using Haversine formula
      const distance = calculateDistance(dropLat, dropLng, alertDropLat, alertDropLng);
      return distance <= alert.dropRadius;
    });
    
    // Time range filter if specified
    if (alert.timeRange && alert.timeRange.start && alert.timeRange.end) {
      rides = rides.filter(ride => {
        return ride.time >= alert.timeRange.start && ride.time <= alert.timeRange.end;
      });
    }
    
    return rides;
  } catch (error) {
    console.error('Error in checkForMatches:', error);
    throw error;
  }
};

// Helper: Calculate distance between two points in meters (Haversine formula)
const calculateDistance = (lat1, lon1, lat2, lon2) => {
  const R = 6371e3; // Earth's radius in meters
  const φ1 = lat1 * Math.PI / 180;
  const φ2 = lat2 * Math.PI / 180;
  const Δφ = (lat2 - lat1) * Math.PI / 180;
  const Δλ = (lon2 - lon1) * Math.PI / 180;

  const a = Math.sin(Δφ/2) * Math.sin(Δφ/2) +
            Math.cos(φ1) * Math.cos(φ2) *
            Math.sin(Δλ/2) * Math.sin(Δλ/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));

  return R * c; // Distance in meters
};

// Manual check for matches
exports.checkAlertMatches = async (req, res) => {
  try {
    const alert = await Alert.findOne({ 
      _id: req.params.id, 
      userId: req.user.userId 
    });
    
    if (!alert) return res.status(404).json({ message: 'Alert not found' });
    
    const matches = await checkForMatches(alert, req);
    
    // Update last notified
    alert.lastNotified = new Date();
    alert.matchCount += matches.length;
    await alert.save();
    
    res.json({
      alert,
      matches
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// Background job: notify users whose saved route now has matching rides (run periodically by server.js).
exports.processAllAlerts = async () => {
  try {
    const Notification = require('../notifications/notifications.model');
    const activeAlerts = await Alert.find({ isActive: true }).populate('userId', 'college role');

    for (const alert of activeAlerts) {
      if (!alert.userId) continue;
      // Skip if notified in the last hour
      if (alert.lastNotified && (Date.now() - alert.lastNotified.getTime()) < 3600000) continue;

      const matches = await checkForMatches(alert, { user: { college: alert.userId.college, role: alert.userId.role } });
      if (matches.length === 0) continue;

      await Notification.create({
        userId: alert.userId._id,
        userType: 'seeker',
        type: 'alert_match',
        title: '🚗 Rides found for your saved route',
        body: `${matches.length} ride${matches.length > 1 ? 's' : ''} now match${matches.length > 1 ? '' : 'es'} your alert${alert.name ? ` "${alert.name}"` : ''}.`,
        data: { alertId: alert._id, rideId: matches[0]._id },
      });

      alert.lastNotified = new Date();
      alert.matchCount += matches.length;
      await alert.save();
    }
  } catch (error) {
    console.error('Process alerts error:', error.message);
  }
};
