const express = require('express');
const router = express.Router();
require('../middleware/idParams')(router);
const auth = require('../middleware/auth');
const requireAdmin = require('../middleware/requireAdmin');
const kycController = require('./kyc.controller');

router.post('/submit', auth, kycController.submitKyc);
router.get('/status', auth, kycController.getKycStatus);

// Owner or admin only (the controller checks which)
router.get('/document/:userId/:docType', auth, kycController.getDocumentImage);

router.get('/admin/pending', auth, requireAdmin, kycController.getPendingKyc);
router.post('/admin/review', auth, requireAdmin, kycController.reviewKyc);

module.exports = router;
