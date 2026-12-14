// Regression tests: each one pins a bug that was found and fixed, so it cannot silently return.
import React from 'react';
import { render, screen, act, waitFor, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { vi, describe, test, expect, beforeEach, afterEach } from 'vitest';

vi.mock('socket.io-client', () => {
  const sock = { on: vi.fn(), off: vi.fn(), once: vi.fn(), emit: vi.fn(), disconnect: vi.fn(), removeAllListeners: vi.fn(), close: vi.fn() };
  return { io: vi.fn(() => sock) };
});
vi.mock('../src/context/AuthContext.jsx', () => ({
  AuthProvider: ({ children }) => children,
  useAuth: () => ({ user: globalThis.__USER, loading: false, loginUser: vi.fn(), registerUser: vi.fn(), logout: vi.fn() }),
}));

import * as api from '../src/services/api.js';
import RideCard from '../src/components/RideCard.jsx';
import MyBookings from '../src/pages/MyBookings.jsx';
import ResetPassword from '../src/pages/ResetPassword.jsx';
import LoginPage from '../src/pages/LoginPage.jsx';
import AuthImage from '../src/components/AuthImage.jsx';
import { calculateCostPerSeat, distanceKm } from '../src/utils/FareCalculator.js';
import { fileToDataUrl } from '../src/utils/imageUtils.js';

const json = (body, status = 200) => ({ ok: status < 400, status, json: async () => body, blob: async () => new Blob(['img']) });
const RIDE = { _id: 'r1', pickup: { address: 'Gate', coordinates: [77.5, 12.9] }, drop: { address: 'Lake', coordinates: [77.6, 13] },
  date: new Date(Date.now() + 864e5).toISOString(), time: '10:00', seatsAvailable: 2, costPerSeat: 50, status: 'active', providerId: { _id: 'p', name: 'Pia' } };

beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
  globalThis.fetch = vi.fn(async () => json([]));
});
afterEach(() => vi.restoreAllMocks());

describe('RideCard (crashed the Search page when the last seat was booked)', () => {
  test('re-rendering with 0 seats left hides the card instead of throwing "fewer hooks"', () => {
    const { rerender, container } = render(<RideCard ride={RIDE} onView={vi.fn()} onBook={vi.fn()} />);
    expect(container.firstChild).not.toBeNull();
    expect(() => rerender(<RideCard ride={{ ...RIDE, seatsAvailable: 0 }} onView={vi.fn()} onBook={vi.fn()} />)).not.toThrow();
    expect(container.firstChild).toBeNull();
    expect(() => rerender(<RideCard ride={{ ...RIDE, seatsAvailable: 3 }} onView={vi.fn()} onBook={vi.fn()} />)).not.toThrow();
    expect(container.firstChild).not.toBeNull();
  });
});

describe('role guards run before any hook (logging out / role change must not crash a page)', () => {
  test('MyBookings: seeker -> provider -> seeker -> logged out', async () => {
    const seeker = { _id: 's', role: 'seeker', college: 'X' };
    globalThis.__USER = seeker;
    let view;
    await act(async () => { view = render(<MyBookings navigate={vi.fn()} />); });
    for (const u of [{ ...seeker, role: 'provider' }, seeker, null, seeker]) {
      globalThis.__USER = u;
      await act(async () => { view.rerender(<MyBookings navigate={vi.fn()} />); });
    }
    const hookErrors = console.error.mock.calls.map((c) => c.join(' ')).filter((m) => /hooks/i.test(m));
    expect(hookErrors).toEqual([]);
  });
});

describe('ResetPassword page', () => {
  test('without a token it explains the link is invalid', () => {
    render(<ResetPassword navigate={vi.fn()} />);
    expect(screen.getByText(/Invalid reset link/i)).toBeInTheDocument();
  });

  test('validates length and confirmation, then calls the API with the token', async () => {
    const calls = [];
    globalThis.fetch = vi.fn(async (url, opts) => { calls.push([String(url), JSON.parse(opts.body)]); return json({ message: 'ok' }); });
    const user = userEvent.setup();
    render(<ResetPassword navigate={vi.fn()} token="tok123" />);
    const [pw, confirm] = [screen.getByPlaceholderText('Enter New Password'), screen.getByPlaceholderText('Confirm Password')];
    const submit = screen.getByRole('button', { name: /Reset Password/i });

    await user.type(pw, 'short'); await user.type(confirm, 'short'); await user.click(submit);
    expect(screen.getAllByText(/at least 8 characters/i)).toHaveLength(2);   // always-visible hint + the error
    expect(calls).toHaveLength(0);

    await user.clear(pw); await user.clear(confirm);
    await user.type(pw, 'longenough1'); await user.type(confirm, 'different11'); await user.click(submit);
    expect(screen.getByText(/do not match/i)).toBeInTheDocument();
    expect(calls).toHaveLength(0);

    await user.clear(confirm); await user.type(confirm, 'longenough1'); await user.click(submit);
    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0][0]).toMatch(/\/api\/auth\/reset-password$/);
    expect(calls[0][1]).toEqual({ token: 'tok123', password: 'longenough1' });
    expect(await screen.findByText(/Password Updated/i)).toBeInTheDocument();
  });

  test('shows the server error for an expired link', async () => {
    globalThis.fetch = vi.fn(async () => json({ message: 'Reset link is invalid or has expired' }, 400));
    const user = userEvent.setup();
    render(<ResetPassword navigate={vi.fn()} token="old" />);
    await user.type(screen.getByPlaceholderText('Enter New Password'), 'longenough1');
    await user.type(screen.getByPlaceholderText('Confirm Password'), 'longenough1');
    await user.click(screen.getByRole('button', { name: /Reset Password/i }));
    expect(await screen.findByText(/invalid or has expired/i)).toBeInTheDocument();
  });
});

describe('Login page - forgot password', () => {
  test('sends the request and shows a generic confirmation (plus the dev link when provided)', async () => {
    globalThis.__USER = null;
    globalThis.fetch = vi.fn(async () => json({ message: 'If an account exists...', devResetUrl: 'http://localhost:3000/reset-password?token=abc' }));
    const user = userEvent.setup();
    render(<LoginPage navigate={vi.fn()} />);
    await user.click(screen.getByText(/Forgot/i));
    await user.type(screen.getByPlaceholderText('you@college.edu'), 'me@iitb.ac.in');
    await user.click(screen.getByRole('button', { name: /Continue/i }));
    expect(await screen.findByText(/reset link is on its way/i)).toBeInTheDocument();
    expect(screen.getByText(/open reset link/i)).toHaveAttribute('href', expect.stringContaining('token=abc'));
    expect(globalThis.fetch.mock.calls[0][0]).toMatch(/\/api\/auth\/forgot-password$/);
  });

  test('shows an error if the request fails', async () => {
    globalThis.__USER = null;
    globalThis.fetch = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    const user = userEvent.setup();
    render(<LoginPage navigate={vi.fn()} />);
    await user.click(screen.getByText(/Forgot/i));
    await user.type(screen.getByPlaceholderText('you@college.edu'), 'me@iitb.ac.in');
    await user.click(screen.getByRole('button', { name: /Continue/i }));
    expect(await screen.findByText(/Failed to fetch|Could not send/i)).toBeInTheDocument();
  });
});

describe('API client', () => {
  test('list endpoints always return arrays, even for odd responses', async () => {
    globalThis.fetch = vi.fn(async () => json({ message: 'weird' }));
    for (const fn of ['getMyBookings', 'getMyRides', 'getRideRequests', 'getMyAlerts', 'getMyIncidents', 'getAllIncidents']) {
      expect(await api[fn]()).toEqual([]);
    }
    expect(await api.getNotifications()).toEqual([]);
  });

  test('sends the bearer token and surfaces server messages as errors', async () => {
    api.setToken('abc.def');
    globalThis.fetch = vi.fn(async () => json({ message: 'Not allowed' }, 403));
    await expect(api.getMe()).rejects.toThrow('Not allowed');
    expect(globalThis.fetch.mock.calls[0][1].headers.Authorization).toBe('Bearer abc.def');
  });

  test('location search falls back instead of throwing when the backend is unreachable (was a ReferenceError)', async () => {
    globalThis.fetch = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    const res = await api.searchLocation('Indiranagar');
    expect(Array.isArray(res)).toBe(true);
  });

  test('reverse geocoding falls back to coordinates and caches answers', async () => {
    globalThis.fetch = vi.fn(async () => { throw new TypeError('Failed to fetch'); });
    const r = await api.reverseGeocode(12.9716, 77.5946);
    expect(r.label).toMatch(/12\.9716/);
    globalThis.fetch = vi.fn(async () => json({ display_name: 'MG Road', label: 'MG Road' }));
    expect((await api.reverseGeocode(11.1, 76.1)).label).toBe('MG Road');
    await api.reverseGeocode(11.1, 76.1);
    expect(globalThis.fetch).toHaveBeenCalledTimes(1);   // second call served from cache
  });

  test('the old reset-password-direct call no longer exists', () => {
    expect(api.resetPasswordDirect).toBeUndefined();
    expect(typeof api.forgotPassword).toBe('function');
    expect(typeof api.resetPassword).toBe('function');
  });
});

describe('AuthImage (KYC documents are fetched with the token, never from a public URL)', () => {
  test('requests the document with an Authorization header and renders it', async () => {
    api.setToken('tok-1');
    globalThis.fetch = vi.fn(async () => json({}));
    render(<AuthImage path="/api/kyc/document/u1/aadhar" alt="doc" />);
    const img = await screen.findByAltText('doc');
    expect(img.getAttribute('src')).toMatch(/^blob:/);
    const [url, opts] = globalThis.fetch.mock.calls[0];
    expect(String(url)).toMatch(/\/api\/kyc\/document\/u1\/aadhar$/);
    expect(opts.headers.Authorization).toBe('Bearer tok-1');
  });
  test('calls onError when the document cannot be loaded', async () => {
    globalThis.fetch = vi.fn(async () => json({}, 403));
    const onError = vi.fn();
    render(<AuthImage path="/api/kyc/document/u2/aadhar" alt="doc" onError={onError} />);
    await waitFor(() => expect(onError).toHaveBeenCalled());
  });
});

describe('utilities', () => {
  test('fare calculator', () => {
    expect(calculateCostPerSeat(0, 0, 0, 0, 'car')).toBe(0);                 // unknown coordinates
    expect(calculateCostPerSeat(12.97, 77.59, 12.97, 77.59, 'car')).toBe(30); // minimum fare
    const far = calculateCostPerSeat(12.97, 77.59, 13.2, 77.7, 'suv');
    expect(far).toBeGreaterThan(calculateCostPerSeat(12.97, 77.59, 13.2, 77.7, 'car'));
    expect(distanceKm(12.97, 77.59, 12.97, 77.59)).toBeCloseTo(0, 5);
    expect(distanceKm(0, 0, 0, 1)).toBeCloseTo(111.19, 0);
  });
  test('image helper refuses non-images', async () => {
    await expect(fileToDataUrl(new File(['x'], 'a.pdf', { type: 'application/pdf' }))).rejects.toThrow(/image/i);
    await expect(fileToDataUrl(null)).rejects.toThrow();
  });
});
