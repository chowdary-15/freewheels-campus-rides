const h = require('./helpers');
const crypto = require('crypto');
const { request, app, User } = h;

beforeAll(h.connect);
afterAll(h.disconnect);

describe('register / login', () => {
  const body = (o = {}) => ({
    name: 'Asha', email: `asha${Date.now()}@iitb.ac.in`, password: 'password123',
    phone: '9876543210', role: 'seeker', college: 'IIT Bombay', ...o,
  });

  test('registers, returns a token and never leaks the password', async () => {
    const res = await request(app).post('/api/auth/register').send(body());
    expect(res.status).toBe(201);
    expect(res.body.token).toBeTruthy();
    expect(JSON.stringify(res.body)).not.toMatch(/password|\$2[aby]\$/i);
  });

  test('rejects weak passwords (< 8 chars)', async () => {
    const res = await request(app).post('/api/auth/register').send(body({ password: 'short' }));
    expect(res.status).toBe(400);
    expect(res.body.message).toMatch(/8 characters/);
  });

  test('rejects an email that does not belong to the selected college', async () => {
    const res = await request(app).post('/api/auth/register').send(body({ email: 'x@gmail.com' }));
    expect(res.status).toBe(400);
  });

  test('rejects duplicate registration regardless of email case', async () => {
    const b = body();
    expect((await request(app).post('/api/auth/register').send(b)).status).toBe(201);
    const dup = await request(app).post('/api/auth/register').send({ ...b, email: b.email.toUpperCase() });
    expect(dup.status).toBe(400);
  });

  test('admin registration needs the correct ADMIN_KEY', async () => {
    const mk = (adminKey) => ({ name: 'A', email: `a${Math.random()}@x.com`, password: 'password123', phone: '9000000001', role: 'admin', adminKey });
    expect((await request(app).post('/api/auth/register').send(mk('wrong'))).status).toBe(403);
    expect((await request(app).post('/api/auth/register').send(mk(undefined))).status).toBe(403);
    expect((await request(app).post('/api/auth/register').send(mk(process.env.ADMIN_KEY))).status).toBe(201);
  });

  test('login works, is case-insensitive on email, and fails generically', async () => {
    const u = await h.makeUser();
    const ok = await request(app).post('/api/auth/login').send({ email: u.email.toUpperCase(), password: u.password });
    expect(ok.status).toBe(200);
    const bad = await request(app).post('/api/auth/login').send({ email: u.email, password: 'wrongpass1' });
    const none = await request(app).post('/api/auth/login').send({ email: 'nobody@iitb.ac.in', password: 'wrongpass1' });
    expect(bad.status).toBe(400);
    expect(none.body.message).toBe(bad.body.message); // no account enumeration
  });

  test('NoSQL operator injection is rejected', async () => {
    await h.makeUser();
    const res = await request(app).post('/api/auth/login').send({ email: { $ne: '' }, password: { $ne: '' } });
    expect(res.status).toBe(400);
    const res2 = await request(app).post('/api/auth/forgot-password').send({ email: { $gt: '' } });
    expect([200, 400]).toContain(res2.status); // rejected or generic - never an error, never a link
    expect(res2.body.devResetUrl).toBeUndefined();
  });

  test('/me never returns the password or reset fields', async () => {
    const u = await h.makeUser();
    const res = await request(app).get('/api/auth/me').set(h.bearer(u));
    expect(res.status).toBe(200);
    expect(res.body.password).toBeUndefined();
    expect(res.body.resetPasswordToken).toBeUndefined();
  });
});

describe('forgot / reset password', () => {
  const tokenFrom = (url) => new URL(url).searchParams.get('token');

  test('unknown email gets the same generic response and no link', async () => {
    const known = await h.makeUser();
    const a = await request(app).post('/api/auth/forgot-password').send({ email: known.email });
    const b = await request(app).post('/api/auth/forgot-password').send({ email: 'ghost@iitb.ac.in' });
    expect(a.status).toBe(200);
    expect(b.status).toBe(200);
    expect(b.body.message).toBe(a.body.message);
    expect(b.body.devResetUrl).toBeUndefined();
  });

  test('valid token resets the password, only once, and kills old sessions', async () => {
    const u = await h.makeUser();
    const f = await request(app).post('/api/auth/forgot-password').send({ email: u.email });
    const token = tokenFrom(f.body.devResetUrl);
    expect(token).toHaveLength(64);

    // Only a hash is stored, never the raw token
    const stored = await User.findOne({ email: u.email }).select('+resetPasswordToken +resetPasswordExpire');
    expect(stored.resetPasswordToken).toBe(crypto.createHash('sha256').update(token).digest('hex'));
    expect(stored.resetPasswordToken).not.toBe(token);
    expect(stored.resetPasswordExpire.getTime()).toBeGreaterThan(Date.now() + 50 * 60 * 1000); // ~1 hour

    expect((await request(app).post('/api/auth/reset-password').send({ token, password: 'short' })).status).toBe(400);

    await new Promise((r) => setTimeout(r, 1100)); // JWT iat has 1s resolution
    const ok = await request(app).post('/api/auth/reset-password').send({ token, password: 'brandNewPass9' });
    expect(ok.status).toBe(200);

    // old password dead, new password works
    expect((await request(app).post('/api/auth/login').send({ email: u.email, password: u.password })).status).toBe(400);
    expect((await request(app).post('/api/auth/login').send({ email: u.email, password: 'brandNewPass9' })).status).toBe(200);

    // old session token no longer valid
    expect((await request(app).get('/api/auth/me').set(h.bearer(u))).status).toBe(401);

    // reused token fails
    const again = await request(app).post('/api/auth/reset-password').send({ token, password: 'anotherPass99' });
    expect(again.status).toBe(400);
  });

  test('expired token is rejected', async () => {
    const u = await h.makeUser();
    const f = await request(app).post('/api/auth/forgot-password').send({ email: u.email });
    const token = tokenFrom(f.body.devResetUrl);
    await User.updateOne({ email: u.email }, { resetPasswordExpire: new Date(Date.now() - 1000) });
    const res = await request(app).post('/api/auth/reset-password').send({ token, password: 'brandNewPass9' });
    expect(res.status).toBe(400);
  });

  test('garbage token is rejected; legacy direct-reset route is gone', async () => {
    const res = await request(app).post('/api/auth/reset-password').send({ token: 'abc', password: 'brandNewPass9' });
    expect(res.status).toBe(400);
    const legacy = await request(app).post('/api/auth/reset-password-direct').send({ email: 'a@b.com', password: 'brandNewPass9' });
    expect(legacy.status).toBe(404);
  });
});

describe('CORS & headers', () => {
  test('unknown browser origins are rejected', async () => {
    const res = await request(app).get('/health').set('Origin', 'https://evil.example');
    expect(res.status).toBe(403);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
  test('allowed origin and origin-less requests pass', async () => {
    const ok = await request(app).get('/health').set('Origin', 'http://localhost:3000');
    expect(ok.status).toBe(200);
    expect(ok.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect((await request(app).get('/health')).status).toBe(200);
  });
  test('security headers are present', async () => {
    const res = await request(app).get('/health');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});
