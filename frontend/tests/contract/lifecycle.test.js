// Drives the REAL frontend API client (src/services/api.js) against a REAL running backend + database.
// Run with:  VITE_API_URL=http://localhost:5055 npm run test:contract   (see tests/contract/README in package scripts)
import { describe, test, expect, beforeAll } from 'vitest';
import * as api from '../../src/services/api.js';

URL.createObjectURL = URL.createObjectURL || (() => 'blob:contract-test');
URL.revokeObjectURL = URL.revokeObjectURL || (() => {});

const BASE = (process.env.VITE_API_URL || 'http://localhost:5000').replace(/\/$/, '');
const ADMIN_KEY = process.env.TEST_ADMIN_KEY || 'contract-admin-key';
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const stamp = Date.now();
let n = 0;

// switch the client to a different logged-in user (the client keeps one session in localStorage)
const as = (u) => { api.setToken(u.token); api.setUser(u.user); };
const raw = async (method, path, token, body) => {
  const res = await fetch(`${BASE}/api${path}`, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};
async function signUp({ role = 'seeker', college = 'IIT Bombay' } = {}) {
  n += 1;
  const email = `c${stamp}_${n}@iitb.ac.in`;
  const data = await api.register({ name: `Contract ${role} ${n}`, email, password: 'password123', phone: `9${String(stamp).slice(-5)}${String(10000 + n)}`.slice(0, 10), role, college });
  return { token: data.token, user: data.user, email, password: 'password123' };
}

let admin, provider, seeker, stranger, ride, booking;

beforeAll(async () => {
  const r = await api.register({ name: 'Contract Admin', email: `admin${stamp}@x.com`, password: 'adminpass123', phone: '9000000099', role: 'admin', adminKey: ADMIN_KEY });
  admin = { token: r.token, user: r.user };
  provider = await signUp({ role: 'provider' });
  seeker = await signUp();
  stranger = await signUp();
});

describe('accounts', () => {
  test('login + getMe + profile through the client', async () => {
    api.removeToken();
    const res = await api.login({ email: seeker.email, password: seeker.password });
    expect(res.token).toBeTruthy();
    expect(res.user._id).toBeTruthy();            // the frontend reads user._id
    api.setToken(res.token);
    const me = await api.getMe();
    expect(me.email).toBe(seeker.email);
    expect(me.id).toBeTruthy();
    expect(me.password).toBeUndefined();
    const updated = await api.updateProfile({ name: 'Renamed Seeker', role: 'admin' });
    expect(updated.name).toBe('Renamed Seeker');
    expect(updated.role).toBe('seeker');           // privilege escalation attempt ignored
  });

  test('wrong password gives a readable error', async () => {
    await expect(api.login({ email: seeker.email, password: 'nope-nope-1' })).rejects.toThrow(/Incorrect email or password/);
  });

  test('forgot -> reset -> login with the new password', async () => {
    const u = await signUp();
    const f = await api.forgotPassword(u.email);
    expect(f.message).toMatch(/If an account exists/);
    const token = new URL(f.devResetUrl).searchParams.get('token');
    await new Promise((r) => setTimeout(r, 1100));
    await api.resetPassword(token, 'brandNewPass9');
    await expect(api.resetPassword(token, 'anotherPass99')).rejects.toThrow(/invalid or has expired/);   // single use
    await expect(api.login({ email: u.email, password: u.password })).rejects.toThrow();
    expect((await api.login({ email: u.email, password: 'brandNewPass9' })).token).toBeTruthy();
    const unknown = await api.forgotPassword('ghost@iitb.ac.in');
    expect(unknown.message).toBe(f.message);       // identical reply: no account enumeration
    expect(unknown.devResetUrl).toBeUndefined();
  });
});

describe('KYC through the client', () => {
  test('submit, status exposes paths, documents load only with the right token', async () => {
    as(provider);
    const res = await api.submitKyc({ aadharUrl: PNG, collegeIdCardUrl: PNG, drivingLicenseUrl: PNG, vehicleNumber: 'KA01AB1234' });
    expect(res.kycStatus).toBe('pending');
    const st = await api.getKycStatus();
    expect(st.documents.aadhar).toBe(`/api/kyc/document/${provider.user.id}/aadhar`);
    expect(JSON.stringify(st)).not.toContain('base64');
    expect(await api.fetchAuthImage(st.documents.aadhar)).toMatch(/^blob:/);

    as(stranger);
    await expect(api.fetchAuthImage(st.documents.aadhar)).rejects.toThrow(/403/);
    api.removeToken();
    await expect(api.fetchAuthImage(st.documents.aadhar)).rejects.toThrow(/401/);

    const approved = await raw('PUT', `/admin/kyc/${provider.user.id}`, admin.token, { status: 'approved' });
    expect(approved.status).toBe(200);
  });
});

describe('ride lifecycle through the client', () => {
  test('create (recurring) -> search -> book -> accept -> cancel -> rebook', async () => {
    as(provider);
    const date = new Date(Date.now() + 864e5); date.setHours(10, 0, 0, 0);
    const created = await api.createRide({
      pickup: { coordinates: [72.8777, 19.076], address: 'Main Gate' }, drop: { coordinates: [72.8656, 19.0896], address: 'Powai' },
      date: date.toISOString(), time: '10:00', seatsAvailable: 3, costPerSeat: 60,
      isRecurring: true, recurringPattern: { frequency: 'daily', occurrences: 3 },
    });
    ride = created.ride;
    expect(created.recurringCreated).toBe(2);
    expect((await api.getMyRides()).length).toBe(3);

    as(seeker);
    const found = await api.searchRides({});
    expect(Array.isArray(found) ? found.some((r) => r._id === ride._id) : false).toBe(true);
    as(stranger);
    booking = null;
    as(seeker);
    const b = await api.requestBooking(ride._id, 1);
    booking = b.booking;
    expect(booking.status).toBe('pending');
    await expect(api.requestBooking(ride._id, 1)).rejects.toThrow(/already requested/);

    as(provider);
    const reqs = await api.getRideRequests();
    expect(reqs.some((x) => x._id === booking._id)).toBe(true);
    await api.respondBooking(booking._id, 'accepted');

    as(seeker);
    expect((await api.getMyBookings()).find((x) => x._id === booking._id).status).toBe('accepted');
    await api.cancelBooking(booking._id);
    expect((await api.getMyBookings()).find((x) => x._id === booking._id).status).toBe('cancelled');
    const again = await api.requestBooking(ride._id, 1);          // re-requesting after cancelling works
    expect(again.booking._id).toBe(booking._id);
    as(provider);
    await api.respondBooking(booking._id, 'accepted');
  });

  test('notifications reach the right people', async () => {
    as(seeker);
    const list = await api.getNotifications();
    expect(Array.isArray(list)).toBe(true);
    expect(list.some((x) => /booking/i.test(x.type))).toBe(true);
    const { count } = await api.getUnreadNotificationCount();
    expect(count).toBeGreaterThan(0);
    await api.markNotificationRead(list[0]._id);
    await api.markAllNotificationsRead();
    expect((await api.getUnreadNotificationCount()).count).toBe(0);
  });

  test('trip: checklist -> start -> live location -> SOS -> complete -> ratings', async () => {
    as(provider);
    await api.submitChecklist(ride._id, { vehicleInspected: true, emergencyKitReady: true, routeConfirmed: true, contactsNotified: true });
    await api.startRide(ride._id);
    await api.postLocation(ride._id, 19.08, 72.87);

    as(seeker);
    const t = await api.getTracking(ride._id);
    expect(t.locations.at(-1).lat).toBeCloseTo(19.08, 2);
    as(stranger);
    await expect(api.getTracking(ride._id)).rejects.toThrow(/Not authorized/);
    await expect(api.getRideStatus(ride._id)).rejects.toThrow();

    as(seeker);
    await api.saveEmergencyContact('family@example.com');
    expect((await api.getProfile()).emergencyContact).toBe('family@example.com');
    const sos = await api.triggerSOS({ rideId: ride._id, type: 'medical', location: { lat: 19.08, lng: 72.87 } });
    expect(sos.sos.status).toBe('active');
    expect((await api.getActiveSOS(ride._id)).hasActiveSOS).toBe(true);
    await api.resolveSOS(sos.sos._id, { isFalseAlarm: true });
    expect((await api.getActiveSOS(ride._id)).hasActiveSOS).toBe(false);

    as(provider);
    await api.completeRide(ride._id);

    as(seeker);
    const rated = await raw('POST', '/ratings/add', seeker.token, { rideId: ride._id, reviewedUser: provider.user.id, rating: 5, comment: 'Smooth' });
    expect(rated.status).toBe(201);
    expect((await api.getUserRatings(provider.user.id)).length ?? 1).toBeGreaterThan(0);
    const strangerRate = await raw('POST', '/ratings/add', stranger.token, { rideId: ride._id, reviewedUser: provider.user.id, rating: 1 });
    expect(strangerRate.status).toBe(403);
  });
});

describe('real-time through the client', () => {
  test('connectSocket authenticates and receives live location only for the ride room', async () => {
    as(provider);
    const date = new Date(Date.now() + 2 * 864e5); date.setHours(11, 0, 0, 0);
    const r = (await api.createRide({ pickup: { coordinates: [72.87, 19.07], address: 'A' }, drop: { coordinates: [72.86, 19.08], address: 'B' }, date: date.toISOString(), time: '11:00', seatsAvailable: 2, costPerSeat: 40 })).ride;
    as(seeker);
    const bk = (await api.requestBooking(r._id, 1)).booking;
    as(provider);
    await api.respondBooking(bk._id, 'accepted');
    await api.submitChecklist(r._id, { vehicleInspected: true, emergencyKitReady: true, routeConfirmed: true, contactsNotified: true });
    await api.startRide(r._id);

    as(seeker);
    const sock = api.connectSocket();
    await new Promise((res, rej) => { sock.on('connect', res); sock.on('connect_error', rej); setTimeout(() => rej(new Error('socket connect timeout')), 8000); });
    sock.emit('join-ride', r._id);
    await new Promise((res) => setTimeout(res, 500));
    const got = new Promise((res) => { sock.on('locationUpdate', res); setTimeout(() => res(null), 4000); });
    as(provider);
    await api.postLocation(r._id, 19.09, 72.88);
    const evt = await got;
    expect(evt.latitude).toBeCloseTo(19.09, 2);
    sock.close();

    api.setToken('not-a-real-token');
    const bad = api.connectSocket();
    const err = await new Promise((res) => { bad.on('connect_error', res); bad.on('connect', () => res(null)); setTimeout(() => res('timeout'), 5000); });
    expect(String(err.message || err)).toMatch(/Invalid|Authentication|token/i);
    bad.close();
  });
});
