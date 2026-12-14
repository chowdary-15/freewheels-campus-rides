const User = require('../users/users.model');
const Notification = require('../notifications/notifications.model');
const {
  validateImage, storeDocument, loadDocument, documentPaths, publicUser,
} = require('../config/kycStorage');

const VEHICLE_RE = /^[A-Z]{2}[0-9]{1,2}[A-Z]{1,3}[0-9]{4}$/;
const DOC_TYPES = ['aadhar', 'collegeIdCard', 'drivingLicense', 'selfie', 'vehiclePhoto'];

// ── Submit KYC (providers: aadhar + licence + college ID + vehicle no.; seekers: aadhar + college ID) ──
exports.submitKyc = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId);
    if (!user) return res.status(404).json({ message: 'User not found' });

    const b = req.body || {};
    const { aadharUrl, drivingLicenseUrl, collegeIdCardUrl, selfieUrl } = b;
    const isProvider = ['provider', 'both'].includes(user.role);

    const checks = [
      ['Aadhar', aadharUrl, true],
      ['College ID', collegeIdCardUrl, true],
      ['Driving Licence', drivingLicenseUrl, isProvider],
      ['Selfie', selfieUrl, false],
    ];
    for (const [label, value, required] of checks) {
      if (!value) {
        if (required) return res.status(400).json({ message: `${label} document is required` });
        continue;
      }
      const err = validateImage(value);
      if (err) return res.status(400).json({ message: `${label} ${err}` });
    }

    let vehicleNumber = null;
    if (isProvider) {
      vehicleNumber = String(b.vehicleNumber || '').toUpperCase().replace(/\s+/g, '');
      if (!vehicleNumber) return res.status(400).json({ message: 'Vehicle registration number is required for providers' });
      if (!VEHICLE_RE.test(vehicleNumber)) {
        return res.status(400).json({ message: 'Enter a valid vehicle number (e.g. KA01AB1234)' });
      }
    }

    if (user.kycStatus === 'pending' && user.kycSubmittedAt) {
      return res.status(400).json({ message: 'Your KYC is already under review' });
    }

    const id = String(user._id);
    user.kycDocuments = {
      aadhar: await storeDocument(aadharUrl, id, 'aadhar'),
      collegeIdCard: await storeDocument(collegeIdCardUrl, id, 'collegeIdCard'),
      drivingLicense: isProvider ? await storeDocument(drivingLicenseUrl, id, 'drivingLicense') : null,
      selfie: selfieUrl ? await storeDocument(selfieUrl, id, 'selfie') : null,
      vehiclePhoto: user.kycDocuments?.vehiclePhoto || null,
      vehicleNumber,
    };
    user.kycStatus = 'pending';
    user.kycSubmittedAt = new Date();
    user.kycRemarks = '';
    await user.save();

    res.json({
      message: 'KYC submitted successfully. Waiting for admin approval.',
      kycStatus: user.kycStatus,
      documents: documentPaths(user),
    });
  } catch (error) {
    console.error('KYC submit error:', error.message);
    res.status(500).json({ message: error.message });
  }
};

// ── Own KYC status ────────────────────────────────────────────────
exports.getKycStatus = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId)
      .select('kycStatus kycDocuments role kycSubmittedAt kycVerifiedAt kycRemarks');
    if (!user) return res.status(404).json({ message: 'User not found' });
    res.json({
      role: user.role,
      kycStatus: user.kycStatus,
      documents: documentPaths(user),
      submittedAt: user.kycSubmittedAt,
      verifiedAt: user.kycVerifiedAt,
      remarks: user.kycRemarks || '',
    });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ── Admin: pending KYC list (no document payloads, just authenticated paths) ──
exports.getPendingKyc = async (req, res) => {
  try {
    const pending = await User.find({ kycStatus: 'pending' })
      .select('name email role college kycStatus kycDocuments kycSubmittedAt')
      .sort({ kycSubmittedAt: 1 })
      .limit(200);
    res.json(pending.map(publicUser));
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ── Admin: approve / reject ───────────────────────────────────────
exports.reviewKyc = async (req, res) => {
  try {
    const { userId, status, remarks } = req.body || {};
    if (!['approved', 'rejected'].includes(status)) {
      return res.status(400).json({ message: 'Invalid status' });
    }
    if (typeof userId !== 'string') return res.status(400).json({ message: 'userId is required' });

    const user = await User.findById(userId);
    if (!user) return res.status(404).json({ message: 'User not found' });

    user.kycStatus = status;
    user.kycRemarks = typeof remarks === 'string' ? remarks.slice(0, 500) : '';
    user.kycVerifiedAt = new Date();
    await user.save();

    await Notification.create({
      userId: user._id,
      userType: 'system',
      type: status === 'approved' ? 'KYC_APPROVED' : 'KYC_REJECTED',
      title: status === 'approved' ? '✅ KYC approved' : '❌ KYC rejected',
      body: status === 'approved'
        ? 'Your documents were verified. You can now use all features.'
        : `Your documents were rejected${user.kycRemarks ? `: ${user.kycRemarks}` : '.'} Please resubmit.`,
    }).catch(() => {});

    res.json({ message: `KYC ${status}`, user: { id: user._id, name: user.name, kycStatus: user.kycStatus } });
  } catch (error) {
    res.status(500).json({ message: error.message });
  }
};

// ── Serve one document: the owner or an admin only ────────────────
exports.getDocumentImage = async (req, res) => {
  try {
    const { userId, docType } = req.params;
    if (!DOC_TYPES.includes(docType)) return res.status(400).json({ message: 'Invalid document type' });

    const isOwner = String(req.user.userId) === String(userId);
    if (!isOwner && req.user.role !== 'admin') {
      return res.status(403).json({ message: 'Not authorized to view this document' });
    }

    const user = await User.findById(userId).select('kycDocuments');
    const stored = user?.kycDocuments?.[docType];
    if (!stored) return res.status(404).json({ message: 'Document not found' });

    const { buffer, contentType } = await loadDocument(stored);
    res.set({
      'Content-Type': contentType,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
      'Cross-Origin-Resource-Policy': 'cross-origin',
    });
    res.send(buffer);
  } catch (error) {
    console.error('Error serving document:', error.message);
    res.status(500).json({ message: 'Could not load document' });
  }
};
