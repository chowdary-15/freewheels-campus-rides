// backend/notifications/notifications.routes.js
const express = require('express');
const router = express.Router();
require('../middleware/idParams')(router);
const auth = require('../middleware/auth');
const Notification = require('./notifications.model');

// Get my notifications
router.get('/my', auth, async (req, res) => {
  try {
    const unreadOnly = req.query.unreadOnly;
    const limit = Math.min(100, Math.max(1, parseInt(req.query.limit) || 20));
    
    const query = { userId: req.user.userId };
    if (unreadOnly === 'true') {
      query.readAt = null;
    }
    
    const notifications = await Notification.find(query)
      .sort({ createdAt: -1 })
      .limit(limit);
    
    const unreadCount = await Notification.countDocuments({
      userId: req.user.userId,
      readAt: null
    });
    
    res.json({
      notifications,
      unreadCount
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// Mark as read
router.put('/:id/read', auth, async (req, res) => {
  try {
    if (!require('mongoose').isValidObjectId(req.params.id)) {
      return res.status(400).json({ message: 'Invalid notification id' });
    }
    const notification = await Notification.findOneAndUpdate(
      { _id: req.params.id, userId: req.user.userId },
      { readAt: new Date() },
      { new: true }
    );
    
    if (!notification) {
      return res.status(404).json({ message: 'Notification not found' });
    }
    
    res.json(notification);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// Mark all as read
router.put('/read-all', auth, async (req, res) => {
  try {
    await Notification.updateMany(
      { userId: req.user.userId, readAt: null },
      { readAt: new Date() }
    );
    res.json({ message: 'All notifications marked as read' });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

// Get unread count (for badge)
router.get('/unread-count', auth, async (req, res) => {
  try {
    const count = await Notification.countDocuments({
      userId: req.user.userId,
      readAt: null
    });
    res.json({ unreadCount: count });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
});

module.exports = router;