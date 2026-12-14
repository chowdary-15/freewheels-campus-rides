# FreeWheels — Production Hardening Changelog

## 1. Files Changed

| File | What Changed |
|---|---|
| `backend/server.js` | Fixed CORS to a strict allowlist (no wildcard fallback), added Helmet, rate limiting (general + auth-specific), Morgan logging, 2mb body limit, removed `global.io`, registered centralized error handlers, added background alert-checking job, added graceful SIGINT/SIGTERM shutdown |
| `backend/package.json` | `main` changed from `index.js` → `server.js`; added `test` script; added `helmet`, `express-rate-limit`, `morgan`, `nodemailer`, `firebase-admin` |
| `backend/middleware/auth.js` | Added `blocked` check (previously only `suspended` was checked — blocked users could still authenticate); fail-fast on missing `JWT_SECRET` in production; standardized response shape |
| `backend/users/users.model.js` | Added `required`, `trim`, `lowercase`, `minLength`/`maxLength`, `enum` validation across all fields; `password` now `select: false`; added `resetPasswordToken`/`resetPasswordExpires`; added indexes on `email`, `phone`, `role`, `college` |
| `backend/bookings/bookings.model.js` | Added indexes on `rideId`, `seekerId`, compound index, `status`; added `max: 10` bound on `seats` |
| `backend/admin/admin.model.js` | Added `trim`/`lowercase` on email, explicit indexes |
| `backend/auth/auth.controller.js` | Added `forgotPassword` and `resetPassword` handlers; explicit `.select('+password')` on login query (needed since password is now hidden by default) |
| `backend/auth/auth.routes.js` | Added `/forgot-password` and `/reset-password` routes |
| `backend/sos/sos.controller.js` | Fully rewritten: standardized `{success, message, data}` responses, uses new `AppError`/`asyncHandler` pattern, delegates to `services/sos.service.js`, fixed missing null-check on second `io.emit()` call |
| `backend/rides/rides.controller.js` | Wired real FCM push notifications (previously `console.log("Would send push notification")` placeholders) |
| `backend/alerts/alerts.controller.js` | Implemented real notification sending in `processAllAlerts()` background job (previously `console.log` placeholder); now accepts `io` parameter |
| `backend/kyc/kyc.controller.js` | Removed dead commented-out code and a debug `console.log` |
| `backend/location/location.routes.js` | Standardized `GOOGLE_MAPS_API_KEY` env var (removed `MAPS_API_KEY` alias) |
| `backend/scripts/normalize-emails.js` | Fixed missing `dotenv.config()` call — script previously failed with `undefined` Mongo URI when run directly |
| `backend/scripts/migrateKyc.js` | Made `dotenv.config()` path explicit so it works regardless of calling directory |
| `backend/.env.example` | Fully rewritten — documents every env var actually used in the codebase (`FRONTEND_URL`, `CLOUDINARY_*`, `EMAIL_USER`/`EMAIL_PASS`, `FIREBASE_SERVICE_ACCOUNT`, `GOOGLE_MAPS_API_KEY`) |
| `.gitignore` | Added `backend/config/firebase-service-account.json` |
| `frontend/src/App.jsx` | Added `reset-password` route; detects `?token=&email=` in URL on load and routes there even for logged-in users |
| `frontend/src/pages/LoginPage.jsx` | `handleForgot` now calls the real backend API instead of faking success; added loading/error states |
| `frontend/src/services/api.js` | Added `forgotPassword()` and `resetPassword()` exports |

## 2. Newly Created Files

| File | Purpose |
|---|---|
| `backend/middleware/errorHandler.js` | `AppError` class, `asyncHandler` wrapper, centralized `errorHandler`/`notFoundHandler` middleware |
| `backend/services/notification.service.js` | Single entry point for notifications across Socket.IO + push + in-app DB record; `sendNotification()`, `sendRideAlert()`, `sendSOSAlert()` |
| `backend/services/fcm.service.js` | `sendPushNotification()` / `sendMulticastPush()` via Firebase Admin SDK; safely no-ops if Firebase isn't configured |
| `backend/services/sos.service.js` | `broadcastSOS()` — fans out emergency alerts to the triggering user, ride room, admin room (Socket.IO + saved Notification per admin), and emergency-contact emails |
| `backend/services/email.service.js` | Shared `sendMail()` using nodemailer/Gmail, used by both forgot-password and SOS emergency emails |
| `backend/config/firebase.js` | Firebase Admin SDK initializer; supports either `FIREBASE_SERVICE_ACCOUNT` env var or a local gitignored JSON key file; returns `null` gracefully if unconfigured |
| `frontend/src/pages/ResetPasswordPage.jsx` | The page a user lands on after clicking the email reset link; validates token/email from URL, sets new password |

## 3. Deleted Files

| File | Reason |
|---|---|
| `backend/auth/auth.model.js` | **Critical bug**: a dead, unused duplicate of the `User` model. Independently registered a Mongoose model named `'User'`, which would throw `OverwriteModelError` if ever accidentally imported alongside the real `users/users.model.js`. Never required anywhere — safe to delete. |

## 4. Bugs Fixed

1. **CORS wildcard bypass** — the origin-check `else` branch still called `callback(null, true)`, silently allowing every origin regardless of the allowlist. Now correctly calls `callback(new Error(...))` for disallowed origins.
2. **`notifications.model.js` contained KYC controller code, not a schema** — every `new Notification({...})` call across `rides`, `bookings`, `ratings`, and `alerts` controllers was instantiating a plain object with no `.save()` method. This was a guaranteed runtime crash the first time any of these flows ran. Rewritten as a proper Mongoose schema matching every field actually used.
3. **Blocked users could still authenticate** — `auth.js` middleware only checked `user.suspended`, never `user.blocked`. Fixed.
4. **`global.io`** — removed entirely; `app.set('io', io)` / `req.app.get('io')` was already used correctly by controllers, only `server.js` needed cleanup.
5. **Dead duplicate `auth.model.js`** — see Deleted Files above.
6. **`normalize-emails.js` migration script** — missing `dotenv.config()` meant `MONGODB_URI` was `undefined` when run standalone.
7. **SOS controller second `io.emit()` call had no null check** — would throw if Socket.IO wasn't initialized.
8. **Three `TODO`/placeholder notification stubs** (`rides.controller.js` ×2, `alerts.controller.js` ×1) replaced with real FCM push / full notification pipeline calls.
9. **Inconsistent Google Maps env var** — code checked both `GOOGLE_MAPS_API_KEY` and `MAPS_API_KEY`; standardized to one name.
10. **Password field returned by default** — schema now sets `select: false`; the one login query that needs it explicitly opts in with `.select('+password')`.

## 5. Remaining Warnings / Notes

- **API response shape was intentionally NOT globally standardized.** Section 15 asked for `{success, message, data}` on every endpoint, but the live frontend (`frontend/src/services/api.js`, 250+ call sites) expects the current unwrapped response shape (e.g., `searchRides()` returns the array directly). Globally wrapping every response would have broken every existing page. **New code added in this pass (`sos.controller.js`, `errorHandler.js`) uses the standardized shape**; retrofitting the other 12 controllers should be a deliberate follow-up that also updates `api.js` to unwrap `data`, done together in one PR and tested end-to-end.
- **Firebase push notifications require a one-time setup step.** Without `FIREBASE_SERVICE_ACCOUNT` configured, push notifications no-op safely — Socket.IO and email notifications still work. See `.env.example` for setup instructions.
- **Email (forgot-password, SOS alerts) requires `EMAIL_USER`/`EMAIL_PASS`.** Without these, email sending no-ops safely and logs the reset link to the console instead (useful for local dev).
- **MongoDB was not available in the sandbox used to test this pass.** Every file was syntax-checked, every module was require-checked standalone, the server was boot-tested (clean start + graceful shutdown), and the frontend was build-tested — all passed with zero errors. Live database-dependent flows (login, forgot-password end-to-end, SOS) should be smoke-tested once against a real MongoDB instance before deploying, though the code paths were read and verified line-by-line.
- **In-memory `connectedUsers` Map** in `server.js` works for a single server instance. If this is ever scaled to multiple instances/processes, Socket.IO presence tracking will need a shared store (e.g., Redis adapter) — out of scope for this pass.

## 6. Commands to Run the Project

```bash
# Backend
cd backend
npm install
cp .env.example .env     # then fill in MONGODB_URI, JWT_SECRET, etc.
npm run dev               # nodemon, auto-restarts on changes
# or: npm start            # plain node

# Frontend (separate terminal)
cd frontend
npm install
npm run dev                # vite dev server on :3000
# or: npm run build         # production build to frontend/dist
```

Minimum required `.env` values to boot successfully:
```
MONGODB_URI=mongodb://localhost:27017/freewheels
JWT_SECRET=any_long_random_string
```
Everything else (Google Maps, Cloudinary, Email, Firebase) degrades gracefully if left unset.
