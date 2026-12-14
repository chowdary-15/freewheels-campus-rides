const mongoose = require('mongoose');
const Tracking = require('./tracking.model');
const Ride = require('../rides/rides.model');
const Booking = require('../bookings/bookings.model');

const MAX_POINTS = 500; // keep the stored trail bounded

const validLat = (n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 90;
const validLng = (n) => typeof n === 'number' && Number.isFinite(n) && Math.abs(n) <= 180;

async function canView(req, ride) {
  if (req.user.role === 'admin') return true;
  if (String(ride.providerId) === String(req.user.userId)) return true;
  return !!(await Booking.exists({ rideId: ride._id, seekerId: req.user.userId, status: 'accepted' }));
}

// UPDATE LOCATION (provider of the ride only)
const updateLocation = async (req, res) => {
  try {
    const { rideId } = req.body || {};
    const latitude = Number(req.body?.latitude ?? req.body?.lat);
    const longitude = Number(req.body?.longitude ?? req.body?.lng);
    const providerId = req.user.userId;

    if (!rideId || !mongoose.isValidObjectId(rideId)) {
      return res.status(400).json({ error: 'A valid rideId is required', message: 'A valid rideId is required' });
    }
    if (!validLat(latitude) || !validLng(longitude)) {
      return res.status(400).json({ error: 'Valid latitude and longitude are required', message: 'Valid latitude and longitude are required' });
    }

    const ride = await Ride.findById(rideId);
    if (!ride) return res.status(404).json({ error: 'Ride not found', message: 'Ride not found' });

    // Ownership is checked BEFORE anything is created.
    if (String(ride.providerId) !== String(providerId)) {
      return res.status(403).json({ error: 'Not authorized to update this ride', message: 'Not authorized to update this ride' });
    }
    if (ride.status !== 'in-progress') {
      return res.status(400).json({ error: 'Ride has not started yet', message: 'Ride has not started yet' });
    }

    let tracking = await Tracking.findOne({ rideId });
    if (!tracking) {
      tracking = new Tracking({ rideId, providerId, locations: [], status: 'active' });
    } else if (tracking.status === 'completed') {
      tracking.locations = [];
      tracking.status = 'active';
    }

    tracking.locations.push({ lat: latitude, lng: longitude, time: new Date() });
    if (tracking.locations.length > MAX_POINTS) {
      tracking.locations = tracking.locations.slice(-MAX_POINTS);
    }
    await tracking.save();

    const io = req.app.get('io');
    if (io) {
      io.to(`ride-${rideId}`).emit('locationUpdate', {
        rideId, latitude, longitude, time: new Date().toISOString(), status: tracking.status,
      });
    }

    res.json({ success: true, locationsCount: tracking.locations.length });
  } catch (error) {
    console.error('Update location error:', error.message);
    res.status(500).json({ error: error.message, message: error.message });
  }
};

// GET TRACKING (provider, accepted passengers, admin)
const getTracking = async (req, res) => {
  try {
    const { rideId } = req.params;
    if (!mongoose.isValidObjectId(rideId)) return res.status(400).json({ error: 'Invalid ride id', message: 'Invalid ride id' });

    const ride = await Ride.findById(rideId).select('status providerId');
    if (!ride) return res.status(404).json({ error: 'Ride not found', message: 'Ride not found' });
    if (!(await canView(req, ride))) {
      return res.status(403).json({ error: 'Not authorized', message: 'Not authorized' });
    }

    const tracking = await Tracking.findOne({ rideId }).populate('providerId', 'name phone rating');
    if (!tracking) return res.status(404).json({ error: 'Tracking not found', message: 'Tracking not found' });

    res.json({ ...tracking.toObject(), rideStatus: ride.status });
  } catch (error) {
    console.error('Get tracking error:', error.message);
    res.status(500).json({ error: error.message, message: error.message });
  }
};

// END TRACKING (provider)
const endRide = async (req, res) => {
  try {
    const { rideId } = req.body || {};
    if (!rideId || !mongoose.isValidObjectId(rideId)) {
      return res.status(400).json({ error: 'A valid rideId is required', message: 'A valid rideId is required' });
    }

    const tracking = await Tracking.findOne({ rideId, providerId: req.user.userId });
    if (!tracking) return res.status(404).json({ error: 'Tracking not found', message: 'Tracking not found' });

    tracking.status = 'completed';
    await tracking.save();

    const io = req.app.get('io');
    if (io) io.to(`ride-${rideId}`).emit('rideEnded', { rideId: tracking.rideId });

    res.json({ message: 'Tracking ended' });
  } catch (error) {
    console.error('End tracking error:', error.message);
    res.status(500).json({ error: error.message, message: error.message });
  }
};

module.exports = { updateLocation, getTracking, endRide };
