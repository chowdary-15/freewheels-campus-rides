const mongoose = require('mongoose');

const userSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  phone: { type: String, required: true },
  password: { type: String, required: true, select: false },
  role: {
    type: String,
    enum: ['provider', 'seeker', 'both', 'admin'],
    required: true
  },
  college: {
    type: String,
    required: function () { return this.role !== 'admin'; }
  },
  
  // Existing fields...
  suspended: { type: Boolean, default: false },
  
  // NEW: Block user fields
  blocked: {
    type: Boolean,
    default: false
  },
  blockReason: {
    type: String,
    default: ''
  },
  blockedAt: {
    type: Date
  },
  blockedBy: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'User'
  },

  // KYC fields...
  kycStatus: {
    type: String,
    enum: ['pending', 'approved', 'rejected', 'not_submitted', 'not_required'],
    default: 'not_submitted'
  },
  kycDocuments: {
    aadhar: String,
    drivingLicense: String,
    collegeIdCard: String,
    selfie: String,
    vehiclePhoto: String,
    vehicleNumber: String,
    vehicleType: String,
  },
  kycSubmittedAt: { type: Date },
  kycVerifiedAt: { type: Date },
  kycRemarks: { type: String },
  
  emergencyContact: { type: String, default: '' },

  // Reputation (kept in sync by the ratings controller / ride completion)
  rating: { type: Number, default: 0 },
  averageRating: { type: Number, default: 0 },
  totalRatings: { type: Number, default: 0 },
  totalRides: { type: Number, default: 0 },

  // Password reset (token is stored hashed)
  resetPasswordToken: { type: String, select: false },
  resetPasswordExpire: { type: Date, select: false },
  passwordChangedAt: { type: Date },   // tokens issued before this are rejected
}, { timestamps: true });

module.exports = mongoose.model('User', userSchema);