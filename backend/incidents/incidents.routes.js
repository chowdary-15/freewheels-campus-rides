const express = require('express');
const router = express.Router();
require('../middleware/idParams')(router);
const auth = require('../middleware/auth');
const requireAdmin = require('../middleware/requireAdmin');
const controller = require('./incidents.controller');

router.post('/report', auth, controller.reportIncident);
router.post('/:id/evidence', auth, controller.addEvidence);
router.get('/my', auth, controller.getMyIncidents);
router.get('/all', auth, requireAdmin, controller.getAllIncidents);
router.post('/:id/export', auth, requireAdmin, controller.exportIncident);
router.put('/:id/status', auth, requireAdmin, controller.updateStatus);

module.exports = router;
