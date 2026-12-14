// Fuzz: send hostile / malformed input to EVERY route as a user, an admin and an anonymous caller.
// The server must never answer 5xx (= unhandled bug / crash) and must never hang.
const fs = require('fs');
const path = require('path');
const h = require('./helpers');
const { request, app } = h;

jest.setTimeout(280000);

// ---- discover routes from the router files (so new routes are fuzzed automatically) ----
function discover() {
  const server = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');
  const mounts = {};
  for (const m of server.matchAll(/app\.use\('(\/api\/[a-z]+)'[^;]*?require\('\.\/([a-z]+)\//g)) mounts[m[2]] = m[1];
  const routes = [];
  for (const mod of Object.keys(mounts)) {
    const file = path.join(__dirname, '..', mod, `${mod}.routes.js`);
    if (!fs.existsSync(file)) continue;
    const src = fs.readFileSync(file, 'utf8');
    for (const m of src.matchAll(/router\.(get|post|put|patch|delete)\(\s*['"]([^'"]*)['"]/g)) {
      routes.push({ method: m[1], path: mounts[mod] + (m[2] === '/' ? '' : m[2]) });
    }
  }
  return routes;
}

// Routes that need a geospatial index/operator the test database does not provide.
const GEO_ONLY = ['/api/ride/nearby-suggestions', '/api/ride/no-match-suggest', '/api/alerts/:id/check'];

const PARAMS = ['not-an-id', '507f1f77bcf86cd799439011', '%00', '%24ne', 'a'.repeat(300)];
const BODIES = [
  {}, { a: 1 }, null,
  { rideId: { $ne: null }, bookingId: { $gt: '' }, userId: { $where: '1' } },
  { rideId: [1, 2], status: { $gt: '' }, email: ['a@b.c'], token: {} },
  { email: 123, password: [], name: {}, phone: true, role: ['admin'] },
  { content: 'x'.repeat(5000), message: 'y'.repeat(5000), description: 'z'.repeat(5000), reason: 'r'.repeat(5000) },
  { pickup: 'x', drop: 5, coordinates: 'x', latitude: 'a', longitude: {}, seats: 'many', rating: 'abc', costPerSeat: '1e999', date: 'nope', time: 99 },
  { key: {}, value: 'x'.repeat(20000), emergencyContact: {}, evidence: 'notarray', status: 7 },
  { 'a.b': 1, '$set': { role: 'admin' }, __proto__: { admin: true }, constructor: { prototype: { x: 1 } } },
];
const QUERIES = ['', '?limit=-5&page=abc', '?limit=999999999&page=-1', '?search[$ne]=1&q[$gt]=a&status[$ne]=x', '?date=notadate&time=99:99&unreadOnly[$ne]=1', '?search=((((&q=%00%00'];

const fill = (p, v) => p.replace(/:[A-Za-z]+/g, v);

let tokens;
beforeAll(async () => {
  await h.connect();
  const user = await h.makeUser({ role: 'both', approved: true });
  const admin = await h.makeAdmin();
  tokens = { user: user.token, admin: admin.token, anon: null };
});
afterAll(h.disconnect);

test('no route ever answers 5xx, whatever it is sent', async () => {
  const routes = discover().filter((r) => !GEO_ONLY.includes(r.path));
  expect(routes.length).toBeGreaterThan(80);   // sanity: discovery worked

  const failures = [];
  let sent = 0;
  const hit = async (r, urlPath, who, body, query) => {
    let req = request(app)[r.method](urlPath + query);
    if (tokens[who]) req = req.set('Authorization', `Bearer ${tokens[who]}`);
    if (body !== undefined && r.method !== 'get') req = req.send(body);
    const res = await req;
    sent += 1;
    if (res.status >= 500) failures.push(`${who.padEnd(5)} ${r.method.toUpperCase().padEnd(6)} ${urlPath}${query}  body=${JSON.stringify(body)?.slice(0, 70)} -> ${res.status} ${JSON.stringify(res.body).slice(0, 90)}`);
  };

  for (const r of routes) {
    for (const who of ['user', 'admin', 'anon']) {
      const paramSet = r.path.includes(':') ? (who === 'anon' ? PARAMS.slice(0, 1) : PARAMS) : [null];
      for (const pv of paramSet) {
        const urlPath = pv === null ? r.path : fill(r.path, pv);
        if (r.method === 'get' || r.method === 'delete') {
          for (const q of (who === 'anon' ? QUERIES.slice(0, 1) : QUERIES)) await hit(r, urlPath, who, undefined, q);
        }
        if (r.method !== 'get') {
          for (const b of (who === 'anon' ? BODIES.slice(0, 2) : BODIES)) await hit(r, urlPath, who, b, '');
        }
      }
    }
  }

  // oversized and malformed bodies
  const big = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{"email":"' + 'a'.repeat(2_000_000) + '"}');
  expect(big.status).toBe(413);
  const bad = await request(app).post('/api/auth/login').set('Content-Type', 'application/json').send('{not json');
  expect(bad.status).toBe(400);
  const text = await request(app).post('/api/ride/create').set('Authorization', `Bearer ${tokens.user}`).set('Content-Type', 'text/plain').send('hello');
  expect(text.status).toBeLessThan(500);

  if (process.env.FUZZ_DUMP) fs.writeFileSync(process.env.FUZZ_DUMP, JSON.stringify(failures));
  console.log(`fuzz: ${routes.length} routes, ${sent} hostile requests, ${failures.length} server errors`);
  expect(failures).toEqual([]);
});

test('responses never leak stack traces, file paths or password hashes', async () => {
  const res = await request(app).get('/api/ride/zzz').set('Authorization', `Bearer ${tokens.user}`);
  const text = JSON.stringify(res.body) + JSON.stringify(res.headers);
  expect(text).not.toMatch(/node_modules|\/home\/|at .*\.js:\d+|\$2[aby]\$/);
});
