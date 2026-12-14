// Real Socket.IO round-trips: chat, live location, SOS routing, community rooms.
const h = require('./helpers');
const { request, app } = h;
const { io: ioc } = require('socket.io-client');

let port, P, S, STRANGER, ADMIN, OTHER, ride;
const sockets = [];

const connect = (user) => new Promise((resolve, reject) => {
  const s = ioc(`http://localhost:${port}`, { auth: { token: user.token }, transports: ['websocket'], reconnection: false });
  sockets.push(s);
  s.on('connect', () => resolve(s));
  s.on('connect_error', reject);
});
const waitFor = (s, ev, ms = 2500) => new Promise((resolve) => {
  const t = setTimeout(() => resolve(null), ms);
  s.once(ev, (d) => { clearTimeout(t); resolve(d); });
});
const pause = (ms) => new Promise((r) => setTimeout(r, ms));

beforeAll(async () => {
  await h.connect();
  await new Promise((r) => h.server.listen(0, r));
  port = h.server.address().port;
  P = await h.makeUser({ role: 'provider', approved: true, name: 'Prov' });
  S = await h.makeUser({ name: 'Seek' });
  STRANGER = await h.makeUser({ name: 'Stranger' });
  OTHER = await h.makeUser({ college: 'IIT Delhi', name: 'OtherCollege' });
  ADMIN = await h.makeAdmin();
  ride = (await request(app).post('/api/ride/create').set(h.bearer(P)).send(h.ridePayload())).body.ride;
  const b = (await request(app).post('/api/booking/request').set(h.bearer(S)).send({ rideId: ride._id })).body.booking;
  await request(app).put('/api/booking/respond').set(h.bearer(P)).send({ bookingId: b._id, status: 'accepted' });
  await request(app).post(`/api/ride/${ride._id}/checklist`).set(h.bearer(P)).send({ vehicleInspected: true, emergencyKitReady: true, routeConfirmed: true, contactsNotified: true });
  await request(app).post(`/api/ride/${ride._id}/start`).set(h.bearer(P));
});
afterAll(async () => {
  sockets.forEach((s) => s.close());
  await new Promise((r) => h.server.close(r));
  await h.disconnect();
});

test('ride chat reaches participants only and is stored', async () => {
  const [sp, ss, sx] = [await connect(P), await connect(S), await connect(STRANGER)];
  [sp, ss, sx].forEach((s) => s.emit('join-ride', ride._id));
  await pause(400);
  const gotP = waitFor(sp, 'receive-message');
  const gotS = waitFor(ss, 'receive-message');
  const gotX = waitFor(sx, 'receive-message', 1200);
  ss.emit('send-message', { rideId: ride._id, message: 'On my way!' });
  const [mp, ms, mx] = await Promise.all([gotP, gotS, gotX]);
  expect(mp.message).toBe('On my way!');
  expect(ms.message).toBe('On my way!');
  expect(String(mp.senderId)).toBe(S.id);          // sender is taken from the token, not the payload
  expect(mx).toBeNull();                           // stranger never sees it
  const history = await request(app).get(`/api/chat/${ride._id}`).set(h.bearer(P));
  expect(history.body.map((m) => m.message)).toContain('On my way!');
});

test('a client cannot impersonate another sender or post into a ride it is not part of', async () => {
  const sx = await connect(STRANGER);
  const err = waitFor(sx, 'chat-error');
  sx.emit('send-message', { rideId: ride._id, message: 'spam', senderId: P.id });
  expect((await err).message).toMatch(/own rides/);
  const hist = await request(app).get(`/api/chat/${ride._id}`).set(h.bearer(P));
  expect(hist.body.map((m) => m.message)).not.toContain('spam');
});

test('live location goes to ride members only', async () => {
  const [ss, sx] = [await connect(S), await connect(STRANGER)];
  ss.emit('join-ride', ride._id); sx.emit('join-ride', ride._id);
  await pause(400);
  const gotS = waitFor(ss, 'locationUpdate');
  const gotX = waitFor(sx, 'locationUpdate', 1200);
  await request(app).post('/api/tracking/update').set(h.bearer(P)).send({ rideId: ride._id, latitude: 19.1, longitude: 72.9 });
  const [a, x] = await Promise.all([gotS, gotX]);
  expect(a.latitude).toBeCloseTo(19.1, 3);
  expect(x).toBeNull();
});

test('SOS: admins get adminSOSAlert, ride members get sosTriggered, outsiders get nothing', async () => {
  const [sa, sp, sx, so] = [await connect(ADMIN), await connect(P), await connect(STRANGER), await connect(OTHER)];
  sp.emit('join-ride', ride._id); sx.emit('join-ride', ride._id);
  await pause(400);
  const admin = waitFor(sa, 'adminSOSAlert');
  const member = waitFor(sp, 'sosTriggered');
  const outsider1 = waitFor(sx, 'sosTriggered', 1200);
  const outsider2 = waitFor(sx, 'adminSOSAlert', 1200);
  const outsider3 = waitFor(so, 'adminSOSAlert', 1200);
  const res = await request(app).post('/api/sos/trigger').set(h.bearer(S)).send({ rideId: ride._id, type: 'medical', location: { lat: 19.1, lng: 72.9 } });
  expect(res.status).toBe(201);
  const [a, m, o1, o2, o3] = await Promise.all([admin, member, outsider1, outsider2, outsider3]);
  expect(a.rideId).toBe(ride._id);
  expect(m.type).toBe('medical');
  expect([o1, o2, o3]).toEqual([null, null, null]);   // the old code broadcast this to every connected socket
});

test('college community chat is isolated per college', async () => {
  const [a, b, c] = [await connect(S), await connect(STRANGER), await connect(OTHER)];
  [a, b, c].forEach((s) => s.emit('join-college-chat'));
  await pause(400);
  const gotB = waitFor(b, 'receive-community-message');
  const gotC = waitFor(c, 'receive-community-message', 1200);
  a.emit('send-community-message', { message: 'Anyone going to the airport?', college: 'IIT Delhi' });
  const [mb, mc] = await Promise.all([gotB, gotC]);
  expect(mb.message).toBe('Anyone going to the airport?');
  expect(mb.college).toBe('IIT Bombay');            // college comes from the account, not the payload
  expect(mc).toBeNull();
});

test('socket auth: revoked sessions (password change) are refused', async () => {
  const u = await h.makeUser();
  await new Promise((r) => setTimeout(r, 1100));
  const f = await request(app).post('/api/auth/forgot-password').send({ email: u.email });
  const token = new URL(f.body.devResetUrl).searchParams.get('token');
  await request(app).post('/api/auth/reset-password').send({ token, password: 'brandNewPass9' });
  await expect(connect(u)).rejects.toBeTruthy();
});
