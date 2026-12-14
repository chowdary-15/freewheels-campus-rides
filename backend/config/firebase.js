/**
 * Firebase Admin SDK setup for FCM (Firebase Cloud Messaging) push
 * notifications.
 *
 * Setup:
 *   1. Go to https://console.firebase.google.com → your project →
 *      Project Settings → Service Accounts → Generate New Private Key.
 *   2. Either:
 *        a) Save the downloaded JSON as backend/config/firebase-service-account.json
 *           (already gitignored — never commit this file), OR
 *        b) Paste its contents as a single-line JSON string into the
 *           FIREBASE_SERVICE_ACCOUNT env var.
 *
 * If neither is configured, Firebase is left uninitialized and
 * fcm.service.js falls back to a safe no-op so the rest of the app
 * (Socket.IO + email notifications) keeps working without crashing.
 */
const admin = require('firebase-admin');

let initialized = false;

function initializeFirebase() {
  if (initialized) return admin;

  try {
    let credential;

    if (process.env.FIREBASE_SERVICE_ACCOUNT) {
      // Service account JSON provided directly as an env var (recommended for hosting platforms)
      const serviceAccount = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
      credential = admin.credential.cert(serviceAccount);
    } else {
      // Fall back to a local file (gitignored)
      const path = require('path');
      const fs = require('fs');
      const localPath = path.join(__dirname, 'firebase-service-account.json');
      if (fs.existsSync(localPath)) {
        credential = admin.credential.cert(require(localPath));
      }
    }

    if (!credential) {
      console.log('ℹ️  Firebase not configured (no FIREBASE_SERVICE_ACCOUNT or local key file) — push notifications disabled, Socket.IO + email still active.');
      return null;
    }

    admin.initializeApp({ credential });
    initialized = true;
    console.log('✅ Firebase Admin SDK initialized — push notifications enabled');
    return admin;
  } catch (err) {
    console.error('⚠️  Firebase initialization failed:', err.message);
    return null;
  }
}

module.exports = { admin, initializeFirebase };
