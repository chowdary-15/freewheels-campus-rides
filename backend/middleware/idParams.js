// Rejects malformed ObjectIds in URL parameters with a clean 400 before any controller runs
// (otherwise Mongoose throws a CastError that surfaces as a 500).
const mongoose = require('mongoose');

const ID_PARAMS = ['id', 'rideId', 'userId', 'sosId', 'bookingId', 'alertId', 'postId', 'incidentId'];

module.exports = (router) => {
  ID_PARAMS.forEach((name) => {
    router.param(name, (req, res, next, value) => {
      if (mongoose.isValidObjectId(value) && String(value).length === 24) return next();
      return res.status(400).json({ message: 'Invalid id' });
    });
  });
  return router;
};
