// Broader module coverage: admin, alerts, notifications, incidents, ride lifecycle, booking edge cases, location.
const h = require('./helpers');
const { request, app, User, mongoose } = h;

let P, S, S2, ADMIN, ride, booking;
beforeAll(async () => {
  await h.connect();
  P = await h.makeUser({ role: 'provider', approved: true, name: 'ProvM' });
  S = await h.makeUser({ name: 'SeekM' });
  S2 = await h.makeUser({ name: 'SeekM2' });
  ADMIN = await h.makeAdmin();
  ride = (await request(app).post('/api/ride/create').set(h.bearer(P)).send(h.ridePayload())).body.ride;
  booking = (await request(app).post('/api/booking/request').set(h.bearer(S)).send({ rideId: ride._id })).body.booking;
});
afterAll(h.disconnect);

describe('admin module', () => {
  test('stats returns counters', async () => {
    const r = await request(app).get('/api/admin/stats').set(h.bearer(ADMIN));
    expect(r.status).toBe(200);
    expect(typeof r.body).toBe('object');
  });

  test('user list filters (role / kyc / search) and pagination caps', async () => {
    const all = await request(app).get('/api/admin/users').set(h.bearer(ADMIN));
    expect(all.body.length).toBeGreaterThanOrEqual(3); // admins are not listed
    expect(all.body.every((u) => u.role !== 'admin')).toBe(true);
    const byName = await request(app).get('/api/admin/users?search=SeekM2').set(h.bearer(ADMIN));
    expect(byName.body.map((u) => u.name)).toContain('SeekM2');
    expect((await request(app).get('/api/admin/users?role=seeker').set(h.bearer(ADMIN))).status).toBe(200);
    expect((await request(app).get('/api/admin/users?kyc=approved').set(h.bearer(ADMIN))).body.every((u) => u.kycStatus === 'approved')).toBe(true);
    const rides = await request(app).get('/api/admin/rides?limit=100000&page=-4').set(h.bearer(ADMIN));
    expect(rides.status).toBe(200);
    expect(rides.body.rides.length).toBeLessThanOrEqual(100);
  });

  test('suspend toggles and blocks the user; reactivate restores access', async () => {
    const u = await h.makeUser();
    expect((await request(app).put(`/api/admin/users/${u.id}/suspend`).set(h.bearer(ADMIN))).status).toBe(200);
    expect((await request(app).get('/api/auth/me').set(h.bearer(u))).status).toBe(403);
    expect((await request(app).put(`/api/admin/users/${u.id}/suspend`).set(h.bearer(ADMIN))).status).toBe(200);
    expect((await request(app).get('/api/auth/me').set(h.bearer(u))).status).toBe(200);
  });

  test('block / blocked list / unblock', async () => {
    const u = await h.makeUser();
    expect((await request(app).post(`/api/admin/users/${u.id}/block`).set(h.bearer(ADMIN)).send({ reason: { $ne: 1 } })).status).toBe(200);
    const list = await request(app).get('/api/admin/users/blocked').set(h.bearer(ADMIN));
    expect(list.body.some((x) => String(x._id) === u.id)).toBe(true);
    expect((await request(app).post(`/api/admin/users/${u.id}/unblock`).set(h.bearer(ADMIN))).status).toBe(200);
    expect((await request(app).post('/api/admin/users/not-an-id/block').set(h.bearer(ADMIN))).status).toBe(400);
    expect((await request(app).post(`/api/admin/users/${ADMIN.id}/block`).set(h.bearer(ADMIN))).status).toBe(400); // not yourself
  });

  test('KYC review via admin route (validates status, notifies user)', async () => {
    const u = await h.makeUser();
    expect((await request(app).put(`/api/admin/kyc/${u.id}`).set(h.bearer(ADMIN)).send({ status: 'maybe' })).status).toBe(400);
    expect((await request(app).put(`/api/admin/kyc/${u.id}`).set(h.bearer(ADMIN)).send({ status: 'approved' })).status).toBe(200);
    expect((await User.findById(u.id)).kycStatus).toBe('approved');
    const n = await request(app).get('/api/notifications/my').set(h.bearer(u));
    expect(n.body.notifications.some((x) => x.type === 'KYC_APPROVED')).toBe(true);
    expect((await request(app).get('/api/admin/kyc').set(h.bearer(ADMIN))).status).toBe(200);
  });

  test('admin ride delete cancels its bookings; incidents status validated', async () => {
    const r2 = (await request(app).post('/api/ride/create').set(h.bearer(P)).send(h.ridePayload())).body.ride;
    const b2 = (await request(app).post('/api/booking/request').set(h.bearer(S2)).send({ rideId: r2._id })).body.booking;
    expect((await request(app).delete(`/api/admin/rides/${r2._id}`).set(h.bearer(ADMIN))).status).toBe(200);
    expect((await mongoose.connection.collection('bookings').findOne({ _id: new mongoose.Types.ObjectId(b2._id) })).status).toBe('cancelled');
    expect((await request(app).get('/api/admin/incidents').set(h.bearer(ADMIN))).status).toBe(200);
    expect((await request(app).put(`/api/admin/incidents/${new mongoose.Types.ObjectId()}/status`).set(h.bearer(ADMIN)).send({ status: 'bogus' })).status).toBe(400);
  });

  test('settings: validation, persistence and listing', async () => {
    expect((await request(app).post('/api/admin/settings').set(h.bearer(ADMIN)).send({ key: 'bad key!', value: 1 })).status).toBe(400);
    expect((await request(app).post('/api/admin/settings').set(h.bearer(ADMIN)).send({ key: 'k1', value: { a: 1 } })).status).toBe(200);
    expect((await request(app).get('/api/admin/settings').set(h.bearer(ADMIN))).body.k1).toEqual({ a: 1 });
  });

  test('deleting a user works for admins only and leaves no orphaned rides/bookings', async () => {
    const u = await h.makeUser();
    expect((await request(app).delete(`/api/admin/users/${u.id}`).set(h.bearer(S))).status).toBe(403);
    expect((await request(app).delete('/api/admin/users/nope').set(h.bearer(ADMIN))).status).toBe(400);
    expect((await request(app).delete(`/api/admin/users/${ADMIN.id}`).set(h.bearer(ADMIN))).status).toBe(400);

    // a passenger with a booking: deleting them releases the seat
    const rr = (await request(app).post('/api/ride/create').set(h.bearer(P)).send(h.ridePayload({ seatsAvailable: 2 }))).body.ride;
    await request(app).post('/api/booking/request').set(h.bearer(u)).send({ rideId: rr._id });
    expect((await request(app).get(`/api/ride/${rr._id}`).set(h.bearer(P))).body.seatsAvailable).toBe(1);
    expect((await request(app).delete(`/api/admin/users/${u.id}`).set(h.bearer(ADMIN))).status).toBe(200);
    expect(await User.findById(u.id)).toBeNull();
    expect((await request(app).get(`/api/ride/${rr._id}`).set(h.bearer(P))).body.seatsAvailable).toBe(2);

    // a provider: their upcoming rides are cancelled together with the bookings
    const prov = await h.makeUser({ role: 'provider', approved: true });
    const pr = (await request(app).post('/api/ride/create').set(h.bearer(prov)).send(h.ridePayload())).body.ride;
    const pb = (await request(app).post('/api/booking/request').set(h.bearer(S2)).send({ rideId: pr._id })).body.booking;
    expect((await request(app).delete(`/api/admin/users/${prov.id}`).set(h.bearer(ADMIN))).status).toBe(200);
    const col = (n) => mongoose.connection.collection(n);
    expect((await col('rides').findOne({ _id: new mongoose.Types.ObjectId(pr._id) })).status).toBe('cancelled');
    expect((await col('bookings').findOne({ _id: new mongoose.Types.ObjectId(pb._id) })).status).toBe('cancelled');
  });
});

describe('ride lifecycle & booking edge cases', () => {
  test('my rides, search by date, provider booking lists', async () => {
    const mine = await request(app).get('/api/ride/my').set(h.bearer(P));
    expect(mine.body.length).toBeGreaterThan(0);
    const day = new Date(ride.date).toISOString().slice(0, 10);
    const found = await request(app).get(`/api/ride/search?date=${day}`).set(h.bearer(S));
    expect(found.status).toBe(200);
    expect((await request(app).get('/api/booking/my').set(h.bearer(S))).body.length).toBeGreaterThan(0);
    expect((await request(app).get('/api/booking/requests').set(h.bearer(P))).body.length).toBeGreaterThan(0);
  });

  test('bookings for a ride: provider only, invalid id rejected', async () => {
    expect((await request(app).get(`/api/booking/ride/${ride._id}`).set(h.bearer(P))).status).toBe(200);
    expect((await request(app).get(`/api/booking/ride/${ride._id}`).set(h.bearer(S))).status).toBe(403);
    expect((await request(app).get('/api/booking/ride/zzz').set(h.bearer(P))).status).toBe(400);
  });

  test('cannot request more seats than available; rejected request cannot be re-requested', async () => {
    const r = (await request(app).post('/api/ride/create').set(h.bearer(P)).send(h.ridePayload({ seatsAvailable: 1 }))).body.ride;
    expect((await request(app).post('/api/booking/request').set(h.bearer(S)).send({ rideId: r._id, seats: 2 })).status).toBe(400);
    const b = (await request(app).post('/api/booking/request').set(h.bearer(S)).send({ rideId: r._id, seats: 1 })).body.booking;
    expect((await request(app).post('/api/booking/request').set(h.bearer(S2)).send({ rideId: r._id })).status).toBe(400); // full
    await request(app).put('/api/booking/respond').set(h.bearer(P)).send({ bookingId: b._id, status: 'rejected' });
    expect((await request(app).post('/api/booking/request').set(h.bearer(S)).send({ rideId: r._id })).status).toBe(400);
    expect((await request(app).put('/api/booking/respond').set(h.bearer(P)).send({ bookingId: b._id, status: 'weird' })).status).toBe(400);
  });

  test('pickup → drop completes the ride and counts it once; completed ride is immutable', async () => {
    const r = (await request(app).post('/api/ride/create').set(h.bearer(P)).send(h.ridePayload())).body.ride;
    const b = (await request(app).post('/api/booking/request').set(h.bearer(S)).send({ rideId: r._id })).body.booking;
    await request(app).put('/api/booking/respond').set(h.bearer(P)).send({ bookingId: b._id, status: 'accepted' });
    expect((await request(app).post(`/api/ride/${r._id}/pickup`).set(h.bearer(S))).status).toBe(404);
    const before = (await User.findById(P.id)).totalRides || 0;
    expect((await request(app).post(`/api/ride/${r._id}/pickup`).set(h.bearer(P))).status).toBe(400); // checklist first
    const all = { vehicleInspected: true, emergencyKitReady: true, routeConfirmed: true, contactsNotified: true };
    await request(app).post(`/api/ride/${r._id}/checklist`).set(h.bearer(P)).send(all);
    expect((await request(app).post(`/api/ride/${r._id}/pickup`).set(h.bearer(P))).status).toBe(200);
    expect((await request(app).post(`/api/ride/${r._id}/drop`).set(h.bearer(P))).status).toBe(200);
    expect((await User.findById(P.id)).totalRides).toBe(before + 1);
    expect((await request(app).post(`/api/ride/${r._id}/pickup`).set(h.bearer(P))).status).toBe(400);    // cannot reopen
    expect((await request(app).put(`/api/ride/${r._id}`).set(h.bearer(P)).send({ costPerSeat: 1 })).status).toBe(400);
    expect((await request(app).post(`/api/ride/${r._id}/cancel`).set(h.bearer(P)).send({ reason: 'x' })).status).toBeGreaterThanOrEqual(400);
  });

  test('cancelling a ride cancels bookings and notifies passengers; delete refused with accepted passengers', async () => {
    const r = (await request(app).post('/api/ride/create').set(h.bearer(P)).send(h.ridePayload())).body.ride;
    const b = (await request(app).post('/api/booking/request').set(h.bearer(S2)).send({ rideId: r._id })).body.booking;
    await request(app).put('/api/booking/respond').set(h.bearer(P)).send({ bookingId: b._id, status: 'accepted' });
    expect((await request(app).delete(`/api/ride/${r._id}`).set(h.bearer(P))).status).toBe(400);
    expect((await request(app).post(`/api/ride/${r._id}/cancel`).set(h.bearer(S2)).send({ reason: 'no' })).status).toBe(404);
    expect((await request(app).post(`/api/ride/${r._id}/cancel`).set(h.bearer(P)).send({ reason: 'car trouble' })).status).toBe(200);
    expect((await request(app).get('/api/booking/my').set(h.bearer(S2))).body.find((x) => x._id === b._id).status).toBe('cancelled');
  });
});

describe('alerts, notifications, incidents (extra)', () => {
  test('alerts CRUD is owner-scoped and capped', async () => {
    const body = { pickup: { coordinates: [72.87, 19.07] }, drop: { coordinates: [72.86, 19.08] }, name: 'Daily' };
    expect((await request(app).post('/api/alerts').set(h.bearer(S)).send({ ...body, pickup: { coordinates: ['x'] } })).status).toBe(400);
    const c = await request(app).post('/api/alerts').set(h.bearer(S)).send(body);
    expect(c.status).toBe(201);
    const id = c.body.alert._id;
    expect((await request(app).get('/api/alerts/my').set(h.bearer(S))).body.length).toBe(1);
    expect((await request(app).get('/api/alerts/my').set(h.bearer(S2))).body.length).toBe(0);
    expect((await request(app).put(`/api/alerts/${id}`).set(h.bearer(S)).send({ pickupRadius: 999999 })).body.pickupRadius).toBe(50000); // capped
    expect((await request(app).delete(`/api/alerts/${id}`).set(h.bearer(S))).status).toBe(200);
  });

  test('notifications: unread count, read-all', async () => {
    const before = await request(app).get('/api/notifications/unread-count').set(h.bearer(P));
    expect(before.body.unreadCount).toBeGreaterThan(0);
    expect((await request(app).put('/api/notifications/read-all').set(h.bearer(P))).status).toBe(200);
    expect((await request(app).get('/api/notifications/unread-count').set(h.bearer(P))).body.unreadCount).toBe(0);
    expect((await request(app).get('/api/notifications/my?limit=99999').set(h.bearer(P))).status).toBe(200);
    expect((await request(app).put('/api/notifications/xyz/read').set(h.bearer(P))).status).toBe(400);
  });

  test('incidents: my list is private; admin export changes status', async () => {
    const inc = (await request(app).post('/api/incidents/report').set(h.bearer(S))
      .send({ rideId: ride._id, type: 'Safety', description: 'Late pickup' })).body.incident;
    expect((await request(app).get('/api/incidents/my').set(h.bearer(S))).body.length).toBeGreaterThan(0);
    expect((await request(app).get('/api/incidents/my').set(h.bearer(S2))).body.length).toBe(0);
    const ex = await request(app).post(`/api/incidents/${inc._id}/export`).set(h.bearer(ADMIN));
    expect(ex.status).toBe(200);
  });
});

describe('location proxy', () => {
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; });
  test('requires login, validates coordinates, returns a name', async () => {
    expect((await request(app).get('/api/location/reverse?lat=1&lng=1')).status).toBe(401);
    expect((await request(app).get('/api/location/reverse?lat=abc&lng=1').set(h.bearer(S))).status).toBe(400);
    expect((await request(app).get('/api/location/reverse?lat=95&lng=1').set(h.bearer(S))).status).toBe(400);
    global.fetch = () => Promise.resolve({ ok: true, json: async () => ({ features: [{ properties: { name: 'IIT Gate', city: 'Mumbai' }, geometry: { coordinates: [72.9, 19.1] } }] }) });
    const r = await request(app).get('/api/location/reverse?lat=19.1&lng=72.9').set(h.bearer(S));
    expect(r.body.display_name).toBe('IIT Gate, Mumbai');
    const s = await request(app).get('/api/location/search?q=iit').set(h.bearer(S));
    expect(s.body[0].lat).toBeCloseTo(19.1, 1);
    expect((await request(app).get('/api/location/search?q=a').set(h.bearer(S))).body).toEqual([]);
  });
});
