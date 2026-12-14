// The real (production) rate limiter, with a small limit so it can be exercised.
process.env.AUTH_RATE_LIMIT_MAX = '5';
const h = require('./helpers');
const { request, app } = h;

beforeAll(h.connect);
afterAll(h.disconnect);

test('failed logins are limited per IP, successful logins are not counted, other endpoints have their own counter', async () => {
  const u = await h.makeUser();   // registration uses its own counter (1 of 5)

  // successful logins never trip the limiter
  for (let i = 0; i < 8; i++) {
    expect((await request(app).post('/api/auth/login').send({ email: u.email, password: u.password })).status).toBe(200);
  }

  // failed attempts: 5 allowed, the 6th is blocked
  const codes = [];
  for (let i = 0; i < 7; i++) {
    codes.push((await request(app).post('/api/auth/login').send({ email: u.email, password: 'wrongpass1' })).status);
  }
  expect(codes.slice(0, 5)).toEqual([400, 400, 400, 400, 400]);
  expect(codes.slice(5)).toEqual([429, 429]);

  // while login is locked, "forgot password" still works (separate counter)
  expect((await request(app).post('/api/auth/forgot-password').send({ email: u.email })).status).toBe(200);

  // and forgot-password itself is limited after 5 requests
  const f = [];
  for (let i = 0; i < 6; i++) f.push((await request(app).post('/api/auth/forgot-password').send({ email: u.email })).status);
  expect(f).toContain(429);
});

test('429 responses are JSON and carry a Retry-After header', async () => {
  const r = await request(app).post('/api/auth/login').send({ email: 'x@y.com', password: 'zzzzzzzz' });
  expect(r.status).toBe(429);
  expect(r.body.message).toMatch(/Too many/);
  expect(r.headers['retry-after'] || r.headers['ratelimit']).toBeTruthy();
});
