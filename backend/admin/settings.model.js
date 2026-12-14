const mongoose = require('mongoose');

// Persistent key/value platform settings (previously held in memory and lost on restart).
const settingSchema = new mongoose.Schema({
  key: { type: String, required: true, unique: true, trim: true, maxlength: 100 },
  value: { type: mongoose.Schema.Types.Mixed },
}, { timestamps: true });

module.exports = mongoose.models.Setting || mongoose.model('Setting', settingSchema);
