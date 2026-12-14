// Geocoding helpers with short timeouts, a cache and a circuit breaker, so a slow or unreachable
// third-party service can never stall the app (each lookup used to wait 10 s, which also clogged
// the browser's per-host connection limit and blocked unrelated API calls).

const TIMEOUT_MS = 3500;
const FAIL_THRESHOLD = 2;            // consecutive failures before the provider is skipped
const COOLDOWN_MS = 5 * 60 * 1000;   // how long a failing provider is skipped
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const CACHE_MAX = 2000;

const breakers = {};                  // provider -> { fails, openUntil }
const reverseCache = new Map();       // "lat,lng" -> { value, expires }
const inFlight = new Map();           // "lat,lng" -> Promise

const isOpen = (name) => (breakers[name]?.openUntil || 0) > Date.now();
const recordSuccess = (name) => { breakers[name] = { fails: 0, openUntil: 0 }; };
const recordFailure = (name) => {
  const b = breakers[name] || { fails: 0, openUntil: 0 };
  b.fails += 1;
  if (b.fails >= FAIL_THRESHOLD) {
    b.openUntil = Date.now() + COOLDOWN_MS;
    console.warn(`⚠️  ${name} geocoding unreachable - skipping it for ${COOLDOWN_MS / 60000} min`);
  }
  breakers[name] = b;
};

async function fetchJson(url, name) {
  if (isOpen(name)) return null;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal });
    if (!res.ok) {
      if (res.status >= 500) recordFailure(name);
      return null;
    }
    const data = await res.json();
    recordSuccess(name);
    return data;
  } catch (_) {
    recordFailure(name);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const hasGeoapify = () => !!process.env.GEOAPIFY_API_KEY;

async function search(q) {
  let results = [];

  if (hasGeoapify()) {
    const data = await fetchJson(
      'https://api.geoapify.com/v1/geocode/autocomplete?' + new URLSearchParams({
        text: q, apiKey: process.env.GEOAPIFY_API_KEY, limit: 8, filter: 'countrycode:in',
      }), 'geoapify');
    results = (data?.features || []).map((p) => ({
      display_name: p.properties.formatted,
      lat: Number(p.properties.lat.toFixed(5)),
      lng: Number(p.properties.lon.toFixed(5)),
      label: p.properties.name || p.properties.street || p.properties.suburb || p.properties.city ||
             p.properties.county || p.properties.state || p.properties.formatted?.split(',')[0] || 'Location',
    }));
  }

  if (!results.length) {
    const data = await fetchJson(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=8`, 'photon');
    results = (data?.features || []).map((p) => ({
      display_name: [p.properties.name, p.properties.street, p.properties.city, p.properties.state, p.properties.country]
        .filter(Boolean).join(', '),
      lat: Number(p.geometry.coordinates[1].toFixed(5)),
      lng: Number(p.geometry.coordinates[0].toFixed(5)),
      label: p.properties.name || p.properties.street || p.properties.suburb || p.properties.city ||
             p.properties.state || p.properties.country || 'Location',
    }));
  }
  return results;
}

const coordsText = (lat, lng) => `${lat.toFixed(4)}°N, ${lng.toFixed(4)}°E`;

async function lookupReverse(lat, lng) {
  let address = null;

  if (hasGeoapify()) {
    const data = await fetchJson(
      'https://api.geoapify.com/v1/geocode/reverse?' + new URLSearchParams({
        lat, lon: lng, apiKey: process.env.GEOAPIFY_API_KEY,
      }), 'geoapify');
    address = data?.features?.[0]?.properties?.formatted || null;
  }

  if (!address) {
    const data = await fetchJson(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lng}`, 'photon');
    const p = data?.features?.[0]?.properties;
    if (p) address = [p.name, p.street, p.city, p.state].filter(Boolean).join(', ') || null;
  }
  return address;
}

// Returns a human-readable place name, or the coordinates if no service answers. Never throws.
async function reverse(lat, lng) {
  const key = `${lat.toFixed(3)},${lng.toFixed(3)}`;
  const cached = reverseCache.get(key);
  if (cached && cached.expires > Date.now()) return cached.value;
  if (inFlight.has(key)) return inFlight.get(key);

  const p = lookupReverse(lat, lng).then((address) => {
    const value = address || coordsText(lat, lng);
    if (address) {                               // only cache real answers
      if (reverseCache.size >= CACHE_MAX) reverseCache.delete(reverseCache.keys().next().value);
      reverseCache.set(key, { value, expires: Date.now() + CACHE_TTL_MS });
    }
    return value;
  }).finally(() => inFlight.delete(key));

  inFlight.set(key, p);
  return p;
}

module.exports = { search, reverse, coordsText, _reset: () => { reverseCache.clear(); Object.keys(breakers).forEach((k) => delete breakers[k]); } };
