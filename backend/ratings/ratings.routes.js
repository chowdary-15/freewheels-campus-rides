const express = require('express');
const router = express.Router();
require('../middleware/idParams')(router);
const ratingsController = require('./ratings.controller');
const auth = require('../middleware/auth');

// All rating endpoints require a signed-in user.
router.use(auth);

router.post('/add', ratingsController.addRating);
router.get('/ride/:rideId', ratingsController.getRideRatings);
router.get('/reviewer/:userId', ratingsController.getRatingsByReviewer);
router.get('/:userId', ratingsController.getUserRatings);

module.exports = router;
