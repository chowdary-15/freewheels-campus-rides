const Rating = require('./ratings.model');
const User = require('../users/users.model');
const Notification = require('../notifications/notifications.model');

const mongoose = require('mongoose');
const Ride = require('../rides/rides.model');
const Booking = require('../bookings/bookings.model');

exports.addRating = async (req, res) => {
  try {
    const { rideId, reviewedUser, comment } = req.body || {};
    const rating = Number(req.body?.rating);
    const reviewer = req.user.userId;

    if (!rideId || !mongoose.isValidObjectId(rideId)) {
      return res.status(400).json({ message: 'A valid rideId is required to submit a ride rating' });
    }
    if (!reviewedUser || !mongoose.isValidObjectId(reviewedUser)) {
      return res.status(400).json({ message: 'reviewedUser is required' });
    }
    if (String(reviewer) === String(reviewedUser)) {
      return res.status(400).json({ message: 'You cannot rate yourself' });
    }
    if (!Number.isFinite(rating) || rating < 1 || rating > 5) {
      return res.status(400).json({ message: 'Rating must be between 1 and 5' });
    }
    if (comment !== undefined && typeof comment !== 'string') {
      return res.status(400).json({ message: 'Comment must be text' });
    }

    // Only completed rides can be rated, and only by people who took part in them.
    const ride = await Ride.findById(rideId).select('providerId status');
    if (!ride) return res.status(404).json({ message: 'Ride not found' });
    if (ride.status !== 'completed') {
      return res.status(400).json({ message: 'You can rate a ride only after it is completed' });
    }

    const providerId = String(ride.providerId);
    const acceptedSeekers = (await Booking.find({ rideId, status: 'accepted' }).select('seekerId'))
      .map((b) => String(b.seekerId));

    const reviewerIsProvider = String(reviewer) === providerId;
    const reviewerIsSeeker = acceptedSeekers.includes(String(reviewer));
    if (!reviewerIsProvider && !reviewerIsSeeker) {
      return res.status(403).json({ message: 'Only people who took part in this ride can rate it' });
    }
    // Seekers rate the provider; the provider rates one of the accepted passengers.
    const validTarget = reviewerIsProvider
      ? acceptedSeekers.includes(String(reviewedUser))
      : String(reviewedUser) === providerId;
    if (!validTarget) {
      return res.status(400).json({ message: 'You can only rate someone you shared this ride with' });
    }

    const user = await User.findById(reviewedUser).select('_id');
    if (!user) return res.status(404).json({ message: 'User not found' });

    const existing = await Rating.findOne({ rideId, reviewer, reviewedUser });
    if (existing) {
      return res.status(409).json({ message: 'You have already rated this person for this ride' });
    }

    const newRating = new Rating({
      rideId,
      reviewer,
      reviewedUser,
      rating,
      comment: comment?.trim() || undefined,
    });
    await newRating.save();

    // Recompute the aggregate from the source of truth (no drift, race-safe, works on any MongoDB-compatible DB).
    const all = await Rating.find({ reviewedUser }).select('rating').lean();
    if (all.length) {
      const avg = Number((all.reduce((sum, r) => sum + r.rating, 0) / all.length).toFixed(2));
      await User.updateOne({ _id: reviewedUser }, { $set: { rating: avg, averageRating: avg, totalRatings: all.length } });
    }

    const populated = await Rating.findById(newRating._id).populate('reviewer', 'name');

    // Notify provider/reviewed user about new rating
    try {
      await Notification.create({
        userId: reviewedUser,
        userType: reviewerIsProvider ? 'seeker' : 'provider',
        type: 'rating_received',
        title: '⭐ New rating received',
        body: `${populated?.reviewer?.name || 'A user'} rated you ${rating}/5 for a shared ride.`,
        data: {
          rideId,
          ratingId: populated?._id,
          rating,
          reviewerId: reviewer,
        },
        channels: ['in_app'],
        priority: 'normal',
      });
    } catch (notifErr) {
      console.error('⚠ Failed to create rating notification:', notifErr.message);
    }

    res.status(201).json({
      message: 'Rating added successfully',
      rating: populated,
    });

  } catch (error) {
    if (error.code === 11000) {
      return res.status(409).json({ message: 'You have already rated this person for this ride' });
    }
    console.error('❌ addRating error:', error.message);
    res.status(500).json({ message: error.message, error: error.message });
  }
};

exports.getUserRatings = async (req, res) => {
  try {
    const ratings = await Rating.find({ reviewedUser: req.params.userId })
      .populate('reviewer', 'name college')
      .populate('reviewedUser', 'name')
      .sort({ createdAt: -1 });

    res.status(200).json(ratings);

  } catch (error) {
    console.error('getUserRatings error:', error);
    res.status(500).json({ error: error.message });
  }
};

exports.getRatingsByReviewer = async (req, res) => {
  try {
    const ratings = await Rating.find({ reviewer: req.params.userId })
      .populate('reviewer', 'name college')
      .populate('reviewedUser', 'name')
      .sort({ createdAt: -1 });

    res.status(200).json(ratings);
  } catch (error) {
    console.error('getRatingsByReviewer error:', error);
    res.status(500).json({ error: error.message });
  }
};

exports.getRideRatings = async (req, res) => {
  try {
    const ratings = await Rating.find({ rideId: req.params.rideId })
      .populate('reviewer', 'name college')
      .populate('reviewedUser', 'name')
      .sort({ createdAt: -1 });

    res.status(200).json(ratings);
  } catch (error) {
    console.error('getRideRatings error:', error);
    res.status(500).json({ error: error.message });
  }
};