const Incident = require('./incidents.model');
const { canAccessRide } = require('../middleware/rideAccess');
const SEVERITIES = ['Low', 'Medium', 'High', 'Critical'];

exports.reportIncident = async (req, res) => {
  try {
    const { rideId, type, subject, description, severity } = req.body || {};
    if (!rideId || !type || !description) {
      return res.status(400).json({ message: 'rideId, type and description are required' });
    }
    if (![rideId, type, description].every((v) => typeof v === 'string') ||
        (subject !== undefined && typeof subject !== 'string') ||
        (severity !== undefined && typeof severity !== 'string')) {
      return res.status(400).json({ message: 'Invalid field types' });
    }
    if (description.length > 2000 || type.length > 60 || (subject || '').length > 150) {
      return res.status(400).json({ message: 'One of the fields is too long' });
    }
    if (severity && !SEVERITIES.includes(severity)) {
      return res.status(400).json({ message: `Severity must be one of ${SEVERITIES.join(', ')}` });
    }
    // Only people who took part in the ride (or admins) can report on it.
    if (!(await canAccessRide(req.user, rideId))) {
      return res.status(403).json({ message: 'You can only report incidents for rides you are part of' });
    }

    const incident = await Incident.create({
      rideId,
      reportedBy: req.user.userId,
      type: type.trim(),
      subject: (subject || '').trim(),
      description: description.trim(),
      severity: severity || 'Medium',
    });
    res.status(201).json({ message: 'Incident reported', incident });
  } catch (err) { res.status(500).json({ message: err.message }); }
};

// Add evidence (reporter only; capped)
exports.addEvidence = async (req, res) => {
  try {
    const evidence = req.body?.evidence;
    if (!Array.isArray(evidence) || evidence.length === 0 || evidence.length > 5 ||
        !evidence.every((e) => typeof e === 'string' && e.length > 0 && e.length <= 2_000_000)) {
      return res.status(400).json({ message: 'Provide 1-5 evidence items (text or image data), each under 2 MB' });
    }
    const incident = await Incident.findOne({ _id: req.params.id, reportedBy: req.user.userId });
    if (!incident) return res.status(404).json({ message: 'Incident not found' });
    if (['resolved', 'exported_to_authorities'].includes(incident.status)) {
      return res.status(400).json({ message: 'This incident is closed' });
    }
    if (incident.evidence.length + evidence.length > 10) {
      return res.status(400).json({ message: 'Too many evidence items on this incident' });
    }
    incident.evidence.push(...evidence);
    await incident.save();
    res.json({ message: 'Evidence added', incident });
  } catch (err) { res.status(500).json({ message: err.message }); }
};

exports.getMyIncidents = async (req, res) => {
  try {
    const incidents = await Incident.find({ reportedBy: req.user.userId })
      .populate('rideId', 'date time pickup drop')
      .sort({ createdAt: -1 });
    res.json(incidents);
  } catch (err) { res.status(500).json({ message: err.message }); }
};

exports.getAllIncidents = async (req, res) => {
  try {
    const incidents = await Incident.find()
      .populate({
        path: 'rideId',
        select: 'date time pickup drop status costPerSeat seatsAvailable providerId',
        populate: { path: 'providerId', select: 'name email phone college role' }
      })
      .populate('reportedBy', 'name email phone college role')
      .sort({ createdAt: -1 });
    res.json(incidents);
  } catch (err) { res.status(500).json({ message: err.message }); }
};

exports.exportIncident = async (req, res) => {
  try {
    const incident = await Incident.findById(req.params.id)
      .populate('rideId')
      .populate('reportedBy', 'name email phone');
    if (!incident) return res.status(404).json({ message: 'Incident not found' });
    incident.status    = 'exported_to_authorities';
    incident.exportedAt= new Date();
    incident.exportRef = `CR-${incident._id.toString().slice(-8).toUpperCase()}-${Date.now()}`;
    await incident.save();
    res.json({ message: 'Incident exported', exportRef: incident.exportRef, incident });
  } catch (err) { res.status(500).json({ message: err.message }); }
};

exports.updateStatus = async (req, res) => {
  try {
    const { status } = req.body;
    const allowed = ['open','under_review','resolved','exported_to_authorities'];
    if (!allowed.includes(status)) return res.status(400).json({ message: 'Invalid status' });

    // Find incident first to check current status
    const existing = await Incident.findById(req.params.id);
    if (!existing) return res.status(404).json({ message: 'Incident not found' });

    // Lock: once resolved or exported, status cannot be changed back
    const locked = ['resolved', 'exported_to_authorities'];
    if (locked.includes(existing.status)) {
      return res.status(403).json({
        message: `Incident is already ${existing.status.replace(/_/g,' ')} and cannot be modified. If the issue persists, the user must file a new incident report.`
      });
    }

    const incident = await Incident.findByIdAndUpdate(
      req.params.id,
      { status, ...(status === 'resolved' ? { resolvedAt: new Date() } : {}) },
      { new: true }
    );
    res.json(incident);
  } catch (err) { res.status(500).json({ message: err.message }); }
};
