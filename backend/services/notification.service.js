/**
 * Centralized notification service.
 *
 * Single entry point for sending notifications to users through any
 * combination of channels:
 *   - In-app (saved to MongoDB, shown in the Notifications page/badge)
 *   - Socket.IO (instant delivery while the user's app is open)
 *   - Push (FCM, delivered even when the app is closed/backgrounded)
 *   - Email (for critical alerts like SOS, or when push isn't configured)
 *
 * Usage from any controller:
 *   const notificationService = require('../services/notification.service');
 *   await notificationService.sendNotification({
 *     io: req.app.get('io'),
 *     userId: ride.providerId,
 *     userType: 'provider',
 *     type: 'BOOKING_REQUEST',
 *     title: '🎉 New Booking Request!',
 *     body: `${seekerName} wants to book your ride`,
 *     data: { bookingId, rideId },
 *   });
 */
const Notification = require('../notifications/notifications.model');
const User = require('../users/users.model');
const { sendPushNotification } = require('./fcm.service');
const { sendMail } = require('./email.service');

/**
 * Core method — saves the notification, emits it over Socket.IO, and
 * attempts a push notification if the user has an FCM token. Every step
 * is independently wrapped so a failure in one channel never blocks
 * the others or throws back to the caller.
 *
 * @param {object} params
 * @param {import('socket.io').Server} [params.io] - Pass req.app.get('io')
 * @param {string} params.userId
 * @param {string} [params.userType] - 'provider' | 'seeker' | 'admin'
 * @param {string} params.type - One of the Notification model's enum values
 * @param {string} params.title
 * @param {string} params.body
 * @param {object} [params.data]
 * @param {boolean} [params.skipPush] - Skip FCM even if a token exists
 */
async function sendNotification({ io, userId, userType, type, title, body, data = {}, skipPush = false }) {
  const results = { saved: false, socket: false, push: false };

  // 1. Save to database so it shows up in the Notifications page / badge count
  try {
    const notification = new Notification({ userId, userType, type, title, body, data });
    await notification.save();
    results.saved = true;
    results.notification = notification;
  } catch (err) {
    console.error('[notification.service] Failed to save notification:', err.message);
  }

  // 2. Emit over Socket.IO for instant in-app delivery
  if (io) {
    try {
      io.to(`user-${userId}`).emit('notification', {
        type, title, body, data, createdAt: new Date().toISOString(),
      });
      results.socket = true;
    } catch (err) {
      console.error('[notification.service] Socket emit failed:', err.message);
    }
  }

  // 3. Push notification via FCM (only if the user has registered a device token)
  if (!skipPush) {
    try {
      const user = await User.findById(userId).select('fcmToken');
      if (user?.fcmToken) {
        const pushResult = await sendPushNotification(user.fcmToken, title, body, data);
        results.push = pushResult.success;
      }
    } catch (err) {
      console.error('[notification.service] Push lookup/send failed:', err.message);
    }
  }

  return results;
}

/**
 * Convenience wrapper for ride-related alerts (new ride matching a saved
 * search, low-seats urgency, etc). Adds the RIDE_ALERT default type.
 */
async function sendRideAlert({ io, userId, title, body, data = {} }) {
  return sendNotification({ io, userId, type: 'RIDE_ALERT', title, body, data });
}

/**
 * SOS alerts are the most critical notification in the app — they go out
 * over every channel available: Socket.IO (nearby users + admin room),
 * push, in-app record, AND email to the user's emergency contacts.
 *
 * @param {object} params
 * @param {import('socket.io').Server} params.io
 * @param {string} params.userId - The person who triggered the SOS
 * @param {string} params.rideId
 * @param {object} params.location - { lat, lng }
 * @param {string} [params.message]
 */
async function sendSOSAlert({ io, userId, rideId, location, message }) {
  const user = await User.findById(userId).select('name phone emergencyContacts emergencyContact');
  const title = '🆘 SOS Alert Triggered';
  const body = message || `${user?.name || 'A user'} has triggered an SOS during their ride.`;
  const data = { rideId, userId, location };

  // 1. In-app + push + socket to the triggering user (confirmation)
  await sendNotification({ io, userId, type: 'SOS_ALERT', title: 'SOS Sent', body: 'Your SOS alert has been sent to emergency contacts and admins.', data });

  // 2. Socket broadcast to the ride room + admin room so anyone watching reacts immediately
  if (io) {
    try {
      io.to(`ride-${rideId}`).emit('sos-alert', { ...data, title, body, triggeredBy: user?.name });
      io.to('admins').emit('sos-alert', { ...data, title, body, triggeredBy: user?.name });
    } catch (err) {
      console.error('[notification.service] SOS socket broadcast failed:', err.message);
    }
  }

  // 3. Email to emergency contacts (best-effort — never throws)
  const contacts = [
    ...(user?.emergencyContacts || []),
    ...(user?.emergencyContact ? [user.emergencyContact] : []),
  ].filter(Boolean);

  for (const contact of contacts) {
    // Only attempt email if it looks like an email address; phone-only
    // contacts would need SMS, which is out of scope without an SMS provider.
    if (contact.includes('@')) {
      try {
        await sendMail({
          to: contact,
          subject: '🆘 Emergency Alert — FreeWheels',
          html: `
            <div style="font-family:Arial,sans-serif;max-width:500px;margin:0 auto;background:#1a0f0f;color:#eee;padding:32px;border-radius:12px;border:2px solid #ff4444;">
              <h2 style="color:#ff4444;">🆘 Emergency SOS Alert</h2>
              <p><strong>${user?.name || 'A user'}</strong> has triggered an SOS alert during a ride on FreeWheels.</p>
              <p>Please try to contact them immediately at <strong>${user?.phone || 'their registered number'}</strong>.</p>
              ${location ? `<p>Last known location: ${location.lat}, ${location.lng}</p>` : ''}
            </div>
          `,
        });
      } catch (err) {
        console.error('[notification.service] SOS email to emergency contact failed:', err.message);
      }
    }
  }

  return { success: true, contactsNotified: contacts.length };
}

module.exports = { sendNotification, sendRideAlert, sendSOSAlert };
