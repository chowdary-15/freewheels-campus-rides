// backend/bookings/bookings.controller.js - CORRECTED
const Booking = require('./bookings.model');
const Ride = require('../rides/rides.model');
const User = require('../users/users.model');
const mongoose = require('mongoose');
const Notification = require('../notifications/notifications.model');

// ================= REQUEST BOOKING (Seeker) =================
exports.requestBooking = async (req, res) => {
  try {
    const { rideId, seats } = req.body || {};
    const seekerId = req.user.userId;

    if (!rideId || !mongoose.isValidObjectId(rideId)) {
      return res.status(400).json({ message: 'A valid rideId is required' });
    }
    if (req.user.role === 'admin') {
      return res.status(403).json({ message: 'Admins cannot book rides' });
    }

    const found = await Ride.findById(rideId).select('providerId college status date time');
    if (!found) return res.status(404).json({ message: 'Ride not found' });

    if (String(found.providerId) === String(seekerId)) {
      return res.status(400).json({ message: 'You cannot book your own ride' });
    }
    // Rides are only bookable inside the same college.
    if (found.college && req.user.college && found.college !== req.user.college) {
      return res.status(404).json({ message: 'Ride not found' });
    }
    if (found.status !== 'active') {
      return res.status(400).json({ message: 'Ride is not active' });
    }

    const existingBooking = await Booking.findOne({ rideId, seekerId });
    if (existingBooking && existingBooking.status !== 'cancelled') {
      return res.status(400).json({ message: 'You already requested this ride' });
    }

    const requestedSeats = parseInt(seats) || 1;
    if (requestedSeats < 1 || requestedSeats > 6) {
      return res.status(400).json({ message: 'Invalid seat count' });
    }

    // Atomic seat reservation: two people can never take the last seat.
    const ride = await Ride.findOneAndUpdate(
      { _id: rideId, status: 'active', seatsAvailable: { $gte: requestedSeats } },
      { $inc: { seatsAvailable: -requestedSeats } },
      { new: true }
    ).populate('providerId', 'name');

    if (!ride) {
      return res.status(400).json({ message: 'Not enough seats available' });
    }

    let booking;
    try {
      if (existingBooking) {
        // Re-request after cancelling: atomically flip the cancelled booking back to pending (only one caller can win).
        booking = await Booking.findOneAndUpdate(
          { _id: existingBooking._id, status: 'cancelled' },
          { status: 'pending', seats: requestedSeats },
          { new: true }
        );
        if (!booking) throw Object.assign(new Error('duplicate'), { code: 11000 });
      } else {
        booking = await Booking.create({ rideId, seekerId, seats: requestedSeats, status: 'pending' });
      }
    } catch (createErr) {
      await Ride.updateOne({ _id: rideId }, { $inc: { seatsAvailable: requestedSeats } });   // give the seats back
      if (createErr.code === 11000) {
        return res.status(400).json({ message: 'You already requested this ride' });
      }
      throw createErr;
    }

    // ================= PROVIDER NOTIFICATION: New Booking Request =================
    try {
      const providerNotification = new Notification({
        userId: ride.providerId._id,
        userType: 'provider',
        type: 'BOOKING_REQUEST',
        title: '🎉 New Booking Request!',
        body: `${req.user.name || 'A seeker'} requested to book your ride from ${ride.pickup?.address || 'pickup'} to ${ride.drop?.address || 'drop'}`,
        data: {
          bookingId: booking._id,
          rideId: ride._id,
          seekerId: seekerId,
          seekerName: req.user.name,
          pickup: ride.pickup,
          drop: ride.drop,
          date: ride.date,
          time: ride.time
        },
        priority: 'high',
        channels: ['in_app', 'socket']
      });
      await providerNotification.save();

      // Real-time socket notification
      const io = req.app.get('io');
      if (io) {
        io.to(`provider-${ride.providerId._id}`).emit('new-booking', {
          notification: providerNotification.toObject(),
          booking: {
            _id: booking._id,
            seeker: {
              _id: seekerId,
              name: req.user.name
            },
            ride: {
              _id: ride._id,
              pickup: ride.pickup,
              drop: ride.drop,
              date: ride.date,
              time: ride.time
            },
            createdAt: booking.createdAt
          }
        });
      }
    } catch (notifError) {
      console.error('Provider notification error:', notifError);
      // Don't fail the booking if notification fails
    }

    // ================= SEEKER ALERT: Low Availability Notification =================
    // If seats remaining is 2 or less, notify other seekers with matching alerts
    if (ride.seatsAvailable <= 2 && ride.seatsAvailable > 0) {
      try {
        const Alert = require('../alerts/alerts.model');
        const dayStart = new Date(ride.date); dayStart.setHours(0, 0, 0, 0);
        const dayEnd = new Date(ride.date);   dayEnd.setHours(23, 59, 59, 999);
        
        // Find active alerts matching this ride's route
        const matchingAlerts = await Alert.find({
          isActive: true,
          userId: { $ne: seekerId }, // Don't notify the booker
          pickup: {
            $near: {
              $geometry: ride.pickup,
              $maxDistance: 10000 // 10km radius
            }
          },
          $or: [
            { date: null },
            { date: { $gte: dayStart, $lte: dayEnd } }
          ]
        }).populate('userId', 'name college');

        // Filter by drop distance
        const alertsToNotify = matchingAlerts.filter(alert => {
          if (!alert.userId) return false;
          if (ride.college && alert.userId.college && alert.userId.college !== ride.college) return false;
          if (!alert.drop || !alert.drop.coordinates || !ride.drop?.coordinates) return false;
          
          const R = 6371e3;
          const φ1 = ride.drop.coordinates[1] * Math.PI / 180;
          const φ2 = alert.drop.coordinates[1] * Math.PI / 180;
          const Δφ = (alert.drop.coordinates[1] - ride.drop.coordinates[1]) * Math.PI / 180;
          const Δλ = (alert.drop.coordinates[0] - ride.drop.coordinates[0]) * Math.PI / 180;
          const a = Math.sin(Δφ/2) * Math.sin(Δφ/2) +
                    Math.cos(φ1) * Math.cos(φ2) *
                    Math.sin(Δλ/2) * Math.sin(Δλ/2);
          const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
          const distance = R * c;
          
          return distance <= (alert.dropRadius || 5000);
        });

        // Create urgent notifications
        for (const alert of alertsToNotify) {
          const urgentNotification = new Notification({
            userId: alert.userId._id,
            userType: 'seeker',
            type: 'URGENT_AVAILABILITY',
            title: `🔥 Only ${ride.seatsAvailable} seat${ride.seatsAvailable > 1 ? 's' : ''} left!`,
            body: `Hurry! Ride from ${ride.pickup?.address || 'pickup'} to ${ride.drop?.address || 'drop'} on ${ride.date?.toDateString()} has only ${ride.seatsAvailable} seat${ride.seatsAvailable > 1 ? 's' : ''} remaining.`,
            data: {
              rideId: ride._id,
              remainingSeats: ride.seatsAvailable,
              pickup: ride.pickup,
              drop: ride.drop,
              date: ride.date,
              time: ride.time,
              urgency: 'critical'
            },
            priority: 'critical',
            channels: ['in_app', 'socket'],
            expiresAt: new Date(Date.now() + 3600000) // 1 hour
          });
          await urgentNotification.save();

          // Real-time notification
          const io = req.app.get('io');
          if (io) {
            io.to(`user-${alert.userId._id}`).emit('urgent-availability', {
              notification: urgentNotification.toObject(),
              ride: {
                _id: ride._id,
                pickup: ride.pickup,
                drop: ride.drop,
                date: ride.date,
                time: ride.time,
                seatsAvailable: ride.seatsAvailable,
                price: ride.costPerSeat
              }
            });
          }
        }

        console.log(`[URGENT] Sent ${alertsToNotify.length} low availability notifications`);
      } catch (alertError) {
        console.error('Low availability notification error:', alertError);
        // Don't fail the booking if alert notification fails
      }
    }

    res.status(201).json({
      message: 'Booking requested successfully',
      booking
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ================= RESPOND TO BOOKING (Provider) =================
exports.respondBooking = async (req, res) => {
  try {
    const { bookingId, status } = req.body || {};
    const providerId = req.user.userId;

    if (!['accepted', 'rejected'].includes(status)) {
      return res.status(400).json({ message: 'Invalid status. Use accepted or rejected' });
    }
    if (!bookingId || !mongoose.isValidObjectId(bookingId)) {
      return res.status(400).json({ message: 'A valid bookingId is required' });
    }

    const booking = await Booking.findById(bookingId).populate('rideId').populate('seekerId', 'name');
    if (!booking || !booking.rideId) {
      return res.status(404).json({ message: 'Booking not found' });
    }

    if (String(booking.rideId.providerId) !== String(providerId)) {
      return res.status(403).json({ message: 'Not authorized to respond to this booking' });
    }

    // Only a pending request can be answered. The status change itself is the atomic step, so if the
    // same request is answered twice at once only ONE call wins - and only the winner releases seats.
    const won = await Booking.findOneAndUpdate({ _id: booking._id, status: 'pending' }, { status }, { new: true });
    if (!won) {
      return res.status(400).json({ message: 'This booking has already been answered' });
    }
    booking.status = status;

    if (status === 'rejected') {
      await Ride.updateOne({ _id: booking.rideId._id }, { $inc: { seatsAvailable: booking.seats || 1 } });
    }

    // ================= SEEKER NOTIFICATION: Booking Response =================
    try {
      const seekerNotification = new Notification({
        userId: booking.seekerId._id,
        userType: 'seeker',
        type: status === 'accepted' ? 'BOOKING_CONFIRMED' : 'BOOKING_CANCELLED',
        title: status === 'accepted' ? '✅ Booking Accepted!' : '❌ Booking Declined',
        body: status === 'accepted' 
          ? `Your booking for ${booking.rideId.pickup?.name || 'pickup'} to ${booking.rideId.drop?.name || 'drop'} has been accepted by ${req.user.name || 'the provider'}.`
          : `Your booking request was declined. ${booking.rideId.seatsAvailable > 0 ? 'Seats are still available - try booking again.' : 'No seats available.'}`,
        data: {
          bookingId: booking._id,
          rideId: booking.rideId._id,
          status: status,
          pickup: booking.rideId.pickup,
          drop: booking.rideId.drop
        },
        priority: status === 'accepted' ? 'high' : 'normal',
        channels: ['in_app', 'socket']
      });
      await seekerNotification.save();

      // Real-time notification to seeker
      const io = req.app.get('io');
      if (io) {
        io.to(`user-${booking.seekerId._id}`).emit('booking-response', {
          notification: seekerNotification.toObject(),
          booking: {
            _id: booking._id,
            status: status,
            ride: {
              _id: booking.rideId._id,
              pickup: booking.rideId.pickup,
              drop: booking.rideId.drop
            }
          }
        });
      }
    } catch (notifError) {
      console.error('Seeker notification error:', notifError);
    }

    res.json({
      message: `Booking ${status}`,
      booking
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ================= GET MY BOOKINGS (Seeker) =================
exports.getMyBookings = async (req, res) => {
  try {
    const bookings = await Booking.find({ seekerId: req.user.userId })
      .populate('rideId', 'pickup drop date time costPerSeat status')
      .sort({ createdAt: -1 });

    res.json(bookings);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ================= GET RIDE REQUESTS (Provider) =================
exports.getRideRequests = async (req, res) => {
  try {
    const providerId = req.user.userId;

    // Get all rides by this provider
    const rides = await Ride.find({ providerId });
    const rideIds = rides.map(r => r._id);

    // Get all pending bookings for these rides
    const bookings = await Booking.find({ 
      rideId: { $in: rideIds },
      status: 'pending'
    })
    .populate('rideId', 'pickup drop date time')
    .populate('seekerId', 'name phone rating')
    .sort({ createdAt: -1 });

    res.json(bookings);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ================= GET BOOKINGS FOR SPECIFIC RIDE =================
exports.getBookingsForRide = async (req, res) => {
  try {
    const { rideId } = req.params;
    const providerId = req.user.userId;
    if (!mongoose.isValidObjectId(rideId)) return res.status(400).json({ message: 'Invalid ride id' });

    // Verify provider owns this ride
    const ride = await Ride.findById(rideId);
    if (!ride) {
      return res.status(404).json({ message: 'Ride not found' });
    }
    if (ride.providerId.toString() !== providerId) {
      return res.status(403).json({ message: 'Not authorized' });
    }

    const bookings = await Booking.find({ rideId })
      .populate('seekerId', 'name phone rating college')
      .sort({ createdAt: -1 });

    res.json(bookings);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ================= CANCEL BOOKING (Seeker) =================
exports.cancelBooking = async (req, res) => {
  try {
    const id = req.params.id || req.body?.bookingId;
    if (!id || !mongoose.isValidObjectId(id)) {
      return res.status(400).json({ message: 'A valid booking id is required' });
    }

    const booking = await Booking.findOne({ _id: id, seekerId: req.user.userId }).populate('rideId');
    if (!booking || !booking.rideId) return res.status(404).json({ message: 'Booking not found' });

    if (!['pending', 'accepted'].includes(booking.status)) {
      return res.status(400).json({ message: `This booking is already ${booking.status}` });
    }
    if (['in-progress', 'completed'].includes(booking.rideId.status)) {
      return res.status(400).json({ message: 'This ride has already started' });
    }

    const cancelled = await Booking.findOneAndUpdate(
      { _id: booking._id, status: { $in: ['pending', 'accepted'] } },
      { status: 'cancelled' },
      { new: true }
    );
    if (!cancelled) return res.status(400).json({ message: 'This booking is already cancelled' });
    booking.status = 'cancelled';

    if (booking.rideId.status === 'active') {
      await Ride.updateOne({ _id: booking.rideId._id }, { $inc: { seatsAvailable: booking.seats || 1 } });
    }

    try {
      await Notification.create({
        userId: booking.rideId.providerId,
        userType: 'provider',
        type: 'BOOKING_CANCELLED',
        title: 'Booking cancelled',
        body: `${req.user.name || 'A passenger'} cancelled their booking on your ride.`,
        data: { bookingId: booking._id, rideId: booking.rideId._id },
      });
      const io = req.app.get('io');
      if (io) io.to(`provider-${booking.rideId.providerId}`).emit('booking-cancelled', { bookingId: booking._id, rideId: booking.rideId._id });
    } catch (e) {
      console.error('Cancel booking notification error:', e.message);
    }

    res.json({ message: 'Booking cancelled', booking });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
