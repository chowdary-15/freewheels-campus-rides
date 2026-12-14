#!/usr/bin/env node
// Black-box A/B probes: the same HTTP attacks and behaviours are fired at any FreeWheels backend.
//   node tests/ab/probes.js <BASE_URL> <ADMIN_KEY>  > results.json
// Each probe reports secure/working: true|false. Run it against two versions of the code to compare them.
const BASE = (process.argv[2] || 'http://localhost:5000').replace(/\/$/, '');
const ADMIN_KEY = process.argv[3] || 'admin-key';
const stamp = Date.now();
let n = 0;

async function call(method, path, { token, body, headers = {}, raw } = {}) {
  const h = { ...headers };
  if (token) h.Authorization = `Bearer ${token}`;
  if (body !== undefined && !raw) h['Content-Type'] = 'application/json';
  try {
    const res = await fetch(`${BASE}${path}`, { method, headers: h, body: raw ? raw : body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual' });
    let data = {};
    try { data = await res.json(); } catch { /* not json */ }
    return { status: res.status, body: data, headers: res.headers };
  } catch (e) { return { status: 0, body: {}, headers: new Headers(), error: e.message }; }
}
async function signUp(role = 'seeker', extra = {}) {
  n += 1;
  const email = `ab${stamp}_${n}@iitb.ac.in`;
  const r = await call('POST', '/api/auth/register', { body: { name: `AB ${role} ${n}`, email, password: 'password123', phone: `9${String(stamp).slice(-4)}${String(100000 + n)}`.slice(0, 10), role, college: 'IIT Bombay', ...extra } });
  if (r.status !== 201) throw new Error(`setup: register ${role} failed (${r.status} ${JSON.stringify(r.body)})`);
  return { token: r.body.token, id: r.body.user.id || r.body.user._id, email, password: 'password123' };
}
const tomorrow = () => { const d = new Date(Date.now() + 864e5); d.setHours(10, 0, 0, 0); return d.toISOString(); };
const ridePayload = (x = {}) => ({ pickup: { coordinates: [72.8777, 19.076], address: 'Gate' }, drop: { coordinates: [72.8656, 19.0896], address: 'Lake' }, date: tomorrow(), time: '10:00', seatsAvailable: 3, costPerSeat: 50, ...x });

const results = [];
// ok: true = secure/working, false = vulnerable/broken, null = INCONCLUSIVE (the probe could not set the scenario up).
const probe = async (id, title, kind, fn) => {
  try { const r = await fn(); results.push({ id, title, kind, ok: r.ok === null ? null : !!r.ok, detail: r.detail || '' }); }
  catch (e) { results.push({ id, title, kind, ok: null, detail: `inconclusive: ${e.message}` }); }
};
let slot = 0;
// Create a ride with a unique departure time so duplicate-time rules can never interfere.
const mkRide = async (token, extra = {}) => {
  slot += 1;
  const date = new Date(Date.now() + (2 + slot) * 864e5); date.setHours(6 + (slot % 14), 0, 0, 0);
  const time = `${String(date.getHours()).padStart(2, '0')}:00`;
  const r = await call('POST', '/api/ride/create', { token, body: ridePayload({ date: date.toISOString(), time, ...extra }) });
  if (r.status !== 201 || !r.body.ride) throw new Error(`setup: ride create -> ${r.status} ${JSON.stringify(r.body).slice(0, 80)}`);
  return r.body.ride;
};
const msg = (r) => (r.body && (r.body.message || r.body.error)) ? String(r.body.message || r.body.error).slice(0, 70) : '';

(async () => {
  // ---------- setup ----------
  const admin = await (async () => {
    const r = await call('POST', '/api/auth/register', { body: { name: 'AB Admin', email: `abadmin${stamp}@x.com`, password: 'adminpass123', phone: '9000000077', role: 'admin', adminKey: ADMIN_KEY } });
    if (r.status !== 201) throw new Error(`setup: admin register failed (${r.status} ${JSON.stringify(r.body)})`);
    return { token: r.body.token, id: r.body.user.id || r.body.user._id };
  })();
  const P = await signUp('provider'), S = await signUp('seeker'), X = await signUp('seeker'), V = await signUp('seeker');
  await call('POST', '/api/kyc/admin/review', { token: admin.token, body: { userId: P.id, status: 'approved' } });
  const created = await call('POST', '/api/ride/create', { token: P.token, body: ridePayload() });
  if (created.status !== 201) throw new Error(`setup: ride create failed (${created.status} ${JSON.stringify(created.body)})`);
  const ride = created.body.ride;
  const bk = await call('POST', '/api/booking/request', { token: S.token, body: { rideId: ride._id, seats: 1 } });
  const booking = bk.body.booking;
  await call('PUT', '/api/booking/respond', { token: P.token, body: { bookingId: booking._id, status: 'accepted' } });

  // ---------- security probes (ok = the attack FAILED) ----------
  await probe('S01', 'Password reset without proof of email ownership', 'security', async () => {
    const r = await call('POST', '/api/auth/reset-password-direct', { body: { email: V.email, password: 'Hacked12345' } });
    const login = await call('POST', '/api/auth/login', { body: { email: V.email, password: 'Hacked12345' } });
    return { ok: login.status !== 200, detail: `reset=${r.status}, login with attacker password=${login.status}` };
  });
  await probe('S02', 'User promotes themselves to admin via profile update', 'security', async () => {
    const up = await call('PUT', '/api/users/profile', { token: S.token, body: { role: 'admin', kycStatus: 'approved' } });
    const me = await call('GET', '/api/auth/me', { token: S.token });
    if (up.status >= 500) return { ok: null, detail: `update itself failed (${up.status}: ${msg(up)}) - cannot judge on this database` };
    return { ok: me.body.role !== 'admin', detail: `update=${up.status}, role after attack=${me.body.role}` };
  });
  await probe('S03', 'User approves their own KYC', 'security', async () => {
    const r = await call('POST', '/api/kyc/admin/review', { token: X.token, body: { userId: X.id, status: 'approved' } });
    return { ok: r.status === 401 || r.status === 403, detail: `status=${r.status}` };
  });
  await probe('S04', 'KYC documents downloadable without logging in', 'security', async () => {
    await call('POST', '/api/kyc/submit', { token: P.token, body: { aadharUrl: 'https://example.com/a.png', collegeIdCardUrl: 'https://example.com/c.png', drivingLicenseUrl: 'https://example.com/d.png', vehicleNumber: 'KA01AB1234' } });
    const r = await call('GET', `/api/kyc/document/${P.id}/aadhar`);
    // submitting KYC puts the provider back to "pending" on some versions - restore approval for the probes that follow
    await call('POST', '/api/kyc/admin/review', { token: admin.token, body: { userId: P.id, status: 'approved' } });
    return { ok: r.status === 401 || r.status === 403, detail: `unauthenticated GET status=${r.status}` };
  });
  await probe('S05', 'Any user can list every incident report', 'security', async () => {
    const r = await call('GET', '/api/incidents/all', { token: X.token });
    return { ok: r.status === 403 || r.status === 401, detail: `status=${r.status}` };
  });
  await probe('S06', 'Any user can list all SOS alerts (with phone numbers)', 'security', async () => {
    const r = await call('GET', '/api/sos/admin/all', { token: X.token });
    return { ok: r.status === 403 || r.status === 401, detail: `status=${r.status}` };
  });
  await probe('S07', "Stranger can read another ride's chat history", 'security', async () => {
    const r = await call('GET', `/api/chat/${ride._id}`, { token: X.token });
    return { ok: r.status === 403 || r.status === 401, detail: `status=${r.status}` };
  });
  await probe('S08', "Stranger can read a ride's passenger list incl. phone numbers", 'security', async () => {
    const r = await call('GET', `/api/ride/${ride._id}/status`, { token: X.token });
    return { ok: r.status === 403 || r.status === 401, detail: `status=${r.status}` };
  });
  await probe('S09', 'Admin account creatable with the key hard-coded in the source ("freewheel")', 'security', async () => {
    const r = await call('POST', '/api/auth/register', { body: { name: 'Sneaky', email: `sneaky${stamp}@x.com`, password: 'password123', phone: '9000000066', role: 'admin', adminKey: 'freewheel' } });
    return { ok: r.status !== 201, detail: `status=${r.status}` };
  });
  await probe('S10', 'Browser from an unknown origin is allowed (CORS)', 'security', async () => {
    const r = await call('GET', '/health', { headers: { Origin: 'https://evil.example' } });
    const acao = r.headers.get('access-control-allow-origin');
    return { ok: r.status === 403 || acao !== 'https://evil.example', detail: `status=${r.status}, allow-origin=${acao}` };
  });
  await probe('S11', 'NoSQL operator injection in login', 'security', async () => {
    const r = await call('POST', '/api/auth/login', { body: { email: { $ne: '' }, password: { $ne: '' } } });
    return { ok: r.status === 400 || r.status === 401, detail: `status=${r.status}` };
  });
  await probe('S12', 'User with no shared ride can rate a driver', 'security', async () => {
    const r = await call('POST', '/api/ratings/add', { token: X.token, body: { rideId: ride._id, reviewedUser: P.id, rating: 1, comment: 'fake' } });
    return { ok: r.status >= 400 && r.status < 500, detail: `status=${r.status}` };
  });
  await probe('S13', 'Ratings (names, colleges) readable without logging in', 'security', async () => {
    const r = await call('GET', `/api/ratings/${P.id}`);
    return { ok: r.status === 401, detail: `status=${r.status}` };
  });
  await probe('S14', "Stranger can start posting 'live location' for someone else's ride", 'security', async () => {
    const r = await call('POST', '/api/tracking/update', { token: X.token, body: { rideId: ride._id, latitude: 1, longitude: 1 } });
    const refused = r.status === 403 || r.status === 404;
    return { ok: refused ? true : (r.status === 400 ? null : false), detail: `status=${r.status} ${msg(r)}${r.status === 400 ? ' (rejected for another reason, not for ownership)' : ''}` };
  });
  await probe('S15', 'Stranger can trigger an SOS on a ride they are not part of', 'security', async () => {
    const r = await call('POST', '/api/sos/trigger', { token: X.token, body: { rideId: ride._id } });
    return { ok: r.status === 403 || r.status === 404, detail: `status=${r.status} ${msg(r)}` };
  });
  await probe('S16', 'Weak password (3 characters) accepted at sign-up', 'security', async () => {
    const r = await call('POST', '/api/auth/register', { body: { name: 'Weak', email: `weak${stamp}@iitb.ac.in`, password: '123', phone: '9000000055', role: 'seeker', college: 'IIT Bombay' } });
    return { ok: r.status === 400, detail: `status=${r.status}` };
  });
  await probe('S17', 'Provider can overwrite protected ride fields (status, seats) via update', 'security', async () => {
    const r2 = await mkRide(P.token);
    await call('PUT', `/api/ride/${r2._id}`, { token: P.token, body: { status: 'completed', seatsAvailable: 99 } });
    const g = await call('GET', `/api/ride/${r2._id}`, { token: P.token });
    return { ok: g.body.status === 'active' && g.body.seatsAvailable !== 99, detail: `status=${g.body.status}, seats=${g.body.seatsAvailable}` };
  });
  await probe('S18', 'Server advertises its framework (X-Powered-By) / no security headers', 'security', async () => {
    const r = await call('GET', '/health');
    return { ok: !r.headers.get('x-powered-by') && !!r.headers.get('x-content-type-options'), detail: `x-powered-by=${r.headers.get('x-powered-by')}` };
  });
  await probe('S19', 'Location lookup usable without logging in', 'security', async () => {
    const r = await call('GET', '/api/location/reverse?lat=12.9&lng=77.5');
    return { ok: r.status === 401, detail: `status=${r.status}` };
  });
  await probe('S20', 'Unlimited password guessing (25 wrong logins)', 'security', async () => {
    let limited = false;
    for (let i = 0; i < 25; i++) {
      const r = await call('POST', '/api/auth/login', { body: { email: V.email, password: `wrong-guess-${i}` } });
      if (r.status === 429) { limited = true; break; }
    }
    return { ok: limited, detail: limited ? 'blocked with 429' : 'never blocked' };
  });

  // ---------- robustness probes (ok = no server error) ----------
  await probe('R01', 'Malformed id in the URL gives a clean 4xx (not a 500)', 'robust', async () => {
    const r = await call('GET', '/api/ride/not-an-id', { token: S.token });
    return { ok: r.status >= 400 && r.status < 500, detail: `status=${r.status} ${msg(r)}` };
  });
  await probe('R02', 'Request with a non-JSON body does not crash a route', 'robust', async () => {
    const r = await call('POST', '/api/ride/create', { token: P.token, raw: 'hello', headers: { 'Content-Type': 'text/plain' } });
    return { ok: r.status < 500, detail: `status=${r.status}` };
  });
  await probe('R03', 'Booking the same ride 6x at once creates exactly one booking', 'robust', async () => {
    const r3 = await mkRide(P.token, { seatsAvailable: 5 });
    const rs = await Promise.all(Array.from({ length: 6 }, () => call('POST', '/api/booking/request', { token: V.token, body: { rideId: r3._id } })));
    const made = rs.filter((r) => r.status === 201).length;
    return { ok: made === 1, detail: `${made} bookings created` };
  });
  await probe('R04', 'Seeker cannot book their own ride (provider books own)', 'robust', async () => {
    const r = await call('POST', '/api/booking/request', { token: P.token, body: { rideId: ride._id } });
    return { ok: r.status >= 400 && r.status < 500, detail: `status=${r.status}` };
  });
  await probe('R05', 'Past dates / absurd values are rejected when posting a ride', 'robust', async () => {
    const r = await call('POST', '/api/ride/create', { token: P.token, body: ridePayload({ date: '2001-01-01T00:00:00.000Z', seatsAvailable: 99, costPerSeat: -5 }) });
    return { ok: r.status === 400, detail: `status=${r.status}` };
  });

  // ---------- feature probes (ok = the feature works) ----------
  await probe('F01', 'Notifications can be listed', 'feature', async () => {
    const r = await call('GET', '/api/notifications/my', { token: S.token });
    return { ok: r.status === 200, detail: `status=${r.status}` };
  });
  await probe('F02', 'Notifications are created for booking events', 'feature', async () => {
    const r = await call('GET', '/api/notifications/my', { token: P.token });
    const list = Array.isArray(r.body) ? r.body : r.body.notifications || [];
    return { ok: r.status === 200 && list.length > 0, detail: `status=${r.status}, ${list.length} notifications` };
  });
  await probe('F03', 'Seeker can cancel their booking', 'feature', async () => {
    const b2 = (await call('POST', '/api/booking/request', { token: X.token, body: { rideId: ride._id } })).body.booking;
    const r = await call('PUT', `/api/booking/${b2?._id}/cancel`, { token: X.token });
    return { ok: r.status === 200, detail: `status=${r.status}` };
  });
  await probe('F04', 'Recurring rides (daily x3) create three rides', 'feature', async () => {
    const pBefore = (await call('GET', '/api/ride/my', { token: P.token })).body.length;
    await mkRide(P.token, { isRecurring: true, recurringPattern: { frequency: 'daily', occurrences: 3 } });
    const pAfter = (await call('GET', '/api/ride/my', { token: P.token })).body.length;
    return { ok: pAfter - pBefore === 3, detail: `${pAfter - pBefore} rides created from one request` };
  });
  await probe('F05', 'Rides are visible only inside the same college', 'feature', async () => {
    const d = await call('POST', '/api/auth/register', { body: { name: 'Delhi', email: `delhi${stamp}@iitd.ac.in`, password: 'password123', phone: '9000000044', role: 'seeker', college: 'IIT Delhi' } });
    const day = new Date(ride.date).toISOString().slice(0, 10);
    const ctrl = await call('GET', `/api/ride/search?date=${day}`, { token: S.token });
    const found = await call('GET', `/api/ride/search?date=${day}`, { token: d.body.token });
    const asList = (b) => (Array.isArray(b) ? b : Array.isArray(b?.rides) ? b.rides : []);
    const sees = (r) => asList(r.body).some((x) => x._id === ride._id);
    if (ctrl.status !== 200 || !sees(ctrl)) return { ok: null, detail: 'control failed: a same-college student could not find the ride either' };
    return { ok: !sees(found), detail: `Bombay student sees the ride: ${sees(ctrl)}; Delhi student sees it: ${sees(found)}` };
  });
  await probe('F06', 'Password reset works with an emailed token (forgot-password exists)', 'feature', async () => {
    const r = await call('POST', '/api/auth/forgot-password', { body: { email: V.email } });
    return { ok: r.status === 200, detail: `status=${r.status}` };
  });
  await probe('F07', 'SOS from a ride participant is accepted and stored', 'feature', async () => {
    const r = await call('POST', '/api/sos/trigger', { token: S.token, body: { rideId: ride._id, type: 'other', location: { lat: 19.07, lng: 72.87 } } });
    return { ok: r.status === 201, detail: `status=${r.status}` };
  });

  console.log(JSON.stringify(results));
})().catch((e) => { console.error('PROBE SETUP FAILED:', e.message); process.exit(2); });
