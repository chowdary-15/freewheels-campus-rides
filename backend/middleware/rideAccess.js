// Shared "is this user part of this ride?" check used by REST routes and Socket.IO.
const mongoose = require('mongoose');
const Ride = require('../rides/rides.model');
const Booking = require('../bookings/bookings.model');

const sameCollege = (a, b) => !a || !b || String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

// user: { id | userId, role, college }
async function canAccessRide(user, rideId) {
  if (!rideId || !mongoose.isValidObjectId(rideId)) return false;
  if (user.role === 'admin') return true;
  const uid = String(user.id || user.userId);
  const ride = await Ride.findById(rideId).select('providerId college');
  if (!ride) return false;
  if (!sameCollege(ride.college, user.college)) return false;
  if (String(ride.providerId) === uid) return true;
  return !!(await Booking.exists({ rideId, seekerId: uid, status: { $in: ['pending', 'accepted'] } }));
}

module.exports = { canAccessRide, sameCollege };
