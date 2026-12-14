// Test helpers. By default an in-memory MongoDB is used (mongodb-memory-server).
// Set MONGODB_TEST_URI to run against an existing MongoDB-compatible server instead.
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret';
process.env.ADMIN_KEY = 'test-admin-key';
process.env.FRONTEND_URL = 'http://localhost:3000';

const mongoose = require('mongoose');
if (process.env.TEST_NO_INDEX) mongoose.set('autoIndex', false); // for servers without geo indexes

const request = require('supertest');
const { app, server } = require('../server');
const User = require('../users/users.model');

let mem;
async function connect() {
  let uri = process.env.MONGODB_TEST_URI;
  if (!uri) {
    const { MongoMemoryServer } = require('mongodb-memory-server');
    mem = await MongoMemoryServer.create();
    uri = mem.getUri();
  }
  await mongoose.connect(uri, { dbName: `fw_test_${Date.now()}_${Math.floor(Math.random() * 1e6)}` });
  // autoIndex may be off (TEST_NO_INDEX) - the non-geo unique indexes must always exist for the tests.
  await require('../bookings/bookings.model').createIndexes();
  await require('../users/users.model').createIndexes();
}

// Some MongoDB-compatible stand-ins do not make findOneAndUpdate atomic. Real MongoDB does.
// Returns true when concurrent conditional updates behave atomically on the connected database.
async function storeIsAtomic() {
  const col = mongoose.connection.collection('atomic_probe');
  await col.insertOne({ _id: 'p', n: 5 });
  const results = await Promise.all(Array.from({ length: 30 }, () =>
    col.findOneAndUpdate({ _id: 'p', n: { $gte: 1 } }, { $inc: { n: -1 } }, { returnDocument: 'after' })));
  const wins = results.filter((r) => (r && (r.value || (r._id ? r : null)))).length;
  const doc = await col.findOne({ _id: 'p' });
  await col.deleteOne({ _id: 'p' });
  return wins === 5 && doc.n === 0;
}
async function disconnect() {
  if (mongoose.connection.readyState) {
    await mongoose.connection.dropDatabase().catch(() => {});
    await mongoose.disconnect();
  }
  if (mem) await mem.stop();
}

let counter = 0;
// Registers a user through the real API, then (optionally) approves KYC directly in the DB.
async function makeUser({ role = 'seeker', college = 'IIT Bombay', approved = false, name } = {}) {
  counter += 1;
  const domains = { 'IIT Bombay': 'iitb.ac.in', 'IIT Delhi': 'iitd.ac.in' };
  const email = `user${counter}_${Date.now()}@${domains[college] || 'iitb.ac.in'}`;
  const res = await request(app).post('/api/auth/register').send({
    name: name || `Test User ${counter}`, email, password: 'password123',
    phone: `98765${String(10000 + counter)}`, role, college,
  });
  if (res.status !== 201) throw new Error(`register failed: ${res.status} ${JSON.stringify(res.body)}`);
  if (approved) await User.updateOne({ email }, { kycStatus: 'approved' });
  return { token: res.body.token, id: res.body.user.id, email, password: 'password123', user: res.body.user };
}
async function makeAdmin() {
  counter += 1;
  const email = `admin${counter}_${Date.now()}@freewheels.test`;
  const res = await request(app).post('/api/auth/register').send({
    name: 'Admin', email, password: 'adminpass123', phone: `99999${String(10000 + counter)}`,
    role: 'admin', adminKey: process.env.ADMIN_KEY,
  });
  if (res.status !== 201) throw new Error(`admin register failed: ${res.status} ${JSON.stringify(res.body)}`);
  return { token: res.body.token, id: res.body.user.id, email };
}
const bearer = (u) => ({ Authorization: `Bearer ${u.token}` });

const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(10, 0, 0, 0); return d.toISOString(); };
const ridePayload = (extra = {}) => ({
  pickup: { coordinates: [72.8777, 19.076], address: 'IIT Bombay Main Gate' },
  drop: { coordinates: [72.8656, 19.0896], address: 'Powai Lake' },
  date: tomorrow(), time: '10:00', seatsAvailable: 3, costPerSeat: 50, ...extra,
});

module.exports = { storeIsAtomic, app, server, request, mongoose, User, connect, disconnect, makeUser, makeAdmin, bearer, ridePayload };
