const express = require('express');
const router = express.Router();
require('../middleware/idParams')(router);
const auth = require('../middleware/auth');
const controller = require('./sos.controller');

// Static routes first so they are never captured by /:sosId
router.post('/trigger', auth, controller.triggerSOS);
router.put('/contacts', auth, controller.updateEmergencyContacts);
router.get('/admin/all', auth, controller.getAllSOS);
router.get('/ride/:rideId/active', auth, controller.getActiveSOSForRide);

router.get('/:sosId', auth, controller.getSOS);
router.post('/:sosId/acknowledge', auth, controller.acknowledgeSOS);
router.post('/:sosId/resolve', auth, controller.resolveSOS);

module.exports = router;
