require('dotenv').config({ quiet: true });
// Old rides were created before rides were scoped to a college, so they have no `college`
// and would be invisible in search. This copies each ride's provider college onto the ride.
// Usage: node scripts/backfill-ride-college.js
const mongoose = require('mongoose');
const Ride = require('../rides/rides.model');
const User = require('../users/users.model');

(async () => {
  try {
    await mongoose.connect(process.env.MONGODB_URI || 'mongodb://localhost:27017/freewheels');
    const rides = await Ride.find({ $or: [{ college: { $exists: false } }, { college: null }, { college: '' }] }).select('providerId');
    console.log(`Rides without a college: ${rides.length}`);

    let fixed = 0, skipped = 0;
    for (const ride of rides) {
      const provider = await User.findById(ride.providerId).select('college');
      if (provider?.college) {
        await Ride.updateOne({ _id: ride._id }, { $set: { college: provider.college } });
        fixed++;
      } else {
        skipped++;
      }
    }
    console.log(`Updated ${fixed} rides. Skipped ${skipped} (provider missing or has no college).`);
    process.exit(0);
  } catch (e) {
    console.error('Error:', e.message);
    process.exit(1);
  }
})();
