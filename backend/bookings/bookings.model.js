// backend/bookings/bookings.model.js - CORRECTED
const mongoose = require('mongoose');

const bookingSchema = new mongoose.Schema({
  rideId: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'Ride', 
    required: true 
  },
  seekerId: { 
    type: mongoose.Schema.Types.ObjectId, 
    ref: 'User', 
    required: true 
  },
  seats: { type: Number, required: true, min: 1 },
  // FIXED: Added 'cancelled' to enum
  status: { 
    type: String, 
    enum: ['pending', 'accepted', 'rejected', 'cancelled'], 
    default: 'pending' 
  }
}, { timestamps: true });

// One booking document per person per ride, enforced by the database, so two simultaneous requests
// ("double click") can never create duplicates. A cancelled booking is re-activated instead of duplicated.
// NOTE: if old data already contains duplicates, remove them before this index can be built.
bookingSchema.index({ rideId: 1, seekerId: 1 }, { unique: true });

module.exports = mongoose.model('Booking', bookingSchema);