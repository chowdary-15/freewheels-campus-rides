const express = require('express');
const router = express.Router();
require('../middleware/idParams')(router);
const auth = require('../middleware/auth');
const geocoder = require('./geocoder');

router.get('/search', auth, async (req, res) => {
  try {
    const q = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 120) : '';
    if (q.length < 2) return res.json([]);
    res.json(await geocoder.search(q));
  } catch (error) {
    console.error('Location search error:', error.message);
    res.status(500).json({ message: 'Location search failed' });
  }
});

router.get('/reverse', auth, async (req, res) => {
  const lat = Number(req.query.lat);
  const lng = Number(req.query.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
    return res.status(400).json({ message: 'Valid lat and lng are required' });
  }
  try {
    const name = await geocoder.reverse(lat, lng);
    res.json({ display_name: name, label: name });
  } catch (err) {
    res.json({ display_name: geocoder.coordsText(lat, lng), label: geocoder.coordsText(lat, lng) });
  }
});

module.exports = router;
