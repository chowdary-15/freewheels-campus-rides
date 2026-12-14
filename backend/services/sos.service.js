/**
 * SOS service — handles everything that needs to happen when a ride
 * participant triggers an emergency alert:
 *   1. Notify the triggering user (confirmation)
 *   2. Notify other ride participants over Socket.IO
 *   3. Notify admins (Socket.IO room + a saved in-app Notification per admin)
 *   4. Email the user's emergency contacts
 *
 * All of this is delegated to notification.service.js's sendSOSAlert,
 * which already fans out across Socket.IO / push / email safely (each
 * channel is independently try/caught). This file adds the "notify all
 * admins" step and nearby-user notification, which are SOS-specific.
 */
const User = require('../users/users.model');
const { sendSOSAlert, sendNotification } = require('./notification.service');

/**
 * Full SOS broadcast pipeline. Call this from sos.controller.js after
 * the SOS document has been saved.
 *
 * @param {object} params
 * @param {import('socket.io').Server} params.io
 * @param {string} params.userId - person who triggered the SOS
 * @param {string} params.rideId
 * @param {object} params.location
 * @param {string} [params.type]
 * @param {string} [params.description]
 */
async function broadcastSOS({ io, userId, rideId, location, type, description }) {
  // 1–3: confirmation to user, ride-room broadcast, admin-room broadcast, emergency contact emails
  const result = await sendSOSAlert({
    io,
    userId,
    rideId,
    location,
    message: description,
  });

  // 4. Also save an in-app Notification for every admin so it shows in
  // their Notifications page even if they weren't connected via Socket.IO
  // at the moment the alert fired.
  try {
    const admins = await User.find({ role: 'admin' }).select('_id');
    await Promise.all(
      admins.map((admin) =>
        sendNotification({
          io,
          userId: admin._id,
          userType: 'admin',
          type: 'SOS_ALERT',
          title: '🆘 SOS Alert — Action Required',
          body: description || 'A user has triggered an emergency SOS during a ride.',
          data: { rideId, triggeredByUserId: userId, location, sosType: type },
          skipPush: false,
        })
      )
    );
  } catch (err) {
    console.error('[sos.service] Failed to notify admins:', err.message);
  }

  return result;
}

module.exports = { broadcastSOS };
