// Renders EVERY page for EVERY role while the API is (a) failing, (b) returning [] and (c) returning {}.
// A page must never crash: it may show an error or an empty state, but React must not throw.
import React from 'react';
import { render, act } from '@testing-library/react';
import { vi, describe, test, expect, beforeEach, afterEach } from 'vitest';

// Only the network is faked - the real api.js client runs in every test.
vi.mock('socket.io-client', () => {
  const sock = { on: vi.fn(), off: vi.fn(), once: vi.fn(), emit: vi.fn(), connect: vi.fn(), disconnect: vi.fn(), removeAllListeners: vi.fn(), close: vi.fn(), connected: false };
  return { io: vi.fn(() => sock), default: vi.fn(() => sock) };
});

beforeEach(() => {
  globalThis.fetch = vi.fn(async (url) => {
    const mode = globalThis.__API_MODE;
    if (mode === 'fail') throw new TypeError('Failed to fetch');
    if (String(url).includes('/location/')) return jsonResponse({ display_name: 'Test Place', label: 'Test Place' });
    return jsonResponse(mode === 'object' ? {} : []);
  });
});
const jsonResponse = (body, status = 200) => ({
  ok: status < 400, status, headers: { get: () => 'application/json' },
  json: async () => body, text: async () => JSON.stringify(body), blob: async () => new Blob(['x']),
});

vi.mock('../src/context/AuthContext.jsx', () => ({
  AuthProvider: ({ children }) => children,
  useAuth: () => ({
    user: globalThis.__USER, loading: false, initDone: true,
    loginUser: vi.fn(), registerUser: vi.fn(), logout: vi.fn(), refreshUser: vi.fn(),
  }),
}));

import LoginPage from '../src/pages/LoginPage.jsx';
import RegisterPage from '../src/pages/RegisterPage.jsx';
import Dashboard from '../src/pages/Dashboard.jsx';
import CreateRide from '../src/pages/CreateRide.jsx';
import SearchRides from '../src/pages/SearchRides.jsx';
import RideDetail from '../src/pages/RideDetail.jsx';
import MyBookings from '../src/pages/MyBookings.jsx';
import ProviderBookings from '../src/pages/ProviderBookings.jsx';
import KYCPage from '../src/pages/KYCPage.jsx';
import AdminDashboard from '../src/pages/AdminDashboard.jsx';
import RatingsPage from '../src/pages/RatingsPage.jsx';
import LiveTracking from '../src/pages/LiveTracking.jsx';
import CommunityPage from '../src/pages/CommunityPage.jsx';
import RouteAlerts from '../src/pages/RouteAlerts.jsx';
import NotificationsPage from '../src/pages/NotificationsPage.jsx';
import IncidentReport from '../src/pages/IncidentReport.jsx';
import AdminSettings from '../src/pages/AdminSettings.jsx';
import ResetPassword from '../src/pages/ResetPassword.jsx';
import Navbar from '../src/components/Navbar.jsx';
import { NotificationProvider } from '../src/context/NotificationContext.jsx';

const PAGES = {
  LoginPage, RegisterPage, Dashboard, CreateRide, SearchRides, RideDetail, MyBookings, ProviderBookings, KYCPage,
  AdminDashboard, RatingsPage, LiveTracking, CommunityPage, RouteAlerts, NotificationsPage, IncidentReport, AdminSettings, ResetPassword,
};
const USERS = {
  seeker:   { _id: 's1', id: 's1', name: 'Sam Seeker', role: 'seeker', college: 'IIT Bombay', email: 's@iitb.ac.in', kycStatus: 'approved' },
  provider: { _id: 'p1', id: 'p1', name: 'Pia Provider', role: 'provider', college: 'IIT Bombay', email: 'p@iitb.ac.in', kycStatus: 'approved' },
  both:     { _id: 'b1', id: 'b1', name: 'Bo Both', role: 'both', college: 'IIT Bombay', email: 'b@iitb.ac.in', kycStatus: 'pending' },
  admin:    { _id: 'a1', id: 'a1', name: 'Ada Admin', role: 'admin', email: 'a@x.com' },
};
const RIDE = { _id: '507f1f77bcf86cd799439011', pickup: { address: 'A', coordinates: [77.5, 12.9] }, drop: { address: 'B', coordinates: [77.6, 13] }, date: new Date().toISOString(), time: '10:00', seatsAvailable: 2, costPerSeat: 50, status: 'active', providerId: { _id: 'p1', name: 'Pia' } };

let errors;
beforeEach(() => {
  errors = [];
  vi.spyOn(console, 'error').mockImplementation((...a) => errors.push(a.map(String).join(' ')));
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

const FATAL = /Rendered (fewer|more) hooks|Invalid hook call|Cannot read properties of (undefined|null)|is not defined|is not a function|The above error occurred|Maximum update depth/;

for (const mode of ['fail', 'array', 'object']) {
  describe(`every page, API mode = ${mode}`, () => {
    for (const [role, user] of Object.entries(USERS)) {
      for (const [name, Page] of Object.entries(PAGES)) {
        test(`${name} as ${role}`, async () => {
          globalThis.__API_MODE = mode;
          globalThis.__USER = ['LoginPage', 'RegisterPage', 'ResetPassword'].includes(name) ? null : user;
          const navigate = vi.fn();
          await act(async () => {
            render(<NotificationProvider><Page navigate={navigate} rideId={RIDE._id} ride={RIDE} token="abc" /></NotificationProvider>);
          });
          await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
          const fatal = errors.filter((e) => FATAL.test(e));
          expect(fatal, fatal.join('\n').slice(0, 600)).toEqual([]);
        });
      }
    }
  });
}

describe('navbar', () => {
  test.each(Object.keys(USERS))('renders for %s', async (role) => {
    globalThis.__API_MODE = 'array';
    globalThis.__USER = USERS[role];
    await act(async () => { render(<NotificationProvider><Navbar navigate={vi.fn()} currentPage="dashboard" /></NotificationProvider>); });
    expect(errors.filter((e) => FATAL.test(e))).toEqual([]);
  });
});
