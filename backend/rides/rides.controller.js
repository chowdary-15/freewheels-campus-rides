// backend/rides/rides.controller.js - CORRECTED
const Ride = require('./rides.model');
const Booking = require('../bookings/bookings.model');
const User = require('../users/users.model');
const Notification = require('../notifications/notifications.model');
const mongoose = require('mongoose');

const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const validCoord = (c) =>
  Array.isArray(c) && c.length === 2 && c.every((n) => typeof n === 'number' && Number.isFinite(n)) &&
  Math.abs(c[0]) <= 180 && Math.abs(c[1]) <= 90;
// The client sends `date` as the exact departure instant (ISO string); `time` is only the local HH:MM label.
const scheduledAt = (date) => new Date(date);

// Scope queries to the caller's college (admins see everything).
const collegeScope = (req) =>
  req.user?.role !== 'admin' && req.user?.college ? { college: req.user.college } : {};

// Provider of the ride, a seeker with a live booking on it, or an admin.
async function canViewRide(req, ride) {
  if (req.user.role === 'admin') return true;
  if (ride.college && req.user.college && ride.college !== req.user.college) return false;
  if (String(ride.providerId?._id || ride.providerId) === String(req.user.userId)) return true;
  return !!(await Booking.exists({
    rideId: ride._id, seekerId: req.user.userId, status: { $in: ['pending', 'accepted'] }
  }));
}

// ================= RECURRING HELPERS =================
const MAX_RECURRING = 30;
function normalizePattern(p = {}) {
  const frequency = ['daily', 'weekly', 'weekdays', 'weekends', 'custom'].includes(p.frequency) ? p.frequency : 'daily';
  const occurrences = Math.min(Math.max(parseInt(p.occurrences) || 5, 1), MAX_RECURRING);
  const daysOfWeek = Array.isArray(p.daysOfWeek)
    ? [...new Set(p.daysOfWeek.map(Number).filter((n) => n >= 0 && n <= 6))] : [];
  const out = { frequency, occurrences, daysOfWeek, currentOccurrence: 1 };
  if (p.endDate && !isNaN(new Date(p.endDate).getTime())) out.endDate = new Date(p.endDate);
  return out;
}
function recurringDates(start, pattern) {
  const out = [];
  const limit = pattern.occurrences || 5;
  const end = pattern.endDate ? new Date(pattern.endDate) : null;
  const startDow = start.getDay();
  for (let i = 0; i < 366 && out.length < Math.min(limit, MAX_RECURRING); i++) {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    if (end && d > end) break;
    const dow = d.getDay();
    const ok =
      pattern.frequency === 'daily' ? true :
      pattern.frequency === 'weekdays' ? dow >= 1 && dow <= 5 :
      pattern.frequency === 'weekends' ? dow === 0 || dow === 6 :
      pattern.frequency === 'weekly' ? dow === startDow :
      (pattern.daysOfWeek || []).includes(dow);
    if (ok) out.push(d);
  }
  return out;
}

// ================= CREATE RIDE =================
exports.createRide = async (req, res) => {
  try {
    const { pickup, drop, date, time, seatsAvailable, costPerSeat, isRecurring, recurringPattern } = req.body;

    if (!validCoord(pickup?.coordinates) || !validCoord(drop?.coordinates)) {
      return res.status(400).json({ message: 'Valid pickup and drop coordinates are required' });
    }

    const seats = Number(seatsAvailable);
    if (!Number.isInteger(seats) || seats < 1 || seats > 6) {
      return res.status(400).json({ message: 'Seats must be between 1 and 6' });
    }

    const cost = Number(costPerSeat);
    if (!Number.isFinite(cost) || cost < 0 || cost > 100000) {
      return res.status(400).json({ message: 'Cost per seat must be a valid amount' });
    }

    if (!date || isNaN(new Date(date).getTime()) || !TIME_RE.test(String(time || ''))) {
      return res.status(400).json({ message: 'A valid date and time (HH:MM) are required' });
    }
    if (scheduledAt(date) < new Date(Date.now() - 5 * 60 * 1000)) {
      return res.status(400).json({ message: 'Ride date and time must be in the future' });
    }

    const userId = req.user?.userId || req.user?.id;
    const user = await User.findById(userId);

    if (!user || (user.role !== 'provider' && user.role !== 'both')) {
      return res.status(403).json({ message: 'Access denied' });
    }

    if (user.kycStatus !== 'approved') {
      return res.status(403).json({ message: 'KYC not approved' });
    }

    //const pickupAddress = pickup?.address || pickup?.label || 'Unknown Location';
    //const dropAddress = drop?.address || drop?.label || 'Unknown Location';
    const extractAddress = (location, fallback = 'Location') => {

  if (!location) return fallback;

  // Full address first
  if (
    typeof location.address === 'string' &&
    location.address.trim() &&
    location.address !== 'Unknown Location'
  ) {
    return location.address.trim();
  }

  // Display name next
  if (
    typeof location.display_name === 'string' &&
    location.display_name.trim() &&
    location.display_name !== 'Unknown Location'
  ) {
    return location.display_name.trim();
  }

  // Label next
  if (
    typeof location.label === 'string' &&
    location.label.trim() &&
    location.label !== 'Unknown Location'
  ) {
    return location.label.trim();
  }

  // Geoapify formatted fallback
  if (
    typeof location.formatted === 'string' &&
    location.formatted.trim()
  ) {
    return location.formatted.trim();
  }

  return fallback;
};

const pickupAddress =
  extractAddress(pickup, 'Pickup Location');

const dropAddress =
  extractAddress(drop, 'Drop Location');

    const ride = new Ride({
      providerId: userId,

      // FIXED: Properly save coordinates AND address
      pickup: {
        type: 'Point',
        coordinates: Array.isArray(pickup?.coordinates) ? pickup.coordinates : [],
        address: pickupAddress
      },
      drop: {
        type: 'Point',
        coordinates: Array.isArray(drop?.coordinates) ? drop.coordinates : [],
        address: dropAddress
      },

      date,
      time,
      seatsAvailable: seats,
      costPerSeat: cost,
      college: user.college,
      ...(isRecurring ? { isRecurring: true, recurringPattern: normalizePattern(recurringPattern) } : {}),
    });

    await ride.save();

    // Recurring rides: create the follow-up instances (the first ride above is the parent).
    let recurringCreated = 0;
    if (isRecurring) {
      const dates = recurringDates(new Date(date), ride.recurringPattern).slice(1);
      if (dates.length) {
        const children = dates.map((d, i) => ({
          providerId: userId,
          pickup: ride.pickup, drop: ride.drop,
          date: d, time, seatsAvailable: seats, costPerSeat: cost,
          college: user.college,
          parentRideId: ride._id, recurringGroupId: ride._id,
          recurringPattern: { ...ride.recurringPattern.toObject(), currentOccurrence: i + 2 },
        }));
        const created = await Ride.insertMany(children);
        recurringCreated = created.length;
      }
      ride.recurringGroupId = ride._id;
      ride.recurringPattern.currentOccurrence = 1;
      await ride.save();
    }
    const Alert = require('../alerts/alerts.model');

const sameCollegeUsers = await User.find({ college: user.college }).select('_id');
const allowedAlertUsers = new Set(sameCollegeUsers.map(u => String(u._id)));
const alerts = (await Alert.find({ isActive: true }))
  .filter(a => allowedAlertUsers.has(String(a.userId)) && String(a.userId) !== String(userId));

for (const alert of alerts) {
  try {
    const pickupDistance = calculateDistance(
      ride.pickup.coordinates[1],
      ride.pickup.coordinates[0],
      alert.pickup.coordinates[1],
      alert.pickup.coordinates[0]
    );

    if (pickupDistance > alert.pickupRadius) continue;

    const dropDistance = calculateDistance(
      ride.drop.coordinates[1],
      ride.drop.coordinates[0],
      alert.drop.coordinates[1],
      alert.drop.coordinates[0]
    );

    if (dropDistance > alert.dropRadius) continue;

    await Notification.create({
      userId: alert.userId,
      type: 'alert_match',
      title: '🚗 New Ride Available!',
      message: `New ride from ${ride.pickup.address} → ${ride.drop.address}`,
      data: { rideId: ride._id }
    });

  } catch (err) {
    console.error('Alert match error:', err);
  }
}

    res.status(201).json({
      message: recurringCreated
        ? `Ride created successfully (${recurringCreated + 1} rides scheduled)`
        : 'Ride created successfully',
      ride,
      recurringCreated,
    });
  } catch (error) {
    console.error('Create ride error:', error);
    res.status(500).json({ message: error.message });
  }
};

// ================= SEARCH RIDES =================
exports.searchRides = async (req, res) => {
  try {
    if (req.query.date !== undefined && isNaN(new Date(req.query.date).getTime())) {
      return res.status(400).json({ message: 'Invalid date' });
    }
    const { lat, lng, maxDistance = 5000, date, dropLat, dropLng } = req.query;
    
    console.log('Search params:', { lat, lng, maxDistance, date, dropLat, dropLng });

    // Build base query - only active rides with available seats
    const query = { 
      status: 'active',
      seatsAvailable: { $gt: 0 },
      ...collegeScope(req)
    };

    // Add specific date filter if provided
    if (date) {
      const searchDate = new Date(date);
      const nextDay = new Date(searchDate);
      nextDay.setDate(nextDay.getDate() + 1);
      nextDay.setHours(0, 0, 0, 0);
      
      query.date = {
        $gte: searchDate,
        $lt: nextDay
      };
      console.log('Date filter:', searchDate, 'to', nextDay);
    } else {
      // No date provided ("Ride Now") - show rides from start of today and future
      // Rides past their scheduled time are filtered in JS below (date+time combined check)
      const startOfToday = new Date();
      startOfToday.setHours(0, 0, 0, 0);
      query.date = { $gte: startOfToday };
      console.log('Ride Now - showing rides from start of today:', startOfToday);
    }

    // Helper: check if a ride's scheduled date+time is still in the future
    // The `time` field is stored as "HH:MM" string; `date` is stored as midnight UTC
    const now = new Date();
    const isRideUpcoming = (ride) => {
      const d = new Date(ride.date);
      if (isNaN(d.getTime())) return true;
      // Rides store the exact departure instant. Legacy rides stored midnight + an HH:MM string.
      const midnightLegacy = d.getUTCHours() === 0 && d.getUTCMinutes() === 0 && /^\d{2}:\d{2}$/.test(ride.time || '');
      if (midnightLegacy) {
        const [h, m] = ride.time.split(':').map(Number);
        d.setUTCHours(h, m, 0, 0);
      }
      return d > now;
    };

    // If coordinates provided, use geo-proximity search
    let rides = [];
    
    if (lat && lng && !isNaN(parseFloat(lat)) && !isNaN(parseFloat(lng))) {
      const latitude = parseFloat(lat);
      const longitude = parseFloat(lng);
      const distanceInMeters = parseInt(maxDistance) || 5000;
      
      console.log('Geo search:', { latitude, longitude, distanceInMeters });

      rides = await Ride.find({
        ...query,
        pickup: {
          $near: {
            $geometry: {
              type: 'Point',
              coordinates: [longitude, latitude] // [lng, lat] for MongoDB
            },
            $maxDistance: distanceInMeters
          }
        }
      }).populate('providerId', 'name rating');
      
      console.log(`Found ${rides.length} rides within ${distanceInMeters}m (before time filter)`);

      // Filter out rides whose scheduled time has already passed
      rides = rides.filter(isRideUpcoming);
      console.log(`Found ${rides.length} rides after past-time filter`);

      // If drop location provided, also filter by drop distance
      if (dropLat && dropLng && !isNaN(parseFloat(dropLat)) && !isNaN(parseFloat(dropLng))) {
        const dropLatitude = parseFloat(dropLat);
        const dropLongitude = parseFloat(dropLng);
        
        rides = rides.filter(ride => {
          if (!ride.drop?.coordinates || ride.drop.coordinates.length !== 2) return false;
          
          const R = 6371e3;
          const φ1 = dropLatitude * Math.PI / 180;
          const φ2 = ride.drop.coordinates[1] * Math.PI / 180;
          const Δφ = (ride.drop.coordinates[1] - dropLatitude) * Math.PI / 180;
          const Δλ = (ride.drop.coordinates[0] - dropLongitude) * Math.PI / 180;
          
          const a = Math.sin(Δφ/2) * Math.sin(Δφ/2) +
                    Math.cos(φ1) * Math.cos(φ2) *
                    Math.sin(Δλ/2) * Math.sin(Δλ/2);
          const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
          const distance = R * c;
          
          return distance <= distanceInMeters;
        });
        
        console.log(`After drop filter: ${rides.length} rides`);
      }
    } else {
      // No coordinates - return all rides matching date filter
      rides = await Ride.find(query)
        .populate('providerId', 'name rating')
        .sort({ date: 1, time: 1 });

      // Filter out rides whose scheduled time has already passed
      rides = rides.filter(isRideUpcoming);
      console.log(`Found ${rides.length} rides (no geo filter, after time filter)`);
    }

    res.json(rides);
  } catch (error) {
    console.error('Search rides error:', error);
    res.status(500).json({ message: error.message });
  }
};

// ================= GET SINGLE RIDE =================
exports.getRide = async (req, res) => {
  try {
    const ride = await Ride.findById(req.params.id).populate(
      'providerId',
      'name phone rating'
    );

    if (!ride) return res.status(404).json({ message: 'Ride not found' });

    // Ride details are visible within the ride's own college only.
    if (req.user.role !== 'admin' && ride.college && req.user.college && ride.college !== req.user.college) {
      return res.status(404).json({ message: 'Ride not found' });
    }

    res.json(ride);
  } catch (error) {
    if (error.name === 'CastError') return res.status(400).json({ message: 'Invalid ride id' });
    res.status(500).json({ message: error.message });
  }
};

// ================= UPDATE RIDE =================
exports.updateRide = async (req, res) => {
  try {
    const ride = await Ride.findOne({ _id: req.params.id, providerId: req.user.userId });
    if (!ride) return res.status(404).json({ message: 'Ride not found' });
    if (ride.status !== 'active') {
      return res.status(400).json({ message: 'Only active rides can be edited' });
    }

    const { date, time, costPerSeat, seatsAvailable } = req.body;

    if (time !== undefined) {
      if (!TIME_RE.test(String(time))) return res.status(400).json({ message: 'Invalid time (HH:MM)' });
      ride.time = time;
    }
    if (date !== undefined) {
      if (isNaN(new Date(date).getTime())) return res.status(400).json({ message: 'Invalid date' });
      ride.date = date;
    }
    if (costPerSeat !== undefined) {
      const c = Number(costPerSeat);
      if (!Number.isFinite(c) || c < 0) return res.status(400).json({ message: 'Invalid cost per seat' });
      ride.costPerSeat = c;
    }
    if (seatsAvailable !== undefined) {
      const n = Number(seatsAvailable);
      if (!Number.isInteger(n) || n < 0 || n > 6) return res.status(400).json({ message: 'Seats must be between 0 and 6' });
      ride.seatsAvailable = n;
    }

    await ride.save();
    res.json(ride);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ================= DELETE RIDE =================
exports.deleteRide = async (req, res) => {
  try {
    const ride = await Ride.findOne({ _id: req.params.id, providerId: req.user.userId });
    if (!ride) return res.status(404).json({ message: 'Ride not found' });

    if (ride.status === 'in-progress') {
      return res.status(400).json({ message: 'A ride in progress cannot be deleted' });
    }
    const accepted = await Booking.countDocuments({ rideId: ride._id, status: 'accepted' });
    if (accepted > 0 && ride.status === 'active') {
      return res.status(400).json({ message: 'This ride has accepted passengers. Cancel it instead of deleting.' });
    }

    await Booking.deleteMany({ rideId: ride._id, status: { $in: ['pending', 'rejected', 'cancelled'] } });
    await ride.deleteOne();
    res.json({ message: 'Ride deleted' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ================= GET MY RIDES =================
exports.getMyRides = async (req, res) => {
  try {
    const userId = req.user?.userId || req.user?.id;
    const rides = await Ride.find({ providerId: userId }).sort({ createdAt: -1 });
    res.json(rides);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ================= SUBMIT CHECKLIST =================
exports.submitChecklist = async (req, res) => {
  try {
    const ride = await Ride.findOne({
      _id: req.params.rideId,
      providerId: req.user.userId
    });

    if (!ride) return res.status(404).json({ message: 'Ride not found' });

    const b = req.body || {};
    ride.preRideChecklist = {
      vehicleInspected: !!b.vehicleInspected,
      emergencyKitReady: !!b.emergencyKitReady,
      routeConfirmed: !!b.routeConfirmed,
      contactsNotified: !!b.contactsNotified,
      completedAt: new Date(),
    };
    await ride.save();

    res.json({ message: 'Checklist saved', ride });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// ================= PICKUP PASSENGER =================
exports.pickupPassenger = async (req, res) => {
  try {
    const ride = await Ride.findOne({
      _id: req.params.rideId,
      providerId: req.user.userId
    });

    if (!ride) return res.status(404).json({ message: 'Ride not found' });

    // FIXED: Check if pre-ride checklist is completed
    const preRide = ride.preRideChecklist || {};
    const allChecksDone = preRide.vehicleInspected && 
                          preRide.emergencyKitReady && 
                          preRide.routeConfirmed && 
                          preRide.contactsNotified;
    
    if (!allChecksDone) {
      return res.status(400).json({ 
        message: 'Pre-ride checklist not completed. Please complete all safety checks first.' 
      });
    }

    if (!['active', 'in-progress'].includes(ride.status)) {
      return res.status(400).json({ message: `Cannot pick up passengers: ride is ${ride.status}` });
    }

    ride.status = 'in-progress';
    ride.startedAt = ride.startedAt || new Date();
    ride.passengerPickedUpAt = new Date();
    await ride.save();

    // Get accepted bookings to notify passengers
    const acceptedBookings = await Booking.find({ 
      rideId: ride._id, 
      status: 'accepted' 
    }).populate('seekerId', 'name');

    // Send notifications to all accepted passengers
    for (const booking of acceptedBookings) {
      try {
        const passengerNotification = new Notification({
          userId: booking.seekerId._id,
          userType: 'seeker',
          type: 'PASSENGER_PICKED_UP',
          title: '🚗 Ride Has Started — Pickup Confirmed',
          body: `Your provider has picked you up! Travelling from ${ride.pickup?.address || 'pickup'} to ${ride.drop?.address || 'drop'}.`,
          data: {
            rideId: ride._id,
            bookingId: booking._id,
            pickup: ride.pickup,
            drop: ride.drop,
            date: ride.date,
            time: ride.time,
            pickedUpAt: ride.passengerPickedUpAt
          }
        });

        await passengerNotification.save();
      } catch (notifErr) {
        console.error('Failed to create passenger notification:', notifErr);
      }
    }

    // Emit socket event
    const io = req.app.get('io');
    if (io) {
      io.to(`ride-${ride._id}`).emit('passengerPickedUp', {
        rideId: ride._id,
        status: 'in-progress',
        pickedUpAt: ride.passengerPickedUpAt
      });
    }

    res.json({ message: 'Passenger picked up', ride });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// ================= DROP PASSENGER =================
exports.dropPassenger = async (req, res) => {
  try {
    const ride = await Ride.findOne({
      _id: req.params.rideId,
      providerId: req.user.userId
    });

    if (!ride) return res.status(404).json({ message: 'Ride not found' });

    // Only allow drop if ride is in-progress
    if (ride.status !== 'in-progress') {
      return res.status(400).json({ message: 'Ride is not in progress' });
    }

    ride.status = 'completed';
    ride.passengerDroppedAt = new Date();
    ride.completedAt = new Date();
    await ride.save();

    // Get accepted bookings to notify passengers
    const acceptedBookings = await Booking.find({ 
      rideId: ride._id, 
      status: 'accepted' 
    }).populate('seekerId', 'name');

    // Send notifications to all accepted passengers
    for (const booking of acceptedBookings) {
      try {
        const passengerNotification = new Notification({
          userId: booking.seekerId._id,
          userType: 'seeker',
          type: 'PASSENGER_DROPPED',
          title: '📍 You Have Been Dropped Off',
          body: `Successfully reached ${ride.drop?.address || 'destination'} from ${ride.pickup?.address || 'pickup'} on ${new Date(ride.date).toLocaleDateString('en-IN')}.`,
          data: {
            rideId: ride._id,
            bookingId: booking._id,
            pickup: ride.pickup,
            drop: ride.drop,
            date: ride.date,
            time: ride.time,
            droppedAt: ride.passengerDroppedAt,
            completedAt: ride.completedAt
          }
        });

        await passengerNotification.save();
      } catch (notifErr) {
        console.error('Failed to create drop notification:', notifErr);
      }
    }

    // Update provider stats
    const user = await User.findById(req.user.userId);
    if (user) {
      user.totalRides = (user.totalRides || 0) + 1;
      await user.save();
    }

    res.json({ message: 'Passenger dropped', ride });
  } catch (err) {
    res.status(500).json({ message: err.message });
  }
};

// ================= START RIDE =================
exports.startRide = async (req, res) => {
  try {
    const { rideId } = req.params;
    const ride = await Ride.findOne({ _id: rideId, providerId: req.user.userId });

    if (!ride) return res.status(404).json({ message: 'Ride not found' });
    
    if (ride.status !== 'active') {
      return res.status(400).json({ message: 'Ride cannot be started' });
    }

    // FIXED: Check if pre-ride checklist is completed
    const preRide = ride.preRideChecklist || {};
    const allChecksDone = preRide.vehicleInspected && 
                          preRide.emergencyKitReady && 
                          preRide.routeConfirmed && 
                          preRide.contactsNotified;
    
    if (!allChecksDone) {
      return res.status(400).json({ 
        message: 'Pre-ride checklist not completed. Please complete all safety checks first.' 
      });
    }

    ride.status = 'in-progress';
    ride.startedAt = new Date();
    await ride.save();

    const io = req.app.get('io');
    if (io) {
      io.to(`ride-${rideId}`).emit('rideStarted', {
        rideId,
        status: 'in-progress',
        startedAt: ride.startedAt
      });
    }

    res.json({ message: 'Ride started successfully', ride });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
}; 

// ================= COMPLETE RIDE =================
exports.completeRide = async (req, res) => {
  try {
    const { rideId } = req.params;
    const ride = await Ride.findOne({ _id: rideId, providerId: req.user.userId });

    if (!ride) return res.status(404).json({ message: 'Ride not found' });
    if (ride.status !== 'in-progress') {
      return res.status(400).json({ message: 'Ride is not in progress' });
    }

    ride.status = 'completed';
    ride.completedAt = new Date();
    await ride.save();

    const user = await User.findById(req.user.userId);
    if (user) {
      user.totalRides = (user.totalRides || 0) + 1;
      await user.save();
    }

    const io = req.app.get('io');
    if (io) {
      io.to(`ride-${rideId}`).emit('rideCompleted', {
        rideId,
        status: 'completed',
        completedAt: ride.completedAt
      });
    }

    res.json({ message: 'Ride completed', ride });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ================= CANCEL RIDE =================
exports.cancelRide = async (req, res) => {
  try {
    const { rideId } = req.params;
    const { reason } = req.body;

    const ride = await Ride.findOne({ _id: rideId, providerId: req.user.userId });
    if (!ride) return res.status(404).json({ message: 'Ride not found' });

    if (ride.status === 'completed' || ride.status === 'cancelled') {
      return res.status(400).json({ message: 'Ride already finished' });
    }

    ride.status = 'cancelled';
    ride.cancelledAt = new Date();
    ride.cancelReason = reason;
    await ride.save();

    // Cancel all pending/accepted bookings
    const Booking = require('../bookings/bookings.model');
    await Booking.updateMany(
      { rideId: ride._id, status: { $in: ['pending', 'accepted'] } },
      { status: 'cancelled' }
    );

    // FIXED: Emit socket event to notify all connected clients
    const io = req.app.get('io');
    if (io) {
      io.to(`ride-${rideId}`).emit('rideCancelled', { 
        rideId, 
        status: 'cancelled', 
        reason,
        cancelledAt: ride.cancelledAt,
        cancelledBy: 'provider'
      });
      
      console.log(`Emitted rideCancelled event to ride-${rideId}`);
    }

    res.json({ message: 'Ride cancelled', ride });
  } catch (error) {
    console.error('Cancel ride error:', error);
    res.status(500).json({ message: error.message });
  }
};

// ================= GET RIDE STATUS =================
exports.getRideStatus = async (req, res) => {
  try {
    const { rideId } = req.params;
    const ride = await Ride.findById(rideId).populate('providerId', 'name phone rating');

    if (!ride) return res.status(404).json({ message: 'Ride not found' });

    if (!(await canViewRide(req, ride))) {
      return res.status(403).json({ message: 'You are not part of this ride' });
    }
    const bookings = await Booking.find({ rideId }).populate('seekerId', 'name phone rating');

    res.json({
      ride,
      participants: {
        provider: ride.providerId,
        seekers: bookings.filter(b => b.status === 'accepted').map(b => b.seekerId)
      },
      bookings: bookings.map(b => ({
        id: b._id,
        status: b.status,
        seeker: b.seekerId,
        createdAt: b.createdAt
      }))
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ================= NO MATCH SUGGEST =================
exports.noMatchSuggest = async (req, res) => {
  try {
    if (req.query.date !== undefined && isNaN(new Date(req.query.date).getTime())) {
      return res.status(400).json({ message: 'Invalid date' });
    }
    // FIXED: Return properly formatted suggestions with unique rides only
    const { lat, lng } = req.query;
    
    let rides = [];
    
    if (lat && lng) {
      // Find rides near the seeker's location (even if not exact match)
      rides = await Ride.find({ 
        status: 'active',
        seatsAvailable: { $gt: 0 },
        ...collegeScope(req),
        pickup: {
          $near: {
            $geometry: {
              type: 'Point',
              coordinates: [parseFloat(lng), parseFloat(lat)]
            },
            $maxDistance: 50000 // 50km - wider search for suggestions
          }
        }
      })
      .populate('providerId', 'name rating')
      .limit(3);
    } else {
      // Fallback: return any active rides
      rides = await Ride.find({ status: 'active', seatsAvailable: { $gt: 0 }, ...collegeScope(req) })
        .populate('providerId', 'name rating')
        .limit(3)
        .sort({ createdAt: -1 });
    }
    
    // Remove duplicates by pickup+drop+date combination
    const uniqueRides = rides.filter((ride, index, self) => 
      index === self.findIndex(r => 
        r.pickup?.address === ride.pickup?.address &&
        r.drop?.address === ride.drop?.address &&
        r.date?.toISOString() === ride.date?.toISOString()
      )
    );

    res.json(uniqueRides); // Return array directly, not wrapped in object
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ================= GET RECURRING INSTANCES =================
exports.getRecurringInstances = async (req, res) => {
  try {
    const { rideId } = req.params;

    if (!mongoose.isValidObjectId(rideId)) return res.status(400).json({ message: 'Invalid ride id' });
    const rides = await Ride.find({
      $or: [
        { parentRideId: rideId },
        { recurringGroupId: rideId }
      ],
      ...collegeScope(req)
    }).sort({ date: 1 });

    res.json(rides);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ================= FIND NEARBY/RELATED RIDES (for suggestions) =================
exports.findNearbyRides = async (req, res) => {
  try {
    if (req.query.date !== undefined && isNaN(new Date(req.query.date).getTime())) {
      return res.status(400).json({ message: 'Invalid date' });
    }
    const { 
      lat, 
      lng, 
      originalDistance = 5000, 
      date,
      expandDistance = true,
      expandDate = true 
    } = req.query;

    if (!lat || !lng) {
      return res.status(400).json({ message: 'Latitude and longitude required' });
    }

    const latitude = parseFloat(lat);
    const longitude = parseFloat(lng);
    const originalDate = date ? new Date(date) : null;

    const results = {
      exactMatches: [],
      expandedDistance: [],
      expandedDate: [],
      message: ''
    };

    // 1. Find exact matches (original criteria)
    const exactQuery = {
      status: 'active',
      seatsAvailable: { $gt: 0 },
      ...collegeScope(req)
    };

    if (originalDate) {
      const nextDay = new Date(originalDate);
      nextDay.setDate(nextDay.getDate() + 1);
      exactQuery.date = { $gte: originalDate, $lt: nextDay };
    }

    results.exactMatches = await Ride.find({
      ...exactQuery,
      pickup: {
        $near: {
          $geometry: { type: 'Point', coordinates: [longitude, latitude] },
          $maxDistance: parseInt(originalDistance)
        }
      }
    }).populate('providerId', 'name rating');

    // 2. If few/no exact matches, expand distance (up to 25km)
    if (results.exactMatches.length < 3 && expandDistance === 'true') {
      const expandedQuery = { ...exactQuery };
      
      // Remove date filter if expanding date too
      if (expandDate !== 'true' && originalDate) {
        const nextDay = new Date(originalDate);
        nextDay.setDate(nextDay.getDate() + 1);
        expandedQuery.date = { $gte: originalDate, $lt: nextDay };
      }

      const expandedRides = await Ride.find({
        ...expandedQuery,
        pickup: {
          $near: {
            $geometry: { type: 'Point', coordinates: [longitude, latitude] },
            $maxDistance: 25000 // 25km expanded search
          }
        }
      }).populate('providerId', 'name rating');

      // Filter out exact matches to avoid duplicates
      const exactIds = results.exactMatches.map(r => r._id.toString());
      results.expandedDistance = expandedRides.filter(r => 
        !exactIds.includes(r._id.toString()) &&
        r.pickup.coordinates // Ensure coordinates exist
      ).slice(0, 5); // Limit to 5 suggestions

      // Calculate actual distance for each
      results.expandedDistance = results.expandedDistance.map(ride => {
        const dist = calculateDistance(
          latitude, longitude,
          ride.pickup.coordinates[1], ride.pickup.coordinates[0]
        );
        return { ...ride.toObject(), actualDistance: Math.round(dist / 100) / 10 }; // km with 1 decimal
      });
    }

    // 3. If still few, expand date range (±2 days)
    if ((results.exactMatches.length + results.expandedDistance.length) < 3 && expandDate === 'true' && originalDate) {
      const startDate = new Date(originalDate);
      startDate.setDate(startDate.getDate() - 2);
      const endDate = new Date(originalDate);
      endDate.setDate(endDate.getDate() + 3); // +3 to include day after

      const dateExpandedQuery = {
        status: 'active',
        seatsAvailable: { $gt: 0 },
        ...collegeScope(req),
        date: { $gte: startDate, $lt: endDate }
      };

      const dateRides = await Ride.find({
        ...dateExpandedQuery,
        pickup: {
          $near: {
            $geometry: { type: 'Point', coordinates: [longitude, latitude] },
            $maxDistance: parseInt(originalDistance) // Keep original distance for date expansion
          }
        }
      }).populate('providerId', 'name rating');

      // Filter out duplicates
      const existingIds = [
        ...results.exactMatches.map(r => r._id.toString()),
        ...results.expandedDistance.map(r => r._id.toString())
      ];
      
      results.expandedDate = dateRides.filter(r => 
        !existingIds.includes(r._id.toString())
      ).slice(0, 5).map(ride => ({
        ...ride.toObject(),
        daysFromTarget: Math.round((new Date(ride.date) - originalDate) / (1000 * 60 * 60 * 24))
      }));
    }

    // Generate helpful message
    const totalFound = results.exactMatches.length + results.expandedDistance.length + results.expandedDate.length;
    
    if (totalFound === 0) {
      results.message = 'No rides found nearby. Try increasing your search radius or selecting a different date.';
    } else if (results.exactMatches.length > 0) {
      results.message = `Found ${results.exactMatches.length} exact matches.`;
    } else if (results.expandedDistance.length > 0 || results.expandedDate.length > 0) {
      results.message = `No exact matches, but found ${totalFound} nearby options.`;
    }

    res.json(results);
  } catch (error) {
    console.error('Find nearby rides error:', error);
    res.status(500).json({ message: error.message });
  }
};

// Helper: Calculate distance between two points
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