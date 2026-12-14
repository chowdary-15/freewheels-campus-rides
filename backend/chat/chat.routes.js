const express = require('express');
const router = express.Router();
require('../middleware/idParams')(router);
const mongoose = require('mongoose');
const auth = require('../middleware/auth');
const Chat = require('./chat.model');
const { canAccessRide } = require('../middleware/rideAccess');

// Chat history: only people who are part of the ride (or admins).
router.get('/:rideId', auth, async (req, res) => {
  try {
    const { rideId } = req.params;
    if (!mongoose.isValidObjectId(rideId)) return res.status(400).json({ message: 'Invalid ride id' });
    if (!(await canAccessRide(req.user, rideId))) {
      return res.status(403).json({ message: 'You are not part of this ride' });
    }

    const messages = await Chat.find({ rideId })
      .populate('sender', 'name')
      .sort({ createdAt: 1 })
      .limit(500);

    res.json(messages);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;
