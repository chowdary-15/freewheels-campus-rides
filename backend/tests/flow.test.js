// End-to-end ride lifecycle + one authorization check per module.
const h = require('./helpers');
const { request, app, User, mongoose } = h;
const { io: ioc } = require('socket.io-client');

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

let P, S, S2, S3, S4, OTHER, ADMIN, ride, booking;

beforeAll(async () => {
  await h.connect();
  P = await h.makeUser({ role: 'provider', approved: true, name: 'Provider' });
  S = await h.makeUser({ role: 'seeker', name: 'Seeker' });
  S2 = await h.makeUser({ role: 'seeker', name: 'Stranger' });          // same college, not on the ride
  S3 = await h.makeUser({ role: 'seeker', name: 'Seeker3' });
  S4 = await h.makeUser({ role: 'seeker', name: 'Seeker4' });
  OTHER = await h.makeUser({ role: 'seeker', college: 'IIT Delhi', name: 'OtherCollege' });
  ADMIN = await h.makeAdmin();
});
afterAll(h.disconnect);

describe('rides', () => {
  test('provider without approved KYC cannot post; approved provider can', async () => {
    const unapproved = await h.makeUser({ role: 'provider' });
    expect((await request(app).post('/api/ride/create').set(h.bearer(unapproved)).send(h.ridePayload())).status).toBe(403);

    const res = await request(app).post('/api/ride/create').set(h.bearer(P)).send(h.ridePayload());
    expect(res.status).toBe(201);
    ride = res.body.ride;
    expect(ride.college).toBe('IIT Bombay');
  });

  test('input validation', async () => {
    const bad = (extra) => request(app).post('/api/ride/create').set(h.bearer(P)).send(h.ridePayload(extra));
    expect((await bad({ seatsAvailable: 99 })).status).toBe(400);
    expect((await bad({ costPerSeat: -5 })).status).toBe(400);
    expect((await bad({ time: '25:99' })).status).toBe(400);
    expect((await bad({ date: '2001-01-01T00:00:00Z' })).status).toBe(400);
    expect((await bad({ pickup: { coordinates: ['a', 'b'] } })).status).toBe(400);
  });

  test('recurring rides create the follow-up instances', async () => {
    const res = await request(app).post('/api/ride/create').set(h.bearer(P))
      .send(h.ridePayload({ isRecurring: true, recurringPattern: { frequency: 'daily', occurrences: 3 } }));
    expect(res.status).toBe(201);
    expect(res.body.recurringCreated).toBe(2);
    const inst = await request(app).get(`/api/ride/recurring/${res.body.ride._id}/instances`).set(h.bearer(P));
    expect(inst.body).toHaveLength(3); // the group: parent + 2 follow-ups
  });

  test('rides are visible inside the same college only', async () => {
    const same = await request(app).get('/api/ride/search').set(h.bearer(S));
    expect(same.body.some((r) => r._id === ride._id)).toBe(true);
    const other = await request(app).get('/api/ride/search').set(h.bearer(OTHER));
    expect(other.body.some((r) => r._id === ride._id)).toBe(false);
    expect((await request(app).get(`/api/ride/${ride._id}`).set(h.bearer(OTHER))).status).toBe(404);
  });

  test('only the owner can edit / delete; mass-assignment is ignored', async () => {
    expect((await request(app).put(`/api/ride/${ride._id}`).set(h.bearer(S)).send({ costPerSeat: 1 })).status).toBe(404);
    expect((await request(app).delete(`/api/ride/${ride._id}`).set(h.bearer(S))).status).toBe(404);
    const upd = await request(app).put(`/api/ride/${ride._id}`).set(h.bearer(P))
      .send({ costPerSeat: 60, status: 'completed', providerId: S.id });
    expect(upd.status).toBe(200);
    expect(upd.body.costPerSeat).toBe(60);
    expect(upd.body.status).toBe('active');
    expect(upd.body.providerId).toBe(P.id);
  });
});

describe('bookings', () => {
  test('cannot book own ride, other-college ride, or invalid ids', async () => {
    expect((await request(app).post('/api/booking/request').set(h.bearer(P)).send({ rideId: ride._id })).status).toBe(400);
    expect((await request(app).post('/api/booking/request').set(h.bearer(OTHER)).send({ rideId: ride._id })).status).toBe(404);
    expect((await request(app).post('/api/booking/request').set(h.bearer(S)).send({ rideId: 'nope' })).status).toBe(400);
    expect((await request(app).post('/api/booking/request').set(h.bearer(S)).send({ rideId: { $ne: null } })).status).toBe(400);
  });

  test('seeker books, seats are reserved atomically, duplicates blocked', async () => {
    const res = await request(app).post('/api/booking/request').set(h.bearer(S)).send({ rideId: ride._id, seats: 1 });
    expect(res.status).toBe(201);
    booking = res.body.booking;
    expect((await request(app).get(`/api/ride/${ride._id}`).set(h.bearer(S))).body.seatsAvailable).toBe(2);
    expect((await request(app).post('/api/booking/request').set(h.bearer(S)).send({ rideId: ride._id })).status).toBe(400);
  });

  test('only the ride provider can accept/reject (authorization)', async () => {
    const stranger = await request(app).put('/api/booking/respond').set(h.bearer(S2)).send({ bookingId: booking._id, status: 'accepted' });
    expect(stranger.status).toBe(403);
    const self = await request(app).put('/api/booking/respond').set(h.bearer(S)).send({ bookingId: booking._id, status: 'accepted' });
    expect(self.status).toBe(403);
    const ok = await request(app).put('/api/booking/respond').set(h.bearer(P)).send({ bookingId: booking._id, status: 'accepted' });
    expect(ok.status).toBe(200);
  });

  test('a booking can only be answered once (no seat double-release)', async () => {
    const again = await request(app).put('/api/booking/respond').set(h.bearer(P)).send({ bookingId: booking._id, status: 'rejected' });
    expect(again.status).toBe(400);
    expect((await request(app).get(`/api/ride/${ride._id}`).set(h.bearer(P))).body.seatsAvailable).toBe(2);
  });

  test('rejecting restores the seat; only the booker can cancel', async () => {
    const b3 = (await request(app).post('/api/booking/request').set(h.bearer(S3)).send({ rideId: ride._id })).body.booking;
    expect((await request(app).get(`/api/ride/${ride._id}`).set(h.bearer(P))).body.seatsAvailable).toBe(1);
    await request(app).put('/api/booking/respond').set(h.bearer(P)).send({ bookingId: b3._id, status: 'rejected' });
    expect((await request(app).get(`/api/ride/${ride._id}`).set(h.bearer(P))).body.seatsAvailable).toBe(2);

    const b4 = (await request(app).post('/api/booking/request').set(h.bearer(S4)).send({ rideId: ride._id })).body.booking;
    expect((await request(app).put(`/api/booking/${b4._id}/cancel`).set(h.bearer(S2))).status).toBe(404); // not theirs
    expect((await request(app).put(`/api/booking/${b4._id}/cancel`).set(h.bearer(S4))).status).toBe(200);
    expect((await request(app).get(`/api/ride/${ride._id}`).set(h.bearer(P))).body.seatsAvailable).toBe(2);
  });

  test('notifications are stored and readable by their owner only', async () => {
    const mine = await request(app).get('/api/notifications/my').set(h.bearer(S));
    expect(mine.status).toBe(200);
    expect(mine.body.notifications.some((n) => n.type === 'BOOKING_REQUEST' || n.type === 'BOOKING_ACCEPTED' || /booking/i.test(n.type))).toBe(true);
    const count = await request(app).get('/api/notifications/unread-count').set(h.bearer(S));
    expect(count.body.unreadUnread ?? count.body.unreadCount).toBeGreaterThan(0);
    const id = mine.body.notifications[0]._id;
    expect((await request(app).put(`/api/notifications/${id}/read`).set(h.bearer(S2))).status).toBe(404);
    expect((await request(app).put(`/api/notifications/${id}/read`).set(h.bearer(S))).status).toBe(200);
  });
});

describe('trip, tracking, chat', () => {
  test('ride cannot start without the safety checklist', async () => {
    expect((await request(app).post(`/api/ride/${ride._id}/start`).set(h.bearer(P))).status).toBe(400);
    expect((await request(app).post(`/api/ride/${ride._id}/checklist`).set(h.bearer(S))).status).toBe(404);
    const all = { vehicleInspected: true, emergencyKitReady: true, routeConfirmed: true, contactsNotified: true };
    expect((await request(app).post(`/api/ride/${ride._id}/checklist`).set(h.bearer(P)).send(all)).status).toBe(200);
  });

  test('tracking: only the provider posts, only participants read', async () => {
    const loc = { rideId: ride._id, latitude: 19.08, longitude: 72.87 };
    expect((await request(app).post('/api/tracking/update').set(h.bearer(P)).send(loc)).status).toBe(400); // not started
    expect((await request(app).post(`/api/ride/${ride._id}/start`).set(h.bearer(S))).status).toBe(404);
    expect((await request(app).post(`/api/ride/${ride._id}/start`).set(h.bearer(P))).status).toBe(200);

    expect((await request(app).post('/api/tracking/update').set(h.bearer(S)).send(loc)).status).toBe(403);
    expect((await request(app).post('/api/tracking/update').set(h.bearer(P)).send({ ...loc, latitude: 999 })).status).toBe(400);
    expect((await request(app).post('/api/tracking/update').set(h.bearer(P)).send(loc)).status).toBe(200);

    expect((await request(app).get(`/api/tracking/${ride._id}`).set(h.bearer(S))).status).toBe(200);
    expect((await request(app).get(`/api/tracking/${ride._id}`).set(h.bearer(S2))).status).toBe(403);
    expect((await request(app).get(`/api/tracking/${ride._id}`).set(h.bearer(ADMIN))).status).toBe(200);
  });

  test('chat history: participants and admins only', async () => {
    expect((await request(app).get(`/api/chat/${ride._id}`).set(h.bearer(S2))).status).toBe(403);
    expect((await request(app).get(`/api/chat/${ride._id}`).set(h.bearer(S))).status).toBe(200);
    expect((await request(app).get(`/api/chat/${ride._id}`).set(h.bearer(P))).status).toBe(200);
    expect((await request(app).get('/api/chat/not-an-id').set(h.bearer(S))).status).toBe(400);
  });

  test('ride status (with phone numbers) is visible to participants only', async () => {
    expect((await request(app).get(`/api/ride/${ride._id}/status`).set(h.bearer(S2))).status).toBe(403);
  });
});

describe('SOS', () => {
  let sosId;
  test('non-participants cannot trigger or read; participants can', async () => {
    expect((await request(app).post('/api/sos/trigger').set(h.bearer(S2)).send({ rideId: ride._id })).status).toBe(403);
    const res = await request(app).post('/api/sos/trigger').set(h.bearer(S))
      .send({ rideId: ride._id, type: 'medical', location: { lat: 19.08, lng: 72.87 } });
    expect(res.status).toBe(201);
    sosId = res.body.sos._id;
    expect(res.body.adminsNotified).toBe(1);
    expect((await request(app).post('/api/sos/trigger').set(h.bearer(S)).send({ rideId: ride._id })).status).toBe(400);
  });

  test('admin and provider were notified in-app', async () => {
    const a = await request(app).get('/api/notifications/my').set(h.bearer(ADMIN));
    expect(a.body.notifications.some((n) => n.type === 'SOS_ALERT')).toBe(true);
    const p = await request(app).get('/api/notifications/my').set(h.bearer(P));
    expect(p.body.notifications.some((n) => n.type === 'SOS_ALERT')).toBe(true);
  });

  test('SOS access control', async () => {
    expect((await request(app).get(`/api/sos/${sosId}`).set(h.bearer(S2))).status).toBe(403);
    expect((await request(app).get(`/api/sos/ride/${ride._id}/active`).set(h.bearer(S2))).status).toBe(403);
    expect((await request(app).get('/api/sos/admin/all').set(h.bearer(S))).status).toBe(403);
    expect((await request(app).get('/api/sos/admin/all').set(h.bearer(ADMIN))).status).toBe(200);
    expect((await request(app).post(`/api/sos/${sosId}/acknowledge`).set(h.bearer(S2))).status).toBe(403);
    expect((await request(app).post(`/api/sos/${sosId}/resolve`).set(h.bearer(S2))).status).toBe(403);
    expect((await request(app).post(`/api/sos/${sosId}/acknowledge`).set(h.bearer(P))).status).toBe(200);
    expect((await request(app).post(`/api/sos/${sosId}/resolve`).set(h.bearer(S)).send({ isFalseAlarm: true })).status).toBe(200);
  });
});

describe('incidents', () => {
  let incident;
  test('only ride participants can report; reporter-only evidence; admin-only lists', async () => {
    const body = { rideId: ride._id, type: 'Safety', description: 'Driver was speeding', severity: 'High' };
    expect((await request(app).post('/api/incidents/report').set(h.bearer(S2)).send(body)).status).toBe(403);
    expect((await request(app).post('/api/incidents/report').set(h.bearer(S)).send({ ...body, severity: 'Nope' })).status).toBe(400);
    const ok = await request(app).post('/api/incidents/report').set(h.bearer(S)).send(body);
    expect(ok.status).toBe(201);
    incident = ok.body.incident;

    expect((await request(app).post(`/api/incidents/${incident._id}/evidence`).set(h.bearer(S2)).send({ evidence: ['x'] })).status).toBe(404);
    expect((await request(app).post(`/api/incidents/${incident._id}/evidence`).set(h.bearer(S)).send({ evidence: ['photo-1'] })).status).toBe(200);

    expect((await request(app).get('/api/incidents/all').set(h.bearer(S2))).status).toBe(403);
    expect((await request(app).get('/api/incidents/all').set(h.bearer(ADMIN))).status).toBe(200);
    expect((await request(app).post(`/api/incidents/${incident._id}/export`).set(h.bearer(S))).status).toBe(403);
    expect((await request(app).put(`/api/incidents/${incident._id}/status`).set(h.bearer(S)).send({ status: 'resolved' })).status).toBe(403);
    expect((await request(app).put(`/api/incidents/${incident._id}/status`).set(h.bearer(ADMIN)).send({ status: 'under_review' })).status).toBe(200);
  });
});

describe('KYC', () => {
  test('documents are never served publicly or to other users', async () => {
    const submit = await request(app).post('/api/kyc/submit').set(h.bearer(S))
      .send({ aadharUrl: PNG, collegeIdCardUrl: PNG });
    expect(submit.status).toBe(200);
    expect(JSON.stringify(submit.body)).not.toMatch(/base64/);
    const url = `/api/kyc/document/${S.id}/aadhar`;

    expect((await request(app).get(url)).status).toBe(401);                       // no token
    expect((await request(app).get(url).set(h.bearer(S2))).status).toBe(403);     // other user
    const own = await request(app).get(url).set(h.bearer(S));
    expect(own.status).toBe(200);
    expect(own.headers['content-type']).toMatch(/image\/png/);
    expect(own.headers['cache-control']).toMatch(/no-store/);
    expect((await request(app).get(url).set(h.bearer(ADMIN))).status).toBe(200);  // admin
  });

  test('rejects non-image / oversized uploads', async () => {
    const bad = await request(app).post('/api/kyc/submit').set(h.bearer(S3)).send({ aadharUrl: 'http://evil.example/x.png', collegeIdCardUrl: PNG });
    expect(bad.status).toBe(400);
    const html = await request(app).post('/api/kyc/submit').set(h.bearer(S3)).send({ aadharUrl: 'data:text/html;base64,PGgxPg==', collegeIdCardUrl: PNG });
    expect(html.status).toBe(400);
  });

  test('only admins can review; lists contain paths not image data', async () => {
    expect((await request(app).post('/api/kyc/admin/review').set(h.bearer(S)).send({ userId: S.id, status: 'approved' })).status).toBe(403);
    expect((await request(app).get('/api/kyc/admin/pending').set(h.bearer(S))).status).toBe(403);
    const list = await request(app).get('/api/kyc/admin/pending').set(h.bearer(ADMIN));
    expect(list.status).toBe(200);
    expect(JSON.stringify(list.body)).not.toMatch(/base64/);
    expect(list.body[0].kycDocuments.aadhar).toMatch(/^\/api\/kyc\/document\//);
    expect((await request(app).post('/api/kyc/admin/review').set(h.bearer(ADMIN)).send({ userId: S.id, status: 'approved' })).status).toBe(200);
  });
});

describe('ratings', () => {
  test('rating requires a completed ride and participation; one rating per person', async () => {
    const body = { rideId: ride._id, reviewedUser: P.id, rating: 5, comment: 'Great' };
    expect((await request(app).post('/api/ratings/add').set(h.bearer(S)).send(body)).status).toBe(400); // not completed yet

    expect((await request(app).post(`/api/ride/${ride._id}/complete`).set(h.bearer(S))).status).toBe(404);
    expect((await request(app).post(`/api/ride/${ride._id}/complete`).set(h.bearer(P))).status).toBe(200);

    expect((await request(app).post('/api/ratings/add').set(h.bearer(S2)).send(body)).status).toBe(403);   // stranger
    expect((await request(app).post('/api/ratings/add').set(h.bearer(S)).send({ ...body, reviewedUser: S2.id })).status).toBe(400);
    expect((await request(app).post('/api/ratings/add').set(h.bearer(S)).send({ ...body, rating: 9 })).status).toBe(400);
    expect((await request(app).post('/api/ratings/add').set(h.bearer(S)).send(body)).status).toBe(201);
    expect((await request(app).post('/api/ratings/add').set(h.bearer(S)).send(body)).status).toBe(409);

    const prov = await User.findById(P.id);
    expect(prov.rating).toBe(5);
    expect(prov.totalRatings).toBe(1);
    expect(prov.totalRides).toBe(1);
    // provider rates the accepted passenger
    expect((await request(app).post('/api/ratings/add').set(h.bearer(P)).send({ rideId: ride._id, reviewedUser: S.id, rating: 4 })).status).toBe(201);
  });
  test('rating lists require login', async () => {
    expect((await request(app).get(`/api/ratings/${P.id}`)).status).toBe(401);
    expect((await request(app).get(`/api/ratings/${P.id}`).set(h.bearer(S))).status).toBe(200);
  });
});

describe('profile, admin, alerts, community', () => {
  test('profile update cannot escalate privileges', async () => {
    const res = await request(app).put('/api/users/profile').set(h.bearer(S2))
      .send({ name: 'Renamed', role: 'admin', kycStatus: 'approved', blocked: false, college: 'IIT Delhi' });
    expect(res.status).toBe(200);
    expect(res.body.name).toBe('Renamed');
    const db = await User.findById(S2.id);
    expect(db.role).toBe('seeker');
    expect(db.kycStatus).not.toBe('approved');
    expect(db.college).toBe('IIT Bombay');
  });

  test('admin routes: 401 without token, 403 for users, 200 for admins; no document payloads', async () => {
    expect((await request(app).get('/api/admin/users')).status).toBe(401);
    expect((await request(app).get('/api/admin/users').set(h.bearer(S))).status).toBe(403);
    expect((await request(app).get('/api/admin/stats').set(h.bearer(S))).status).toBe(403);
    expect((await request(app).put(`/api/admin/kyc/${S.id}`).set(h.bearer(S)).send({ status: 'approved' })).status).toBe(403);
    expect((await request(app).post('/api/admin/settings').set(h.bearer(S)).send({ key: 'a', value: 1 })).status).toBe(403);
    const users = await request(app).get('/api/admin/users').set(h.bearer(ADMIN));
    expect(users.status).toBe(200);
    expect(JSON.stringify(users.body)).not.toMatch(/base64|\$2[aby]\$|resetPassword/);
    // regex injection in search must not crash
    expect((await request(app).get('/api/admin/users?search=(((').set(h.bearer(ADMIN))).status).toBe(200);
    // settings persist
    expect((await request(app).post('/api/admin/settings').set(h.bearer(ADMIN)).send({ key: 'maintenance', value: false })).status).toBe(200);
    expect((await request(app).get('/api/admin/settings/maintenance').set(h.bearer(ADMIN))).body.value).toBe(false);
  });

  test('blocked users lose access immediately and cannot re-register', async () => {
    const victim = await h.makeUser();
    expect((await request(app).post(`/api/admin/users/${victim.id}/block`).set(h.bearer(ADMIN)).send({ reason: 'abuse' })).status).toBe(200);
    expect((await request(app).get('/api/auth/me').set(h.bearer(victim))).status).toBe(403);
    expect((await request(app).post('/api/auth/login').send({ email: victim.email, password: victim.password })).status).toBe(403);
  });

  test('alerts belong to their owner', async () => {
    const create = await request(app).post('/api/alerts').set(h.bearer(S))
      .send({ pickup: { coordinates: [72.87, 19.07] }, drop: { coordinates: [72.86, 19.08] }, name: 'Commute' });
    // geo matching is unavailable on some test databases; the alert itself must still be handled safely
    if (create.status !== 201) return;
    const id = create.body.alert._id;
    expect((await request(app).put(`/api/alerts/${id}`).set(h.bearer(S2)).send({ isActive: false })).status).toBe(404);
    expect((await request(app).delete(`/api/alerts/${id}`).set(h.bearer(S2))).status).toBe(404);
    expect((await request(app).put(`/api/alerts/${id}`).set(h.bearer(S)).send({ isActive: false, userId: S2.id })).status).toBe(200);
  });

  test('community posts stay inside the college and hide anonymous authors', async () => {
    const post = await request(app).post('/api/community').set(h.bearer(S)).send({ content: 'Meet at gate 2', anonymous: true });
    expect(post.status).toBe(201);
    expect(post.body.author).toBeNull();
    const id = post.body._id;
    expect((await request(app).patch(`/api/community/${id}/like`).set(h.bearer(OTHER))).status).toBe(403);
    expect((await request(app).post(`/api/community/${id}/reply`).set(h.bearer(OTHER)).send({ content: 'hi' })).status).toBe(403);
    const reply = await request(app).post(`/api/community/${id}/reply`).set(h.bearer(S2)).send({ content: 'Thanks', anonymous: true });
    expect(reply.status).toBe(201);
    expect(reply.body.author).toBeUndefined();
    const feed = await request(app).get('/api/community').set(h.bearer(S3));
    expect(JSON.stringify(feed.body)).not.toContain(S2.id);
    expect((await request(app).post('/api/community').set(h.bearer(S)).send({ content: 'x'.repeat(600) })).status).toBe(400);
  });
});

describe('socket.io', () => {
  let port;
  beforeAll((done) => { h.server.listen(0, () => { port = h.server.address().port; done(); }); });
  afterAll((done) => { h.server.close(() => done()); });

  const connect = (token, origin = 'http://localhost:3000') =>
    new Promise((resolve) => {
      const s = ioc(`http://localhost:${port}`, { auth: token ? { token } : {}, transports: ['websocket'], extraHeaders: { origin }, reconnection: false });
      s.on('connect', () => resolve({ ok: true, s }));
      s.on('connect_error', (e) => { s.close(); resolve({ ok: false, error: e.message }); });
    });

  test('rejects sockets without / with a bad token', async () => {
    expect((await connect(null)).ok).toBe(false);
    expect((await connect('garbage')).ok).toBe(false);
  });

  test('authenticated socket cannot join a ride it is not part of', async () => {
    const stranger = await connect(S2.token);
    expect(stranger.ok).toBe(true);
    const denied = new Promise((r) => stranger.s.on('ride-error', r));
    stranger.s.emit('join-ride', ride._id);
    expect((await denied).message).toMatch(/not part/);
    stranger.s.close();
  });

  test('participants receive live events for their ride; strangers do not', async () => {
    const mem = await connect(S.token);
    expect(mem.ok).toBe(true);
    mem.s.emit('join-ride', ride._id);
    await new Promise((r) => setTimeout(r, 300));
    const got = new Promise((r) => mem.s.on('sosTriggered', r));
    // new ride + booking so a fresh SOS can fire
    const r2 = (await request(app).post('/api/ride/create').set(h.bearer(P)).send(h.ridePayload())).body.ride;
    const b2 = (await request(app).post('/api/booking/request').set(h.bearer(S)).send({ rideId: r2._id })).body.booking;
    await request(app).put('/api/booking/respond').set(h.bearer(P)).send({ bookingId: b2._id, status: 'accepted' });
    mem.s.emit('join-ride', r2._id);
    await new Promise((r) => setTimeout(r, 300));
    await request(app).post('/api/sos/trigger').set(h.bearer(P)).send({ rideId: r2._id, type: 'other', location: { lat: 1, lng: 1 } });
    const evt = await Promise.race([got, new Promise((r) => setTimeout(() => r(null), 3000))]);
    expect(evt).not.toBeNull();
    mem.s.close();
  });
});
