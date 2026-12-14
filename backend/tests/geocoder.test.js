// The geocoder must never stall the app when the third-party service hangs or is unreachable.
process.env.NODE_ENV = 'test';
delete process.env.GEOAPIFY_API_KEY;
const geocoder = require('../location/geocoder');

describe('geocoder resilience', () => {
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; geocoder._reset(); });

  test('a hanging provider times out quickly and falls back to coordinates', async () => {
    global.fetch = (url, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
    const start = Date.now();
    const name = await geocoder.reverse(12.9716, 77.5946);
    expect(Date.now() - start).toBeLessThan(6000);
    expect(name).toBe('12.9716°N, 77.5946°E');
  });

  test('after repeated failures the provider is skipped (no more waiting)', async () => {
    let calls = 0;
    global.fetch = () => { calls += 1; return Promise.reject(new Error('ECONNRESET')); };
    await geocoder.reverse(10.1, 77.1);
    await geocoder.reverse(10.2, 77.2);
    const before = calls;
    const start = Date.now();
    await Promise.all(Array.from({ length: 25 }, (_, i) => geocoder.reverse(11 + i * 0.01, 77)));
    expect(calls).toBe(before);              // breaker open: provider not called again
    expect(Date.now() - start).toBeLessThan(500);
  });

  test('successful answers are cached', async () => {
    let calls = 0;
    global.fetch = () => { calls += 1; return Promise.resolve({ ok: true, json: async () => ({ features: [{ properties: { name: 'Gate 2', city: 'Pune' } }] }) }); };
    expect(await geocoder.reverse(18.5204, 73.8567)).toBe('Gate 2, Pune');
    expect(await geocoder.reverse(18.5204, 73.8567)).toBe('Gate 2, Pune');
    expect(calls).toBe(1);
  });
});
