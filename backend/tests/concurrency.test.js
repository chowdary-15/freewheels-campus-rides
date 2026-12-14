// Race conditions: many people grabbing the same seats at once.
const h = require('./helpers');
const { request, app, mongoose } = h;

beforeAll(h.connect);
afterAll(h.disconnect);

let atomic = true;
beforeAll(async () => {
  atomic = await h.storeIsAtomic();
  if (!atomic) console.warn('⚠️  This database does not make findOneAndUpdate atomic (a MongoDB-compatible stand-in). Seat-count race tests are SKIPPED here; real MongoDB / mongodb-memory-server guarantees it.');
});

test('12 simultaneous bookings for 3 seats: exactly 3 succeed, seats never go negative', async () => {
  if (!atomic) return;
  const P = await h.makeUser({ role: 'provider', approved: true });
  const ride = (await request(app).post('/api/ride/create').set(h.bearer(P)).send(h.ridePayload({ seatsAvailable: 3 }))).body.ride;
  const seekers = [];
  for (let i = 0; i < 12; i++) seekers.push(await h.makeUser());

  const results = await Promise.all(
    seekers.map((s) => request(app).post('/api/booking/request').set(h.bearer(s)).send({ rideId: ride._id }))
  );
  const ok = results.filter((r) => r.status === 201).length;
  const full = results.filter((r) => r.status === 400).length;
  expect(results.filter((r) => r.status >= 500)).toHaveLength(0);
  expect(ok).toBe(3);
  expect(full).toBe(9);

  const final = await mongoose.connection.collection('rides').findOne({ _id: new mongoose.Types.ObjectId(ride._id) });
  expect(final.seatsAvailable).toBe(0);
  expect(await mongoose.connection.collection('bookings').countDocuments({ rideId: new mongoose.Types.ObjectId(ride._id) })).toBe(3);
});

test('the same person double-clicking "Book" many times creates one booking', async () => {
  const P = await h.makeUser({ role: 'provider', approved: true });
  const S = await h.makeUser();
  const ride = (await request(app).post('/api/ride/create').set(h.bearer(P)).send(h.ridePayload({ seatsAvailable: 4 }))).body.ride;
  const results = await Promise.all(Array.from({ length: 8 }, () =>
    request(app).post('/api/booking/request').set(h.bearer(S)).send({ rideId: ride._id })));
  const created = results.filter((r) => r.status === 201).length;
  const count = await mongoose.connection.collection('bookings').countDocuments({ rideId: new mongoose.Types.ObjectId(ride._id), seekerId: new mongoose.Types.ObjectId(S.id) });
  expect(results.filter((r) => r.status >= 500)).toHaveLength(0);
  expect(created).toBe(1);
  expect(count).toBe(1);
});

test('provider answering the same request twice at once only releases/uses seats once', async () => {
  if (!atomic) return;
  const P = await h.makeUser({ role: 'provider', approved: true });
  const S = await h.makeUser();
  const ride = (await request(app).post('/api/ride/create').set(h.bearer(P)).send(h.ridePayload({ seatsAvailable: 2 }))).body.ride;
  const b = (await request(app).post('/api/booking/request').set(h.bearer(S)).send({ rideId: ride._id })).body.booking;
  const answers = await Promise.all([
    request(app).put('/api/booking/respond').set(h.bearer(P)).send({ bookingId: b._id, status: 'rejected' }),
    request(app).put('/api/booking/respond').set(h.bearer(P)).send({ bookingId: b._id, status: 'rejected' }),
    request(app).put('/api/booking/respond').set(h.bearer(P)).send({ bookingId: b._id, status: 'rejected' }),
  ]);
  expect(answers.filter((r) => r.status >= 500)).toHaveLength(0);
  const final = await mongoose.connection.collection('rides').findOne({ _id: new mongoose.Types.ObjectId(ride._id) });
  // never more seats than the ride started with (would mean a seat was released more than once)
  expect(final.seatsAvailable).toBeLessThanOrEqual(2);
});
