require('dotenv').config({ quiet: true });
// Moves legacy KYC documents (base64 data URLs, or old PUBLIC Cloudinary URLs) to
// private/authenticated Cloudinary storage. Stored values become "cld:<public_id>".
// Usage: node scripts/migrateKyc.js     (requires CLOUDINARY_* env vars)
const mongoose = require('mongoose');
const User = require('../users/users.model');
const { storeDocument, cloudinaryConfigured } = require('../config/kycStorage');

const FIELDS = ['aadhar', 'collegeIdCard', 'drivingLicense', 'selfie', 'vehiclePhoto'];

(async () => {
  try {
    if (!cloudinaryConfigured()) {
      console.error('❌ CLOUDINARY_CLOUD_NAME / CLOUDINARY_API_KEY / CLOUDINARY_API_SECRET are not set.');
      process.exit(1);
    }
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/freewheels');
    const users = await User.find({ 'kycDocuments.aadhar': { $exists: true } });
    console.log(`Found ${users.length} users with KYC documents`);

    let migrated = 0;
    for (const user of users) {
      let changed = false;
      for (const field of FIELDS) {
        const value = user.kycDocuments?.[field];
        if (value && value.startsWith('data:image')) {
          try {
            user.kycDocuments[field] = await storeDocument(value, String(user._id), field);
            changed = true;
            migrated++;
            console.log(`✔ ${user.email} ${field}`);
          } catch (e) {
            console.error(`❌ ${user.email} ${field}: ${e.message}`);
          }
        } else if (value && /^https?:\/\//.test(value)) {
          console.warn(`⚠ ${user.email} ${field} is a public URL - re-upload it manually or ask the user to resubmit KYC.`);
        }
      }
      if (changed) await user.save();
    }
    console.log(`Done. Migrated ${migrated} documents.`);
    process.exit(0);
  } catch (e) {
    console.error('Error:', e.message);
    process.exit(1);
  }
})();
