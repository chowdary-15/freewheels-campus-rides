/**
 * FCM (Firebase Cloud Messaging) push notification service.
 *
 * Safe by design: if Firebase isn't configured (no service account key),
 * every method here resolves to `{ success: false, skipped: true }`
 * instead of throwing, so the rest of the notification pipeline
 * (Socket.IO + email + in-app notification record) keeps working.
 */
const { initializeFirebase } = require('../config/firebase');

const firebaseAdmin = initializeFirebase();

/**
 * Send a single push notification to one device token.
 *
 * @param {string} token - The recipient's FCM device token (User.fcmToken)
 * @param {string} title
 * @param {string} body
 * @param {object} [data] - Extra key/value data delivered to the client app
 * @returns {Promise<{success: boolean, skipped?: boolean, error?: string}>}
 */
async function sendPushNotification(token, title, body, data = {}) {
  if (!firebaseAdmin) {
    return { success: false, skipped: true, reason: 'Firebase not configured' };
  }
  if (!token) {
    return { success: false, skipped: true, reason: 'No FCM token for this user' };
  }

  try {
    // FCM data payload values must all be strings
    const stringData = Object.fromEntries(
      Object.entries(data).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])
    );

    await firebaseAdmin.messaging().send({
      token,
      notification: { title, body },
      data: stringData,
      android: { priority: 'high' },
      apns: { payload: { aps: { sound: 'default' } } },
    });

    return { success: true };
  } catch (err) {
    console.error('FCM send error:', err.message);
    return { success: false, error: err.message };
  }
}

/**
 * Send the same push notification to multiple device tokens at once.
 *
 * @param {string[]} tokens
 * @param {string} title
 * @param {string} body
 * @param {object} [data]
 */
async function sendMulticastPush(tokens, title, body, data = {}) {
  const validTokens = (tokens || []).filter(Boolean);
  if (!firebaseAdmin) {
    return { success: false, skipped: true, reason: 'Firebase not configured' };
  }
  if (!validTokens.length) {
    return { success: false, skipped: true, reason: 'No valid FCM tokens' };
  }

  try {
    const stringData = Object.fromEntries(
      Object.entries(data).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)])
    );

    const response = await firebaseAdmin.messaging().sendEachForMulticast({
      tokens: validTokens,
      notification: { title, body },
      data: stringData,
    });

    return { success: true, successCount: response.successCount, failureCount: response.failureCount };
  } catch (err) {
    console.error('FCM multicast error:', err.message);
    return { success: false, error: err.message };
  }
}

module.exports = { sendPushNotification, sendMulticastPush };
