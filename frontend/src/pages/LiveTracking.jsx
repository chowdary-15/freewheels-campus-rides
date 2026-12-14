import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useAuth } from '../context/AuthContext.jsx';
import * as api from '../services/api.js';
import './LiveTracking.css';

const SHARE_INTERVAL_MS = 8000;
const mapsLink = (lat, lng) => `https://maps.google.com/?q=${lat},${lng}`;
const isPhone = (v) => /^[+\d][\d\s-]{6,}$/.test((v || '').trim());
const timeAgo = (iso) => {
  if (!iso) return '—';
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  return s < 60 ? `${s}s ago` : `${Math.round(s / 60)} min ago`;
};

// Real live tracking + SOS for an active ride.
// `rideId` is passed from My Bookings / Manage Requests; without it the page lists the user's live rides.
export default function LiveTracking({ navigate, rideId: initialRideId }) {
  const { user } = useAuth();
  const [rideId, setRideId] = useState(initialRideId || '');
  const [candidates, setCandidates] = useState([]);
  const [ride, setRide] = useState(null);
  const [isProvider, setIsProvider] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [position, setPosition] = useState(null);     // { latitude, longitude, time }
  const [sharing, setSharing] = useState(false);
  const [shareError, setShareError] = useState('');
  const [sos, setSos] = useState(null);               // active SOS document, if any
  const [sosBusy, setSosBusy] = useState(false);
  const [sosConfirm, setSosConfirm] = useState(false);
  const [sosResult, setSosResult] = useState(null);
  const [contact, setContact] = useState('');
  const [contactMsg, setContactMsg] = useState('');
  const [, tick] = useState(0);

  const watchRef = useRef(null);
  const lastSentRef = useRef(0);
  const socketRef = useRef(null);

  /* ── Load the user's live rides (when no ride was passed in) ─────── */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const profile = await api.getProfile().catch(() => null);
        if (!cancelled && profile) setContact(profile.emergencyContact || '');

        if (initialRideId) return;
        const found = [];
        if (user?.role === 'provider' || user?.role === 'both') {
          const mine = await api.getMyRides().catch(() => []);
          mine.filter((r) => ['active', 'in-progress'].includes(r.status))
              .forEach((r) => found.push({ id: r._id, role: 'provider', ride: r }));
        }
        if (user?.role !== 'provider') {
          const bookings = await api.getMyBookings().catch(() => []);
          bookings.filter((b) => b.status === 'accepted' && b.rideId && ['active', 'in-progress'].includes(b.rideId.status))
                  .forEach((b) => found.push({ id: b.rideId._id, role: 'seeker', ride: b.rideId }));
        }
        if (!cancelled) {
          setCandidates(found);
          if (found.length === 1) setRideId(found[0].id);
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [initialRideId, user?.role]);

  /* ── Load the selected ride, its tracking and any active SOS ─────── */
  const refresh = useCallback(async () => {
    if (!rideId) return;
    try {
      const status = await api.getRideStatus(rideId);
      setRide(status.ride);
      setIsProvider(String(status.ride.providerId?._id || status.ride.providerId) === String(user?._id || user?.id));
      setError('');
    } catch (e) {
      setError(e.message || 'Could not load this ride');
      return;
    }
    try {
      const t = await api.getTracking(rideId);
      const last = t.locations?.[t.locations.length - 1];
      if (last) setPosition({ latitude: last.lat, longitude: last.lng, time: last.time });
    } catch { /* no location yet */ }
    try {
      const a = await api.getActiveSOS(rideId);
      setSos(a.hasActiveSOS ? a.sos : null);
    } catch { /* ignore */ }
  }, [rideId, user]);

  useEffect(() => { setLoading(true); refresh().finally(() => setLoading(false)); }, [refresh]);

  /* ── Real-time events for the ride room ──────────────────────────── */
  useEffect(() => {
    if (!rideId) return undefined;
    const socket = api.connectSocket();
    socketRef.current = socket;
    socket.on('connect', () => socket.emit('join-ride', rideId));
    socket.on('locationUpdate', (d) => {
      if (String(d.rideId) === String(rideId)) setPosition({ latitude: d.latitude, longitude: d.longitude, time: d.time });
    });
    ['sosTriggered', 'sosAcknowledged', 'sosResolved', 'rideStarted', 'rideCompleted', 'rideCancelled', 'rideEnded']
      .forEach((ev) => socket.on(ev, refresh));
    return () => { socket.removeAllListeners(); socket.disconnect(); };
  }, [rideId, refresh]);

  // keep "x s ago" fresh and poll as a fallback to the socket
  useEffect(() => {
    const id = setInterval(() => tick((n) => n + 1), 5000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (!rideId || isProvider) return undefined;
    const id = setInterval(refresh, 15000);
    return () => clearInterval(id);
  }, [rideId, isProvider, refresh]);

  /* ── Provider: share live location ───────────────────────────────── */
  const stopSharing = useCallback(() => {
    if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
    watchRef.current = null;
    setSharing(false);
  }, []);

  const startSharing = () => {
    setShareError('');
    if (!navigator.geolocation) return setShareError('This device does not support location sharing.');
    if (ride?.status !== 'in-progress') return setShareError('Start the ride first - location is only shared during a trip.');

    watchRef.current = navigator.geolocation.watchPosition(
      async (pos) => {
        const { latitude, longitude } = pos.coords;
        setPosition({ latitude, longitude, time: new Date().toISOString() });
        const now = Date.now();
        if (now - lastSentRef.current < SHARE_INTERVAL_MS) return;
        lastSentRef.current = now;
        try { await api.postLocation(rideId, latitude, longitude); }
        catch (e) { setShareError(e.message); }
      },
      (err) => { setShareError(err.code === 1 ? 'Location permission was denied.' : 'Could not read your location.'); stopSharing(); },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 20000 }
    );
    setSharing(true);
  };
  useEffect(() => () => stopSharing(), [stopSharing]);

  /* ── SOS ─────────────────────────────────────────────────────────── */
  const getLocationOnce = () => new Promise((resolve) => {
    if (!navigator.geolocation) return resolve(null);
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null),
      { enableHighAccuracy: true, timeout: 6000, maximumAge: 10000 }
    );
  });

  const onSosPress = async () => {
    if (!sosConfirm) {            // first tap arms the button, second tap sends
      setSosConfirm(true);
      setTimeout(() => setSosConfirm(false), 5000);
      return;
    }
    setSosConfirm(false);
    setSosBusy(true);
    setError('');
    try {
      const loc = (await getLocationOnce()) || (position ? { lat: position.latitude, lng: position.longitude } : undefined);
      const res = await api.triggerSOS({ rideId, type: 'other', location: loc });
      setSosResult(res);
      setSos(res.sos);
    } catch (e) {
      setError(e.message || 'Could not send SOS. If you are in danger, call your local emergency number now.');
    } finally {
      setSosBusy(false);
    }
  };

  const resolveMySOS = async () => {
    try {
      await api.resolveSOS(sos._id, { isFalseAlarm: true, resolutionNotes: 'Marked safe by the user' });
      setSos(null);
      setSosResult(null);
    } catch (e) { setError(e.message); }
  };

  const saveContact = async () => {
    setContactMsg('');
    try {
      await api.saveEmergencyContact(contact.trim());
      setContactMsg('Saved ✓');
    } catch (e) { setContactMsg(e.message || 'Could not save'); }
  };

  /* ── Render ──────────────────────────────────────────────────────── */
  if (loading && !ride) return <div className="tracking-wrap"><p className="text-muted">Loading…</p></div>;

  if (!rideId) {
    return (
      <div className="tracking-wrap fade-up">
        <p className="eyebrow mb-8">Safety</p>
        <h1 className="heading mb-4" style={{ fontSize: 28 }}>Live Tracking &amp; SOS</h1>
        {candidates.length === 0 ? (
          <>
            <p className="text-muted mb-24 text-sm">
              You have no active ride right now. Tracking and SOS are available once you have an accepted booking
              {user?.role !== 'seeker' ? ' or a posted ride' : ''}.
            </p>
            <button className="btn btn-primary" onClick={() => navigate('dashboard')}>Back to Dashboard</button>
          </>
        ) : (
          <>
            <p className="text-muted mb-16 text-sm">Choose a ride:</p>
            {candidates.map((c) => (
              <button key={c.id + c.role} className="tracking-info-card" style={{ width: '100%', textAlign: 'left', marginBottom: 12, cursor: 'pointer' }}
                      onClick={() => setRideId(c.id)}>
                <div className="tracking-info-label">{c.role === 'provider' ? 'YOU ARE DRIVING' : 'YOU ARE A PASSENGER'}</div>
                <div className="tracking-info-value">{c.ride.pickup?.address || 'Pickup'} → {c.ride.drop?.address || 'Drop'}</div>
              </button>
            ))}
          </>
        )}
      </div>
    );
  }

  const providerName = ride?.providerId?.name;
  const rideLive = ride && ['active', 'in-progress'].includes(ride.status);
  const sosOpen = sos && ['active', 'acknowledged'].includes(sos.status);

  return (
    <div className="tracking-wrap fade-up">
      <p className="eyebrow mb-8">Safety</p>
      <h1 className="heading mb-4" style={{ fontSize: 28 }}>Live Tracking</h1>
      <p className="text-muted mb-32 text-sm">Real-time location sharing with emergency SOS</p>

      {error && <div className="alert alert-error mb-24">{error}</div>}

      {(sosResult || sosOpen) && (
        <div className="alert alert-error mb-24">
          <strong>🚨 SOS {sos?.status === 'acknowledged' ? 'acknowledged' : 'sent'}.</strong>{' '}
          {sosResult
            ? `Alerted ${sosResult.participantsNotified} ride participant(s) and ${sosResult.adminsNotified} admin(s).`
            : 'Help has been alerted.'}
          {sosResult && !sosResult.emergencyContactNotified && sosResult.emergencyContact && (
            <div className="mt-8">
              Please contact your emergency contact directly:{' '}
              {isPhone(sosResult.emergencyContact)
                ? <a href={`tel:${sosResult.emergencyContact.replace(/\s/g, '')}`}>{sosResult.emergencyContact}</a>
                : sosResult.emergencyContact}
            </div>
          )}
          <div className="mt-8"><small>In immediate danger? Call your local emergency number (India: 112).</small></div>
          {String(sos?.triggeredBy?.userId?._id || sos?.triggeredBy?.userId) === String(user?._id || user?.id) && (
            <button className="btn btn-outline mt-12" onClick={resolveMySOS}>I'm safe — close the alert</button>
          )}
        </div>
      )}

      {!rideLive && ride && (
        <div className="alert mb-24">This ride is {ride.status}. Tracking is only available during an active ride.</div>
      )}

      <div className="tracking-map-mock mb-24" style={{ padding: 24, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 8 }}>
        <div className="tracking-info-label">LAST KNOWN LOCATION</div>
        {position ? (
          <>
            <div className="tracking-info-value">{position.latitude.toFixed(5)}, {position.longitude.toFixed(5)}</div>
            <div className="text-muted text-sm">Updated {timeAgo(position.time)}</div>
            <a className="btn btn-outline" style={{ alignSelf: 'flex-start' }} target="_blank" rel="noopener noreferrer"
               href={mapsLink(position.latitude, position.longitude)}>Open in Google Maps ↗</a>
          </>
        ) : (
          <div className="text-muted text-sm">
            {isProvider ? 'Start sharing to let your passengers follow the ride.' : 'Waiting for the driver to share their location…'}
          </div>
        )}
      </div>

      <div className="tracking-grid mb-24">
        {[
          { label: 'FROM', value: ride?.pickup?.address || '—' },
          { label: 'TO', value: ride?.drop?.address || '—' },
          { label: 'DRIVER', value: providerName || (isProvider ? 'You' : '—') },
          { label: 'STATUS', value: ride?.status || '—', accent: true },
        ].map((item) => (
          <div key={item.label} className="tracking-info-card">
            <div className="tracking-info-label">{item.label}</div>
            <div className={'tracking-info-value' + (item.accent ? ' tracking-timer' : '')}>{item.value}</div>
          </div>
        ))}
      </div>

      {shareError && <div className="alert alert-error mb-16">{shareError}</div>}

      <div className="tracking-controls mb-24">
        {isProvider && (
          <button className={'btn btn-lg flex-1 ' + (sharing ? 'btn-outline' : 'btn-primary')}
                  onClick={sharing ? stopSharing : startSharing} disabled={!rideLive}>
            {sharing ? 'Stop sharing location' : 'Share my live location'}
          </button>
        )}
        <button className={'sos-btn btn btn-lg' + (sosBusy ? ' btn-loading' : '') + (sosOpen ? ' sos-sent' : '')}
                onClick={onSosPress} disabled={sosBusy || sosOpen || !rideLive}
                aria-label="Send emergency SOS">
          {!sosBusy && (sosOpen ? 'SOS Sent' : sosConfirm ? 'TAP AGAIN TO SEND' : 'SOS')}
        </button>
      </div>

      <div className="sos-contact-box mb-24">
        <h3 className="heading mb-8" style={{ fontSize: 16 }}>Emergency Contact</h3>
        <p className="text-muted text-sm mb-12">
          Add an email address to have them alerted automatically, or a phone number to call quickly.
        </p>
        <div className="flex gap-12">
          <input className="input flex-1" placeholder="family@example.com or +91 98765 43210" maxLength={120}
                 value={contact} onChange={(e) => setContact(e.target.value)} />
          <button className="btn btn-outline" onClick={saveContact}>Save</button>
        </div>
        {contactMsg && <p className="text-sm mt-8">{contactMsg}</p>}
      </div>

      <div className="privacy-note">
        <span className="privacy-icon">LOCK</span>
        <div>
          <div className="privacy-title">Privacy Protected</div>
          <div className="privacy-sub">Location is shared only with people on this ride, and only while the driver is sharing it.</div>
        </div>
      </div>
    </div>
  );
}
