# 🚗 FreeWheels

**A college-only carpooling platform.** Students with a spare seat post rides; students who need a ride search, book and track them, restricted to verified members of the same campus. Includes KYC verification, live tracking, an SOS safety system, ride chat, a college community feed and an admin console.

---

## ✨ Features

| Area | What it does |
|------|--------------|
| **Rides** | Post rides (one-off or **recurring**: daily / weekdays / weekly), geo-search, nearby suggestions, auto fare suggestion by distance and vehicle |
| **Bookings** | Request seats (atomic seat reservation), provider accepts/rejects, seeker can cancel, notifications on every step |
| **College-only** | Sign-up needs a college email; rides, search, community and chat are scoped to your college |
| **KYC** | Aadhaar + college ID (+ licence and vehicle number for drivers). Documents are stored privately and only the owner/admins can view them |
| **Safety** | Pre-ride checklist, **live location sharing**, **SOS** (alerts ride participants and admins in-app; also emails your emergency contact if it is an email address and email is configured), incident reports with evidence |
| **Trust** | Ratings between riders and drivers (only after a completed shared ride) |
| **Real-time** | JWT-authenticated Socket.IO: live location, ride chat, community chat, notifications |
| **Admin** | Stats, users (suspend/block), ride moderation, KYC review, incidents, persistent settings |

## 🧱 Tech stack

React 18 + Vite · Node.js / Express 5 · MongoDB (Mongoose 9, `2dsphere` indexes) · Socket.IO 4 · JWT + bcrypt · Helmet, express-rate-limit, express-validator · Cloudinary (optional, private KYC storage) · Resend (password-reset email) · Geoapify (location search) · Jest + Supertest + Vitest + Testing Library

## 📁 Structure

```
backend/
  server.js            Express + Socket.IO (exports app for tests)
  config/              db, jwt, mailer, cloudinary, kycStorage, collegeDomains, utils
  middleware/          auth, requireAdmin, rideAccess, idParams, sanitize, validate
  <module>/            *.model.js · *.controller.js · *.routes.js
                       auth users rides bookings ratings kyc tracking chat community
                       notifications sos incidents alerts location admin
  scripts/             normalize-emails.js · migrateKyc.js · backfill-ride-college.js
  tests/               Jest + Supertest suites (+ tests/ab/probes.js, the A/B attack probes)
frontend/
  src/                 App.jsx · pages/ · components/ · context/ · hooks/ · services/api.js · utils/
  tests/               Vitest suites (+ tests/contract/, which needs a running backend)
```

## 🚀 Getting started

**Prerequisites:** Node.js **20.19 or newer** (22 LTS recommended - Mongoose 9 requires it), and MongoDB (a free [Atlas](https://www.mongodb.com/atlas) cluster or a local install).

```bash
# backend
cd backend && npm install
cp .env.example .env        # Windows PowerShell: copy .env.example .env   - then fill it in (see below)
npm run dev                 # http://localhost:5000  (GET /health)

# frontend (new terminal)
cd frontend && npm install
cp .env.example .env        # Windows PowerShell: copy .env.example .env   (VITE_API_URL=http://localhost:5000)
npm run dev                 # http://localhost:3000
```

Production build: `cd frontend && npm run build`.

## 🔐 Environment variables

**Backend (`backend/.env`)**

| Variable | Required | Purpose |
|----------|----------|---------|
| `MONGODB_URI` | prod | MongoDB connection string |
| `JWT_SECRET` | prod | Signs login tokens. The server refuses to start in production without it |
| `ADMIN_KEY` | prod | Secret needed to register an admin account (compared in constant time) |
| `FRONTEND_URL` | prod | Allowed browser origin(s), comma-separated. **Any other origin is rejected** (CORS and Socket.IO) |
| `NODE_ENV` | prod | Set to `production` |
| `RESEND_API_KEY`, `EMAIL_FROM` | recommended | Sends password-reset emails. Without a key the reset link is printed to the server console (non-production only) |
| `CLOUDINARY_CLOUD_NAME/API_KEY/API_SECRET` | optional | Store KYC documents as private (authenticated) Cloudinary assets. Without them documents are kept in MongoDB |
| `GEOAPIFY_API_KEY` | optional | Better location search |
| `PORT` | no | Defaults to 5000 |

**Frontend:** `VITE_API_URL` (the only variable the app reads).

## 🔑 Password reset flow

1. `POST /api/auth/forgot-password { email }` always returns the same generic message (never reveals whether the email exists). If the account exists, a 32-byte random token is generated; **only its SHA-256 hash** and a **1-hour expiry** are stored, and an email with `…/reset-password?token=<raw token>` is sent.
2. The link opens the app, which removes the token from the address bar and shows the reset form.
3. `POST /api/auth/reset-password { token, password }` hashes the token, requires an unexpired match, enforces **≥ 8 characters**, saves the bcrypt hash, clears the token (single use) and stamps `passwordChangedAt`, which **invalidates every token issued before** (including Socket.IO sessions).

The old `/api/auth/reset-password-direct` route no longer exists.

## 🛡️ Security summary

- Helmet headers; strict CORS (browser origins must be in `FRONTEND_URL`); register, forgot-password and reset-password are each limited to 10 requests / 15 min / IP and login to 10 **failed** attempts / 15 min / IP (each endpoint has its own counter); the rest of `/api` is limited to 300 / min.
- Input validation (express-validator) on auth, plus type/range checks on rides, bookings, ratings, SOS, incidents, alerts; NoSQL operator injection (`$ne`, dotted keys) stripped from body/query/params; no user input is ever used to build a RegExp.
- Emails stored lowercase and matched exactly. `password`, reset-token fields are `select: false` and never returned.
- Every resource is authorised per object: only the ride provider answers bookings or edits/starts/completes rides; only the booker cancels; tracking, chat, SOS, incidents and ride status are limited to ride participants and admins; all admin routes require the admin role.
- KYC documents are never publicly addressable: `GET /api/kyc/document/:userId/:docType` requires a token and serves only the owner or an admin; lists contain paths, not image data.
- Profile updates are whitelisted (name, phone, emergency contact) - roles and KYC status can't be self-assigned.
- Socket.IO connections must present a valid JWT; rooms are assigned server-side and `join-ride` verifies membership.
- Request logs contain method, path and status only (no query strings, tokens or bodies).

## 🧪 Tests

```bash
cd backend  && npm test              # 80 backend tests (Jest + Supertest, in-memory MongoDB; the first run downloads a MongoDB binary, ~100 MB)
cd frontend && npm test              # 236 frontend tests (Vitest + Testing Library)
cd frontend && VITE_API_URL=http://localhost:5000 TEST_ADMIN_KEY=<ADMIN_KEY> npm run test:contract   # needs a running backend
```

Includes auth, password reset, CORS, injection, authorization for every module, sockets, concurrency, a fuzz test over every route, a render test of every page for every role, and an A/B probe script that compares two versions of the backend.
**See [TESTING.md](TESTING.md) for the results and, importantly, for what was not verified** (real MongoDB atomicity and geo-queries, real browsers, real third-party services).

## 🔌 API overview

All routes are under `/api` and need `Authorization: Bearer <token>` unless noted.

| Prefix | Notable endpoints |
|--------|-------------------|
| `/auth` | `POST /register`, `POST /login`, `GET /me`, `POST /forgot-password`, `POST /reset-password` *(public)* |
| `/users` | `GET/PUT /profile` |
| `/ride` | `POST /create`, `GET /search`, `GET /my`, `GET/PUT/DELETE /:id`, `GET /:id/status`, `POST /:id/{checklist,start,pickup,drop,complete,cancel}`, `GET /recurring/:id/instances` |
| `/booking` | `POST /request`, `GET /my`, `GET /requests`, `PUT /respond`, `PUT /:id/cancel` |
| `/ratings` | `POST /add`, `GET /ride/:rideId`, `GET /:userId` |
| `/kyc` | `POST /submit`, `GET /status`, `GET /document/:userId/:docType`, admin: `GET /admin/pending`, `POST /admin/review` |
| `/tracking` | `POST /update`, `GET /:rideId`, `POST /end` |
| `/sos` | `POST /trigger`, `PUT /contacts`, `GET /ride/:rideId/active`, `POST /:id/{acknowledge,resolve}`, admin: `GET /admin/all` |
| `/incidents` | `POST /report`, `POST /:id/evidence`, `GET /my`; admin: `GET /all`, `PUT /:id/status`, `POST /:id/export` |
| `/alerts` · `/notifications` · `/community` · `/chat` · `/location` · `/admin` | see route files |

**Socket.IO** (auth: `io(url, { auth: { token } })`): client → `join-ride`, `send-message`, `join-college-chat`, `send-community-message`; server → `locationUpdate`, `rideStarted/Completed/Cancelled`, `sosTriggered/Acknowledged/Resolved`, `adminSOSAlert` (admins only), `receive-message`, `receive-community-message`, `app-notification`, `booking-response`, `new-booking`.

## ☁️ Deploying (Render)

Set on the **API service**: `NODE_ENV=production`, `MONGODB_URI`, `JWT_SECRET`, `ADMIN_KEY`, `FRONTEND_URL` (your frontend's exact origin, e.g. `https://freewheels.onrender.com`), `RESEND_API_KEY`, `EMAIL_FROM`, `GEOAPIFY_API_KEY`, and the three `CLOUDINARY_*` values. Frontend build: `VITE_API_URL=<your API url>`; keep `public/_redirects` for SPA routing.

### One-time migration when upgrading an existing database

```bash
cd backend
node scripts/normalize-emails.js        # lower-case existing emails (reports duplicates, never deletes)
node scripts/migrateKyc.js              # move legacy base64 KYC docs into private Cloudinary storage
# ratings: allow a provider to rate each passenger of a ride (run once in Atlas > Browse Collections > ratings > Indexes: delete the index named rideId_1_reviewer_1)
node scripts/backfill-ride-college.js   # rides created before college scoping get their provider's college
```

Bookings now have a **unique index on (ride, seeker)** (stops double-click duplicates). It is built automatically on start-up; if your old data already contains two bookings by the same person on the same ride, MongoDB cannot build it - delete the duplicates in Atlas (Browse Collections > bookings) and restart.

**Rotate/disable the old public Cloudinary upload preset (`kyc_upload`)**: earlier versions uploaded ID documents from the browser to public URLs. Delete that unsigned preset and treat previously uploaded documents as exposed.

## ⚠️ Known limitations

- Page navigation is state-based (no per-page URLs except `/reset-password`).
- VIT Vellore and VIT Chennai share one email domain, so the domain check cannot tell them apart.
- Push notifications (FCM) are not implemented; notifications are in-app, real-time via Socket.IO.
- SOS emails the emergency contact only when it is an email address and `RESEND_API_KEY` is set; a phone number is shown to the user to call.

## 📄 License

ISC - see [LICENSE](LICENSE).
