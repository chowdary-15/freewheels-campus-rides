const User = require('./users.model');

// Only these fields may be changed by the user themself. Everything else
// (role, kycStatus, blocked, suspended, college, email ...) is off limits.
const EDITABLE = ['name', 'phone', 'emergencyContact'];

exports.getProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId);
    if (!user) return res.status(404).json({ message: 'User not found' });
    res.json(user);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

exports.updateProfile = async (req, res) => {
  try {
    const updates = {};
    for (const key of EDITABLE) {
      if (req.body?.[key] !== undefined) {
        if (typeof req.body[key] !== 'string') {
          return res.status(400).json({ message: `${key} must be text` });
        }
        updates[key] = req.body[key].trim();
      }
    }
    if (updates.name !== undefined && !updates.name) return res.status(400).json({ message: 'Name cannot be empty' });
    if (updates.phone !== undefined && !updates.phone) return res.status(400).json({ message: 'Phone cannot be empty' });

    await User.updateOne({ _id: req.user.userId }, { $set: updates });
    const user = await User.findById(req.user.userId);
    if (!user) return res.status(404).json({ message: 'User not found' });
    res.json(user);
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};
