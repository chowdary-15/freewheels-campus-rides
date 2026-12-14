const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    userType: { type: String, enum: ['seeker', 'provider', 'admin', 'system'], default: 'system' },

    // e.g. BOOKING_REQUEST, PASSENGER_PICKED_UP, alert_match, rating_received ...
    type: { type: String, required: true, trim: true },
    title: { type: String, required: true, trim: true },

    // Controllers use either `body` or `message`; both are stored and returned.
    body: { type: String, default: '' },
    message: { type: String, default: '' },

    data: { type: mongoose.Schema.Types.Mixed, default: {} },

    priority: { type: String, enum: ['low', 'normal', 'high', 'critical'], default: 'normal' },
    channels: { type: [String], default: ['in_app'] },

    readAt: { type: Date, default: null },
    expiresAt: { type: Date, default: null },
  },
  { timestamps: true }
);

notificationSchema.index({ userId: 1, readAt: 1, createdAt: -1 });
// Documents with an expiresAt are removed automatically by MongoDB once it passes.
notificationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// Push every new notification to the user's personal socket room (best effort).
notificationSchema.post('save', function (doc) {
  try {
    const io = global.io;
    if (io && doc.userId) {
      io.to(`user-${doc.userId}`).emit('app-notification', {
        id: doc._id, type: doc.type, title: doc.title, body: doc.body || doc.message || '',
      });
    }
  } catch (_) { /* never let a push failure break a request */ }
});

module.exports = mongoose.models.Notification || mongoose.model('Notification', notificationSchema);
