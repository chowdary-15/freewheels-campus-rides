# What changed in this version

## Bugs that stopped features from working
- **Notifications were broken**: `notifications.model.js` contained a copy of the KYC controller, not a schema. A real `Notification` model now exists (with live socket push).
- **SOS button was a fake timer** and the Live Tracking page showed demo data. Both are now real (see `frontend/src/pages/LiveTracking.jsx`), reachable from the Dashboard, My Bookings and Manage Requests.
- Notification API in the frontend called the wrong URL without a token and mismatched response shapes.
- Ratings never updated a user's average (fields missing from the schema); ride counts the same. Provider could only rate one passenger per ride.
- Ride notifications showed blank places (`pickup.name` doesn't exist → `address`).
- Seat counts could be oversold (race condition); accepted/rejected bookings could be re-answered, double-releasing seats. Added atomic seat reservation, transition checks and a **seeker cancel-booking** endpoint + button.
- "Ride now" used the UTC date (wrong day early morning in India) and ride times were interpreted in server time.
- Recurring rides existed only in the schema; they can now be created (UI + API).
- Broadcast SOS alerts went to every connected socket; they now go to the ride room and admins only.
- Missing `FareCalculator.js` / `RideTracker.css` (dead components removed; fare logic in `utils/FareCalculator.js`).
- Admin settings lived in memory (lost on restart); now stored in MongoDB.

## Security fixes
Password-reset takeover · public KYC documents · any user could approve their own KYC · any user could list every incident / SOS / chat / tracking record · profile update allowed `role: "admin"` · hardcoded admin key · JWT fallback secret · open CORS · unauthenticated sockets · RegExp and NoSQL injection · ratings by non-participants · anonymous community authors leaked via replies · browser-side public Cloudinary uploads of ID documents. Details in README → Security summary.

## New environment variables
`FRONTEND_URL` (required for browsers to be allowed in production), `ADMIN_KEY`, `RESEND_API_KEY`, `EMAIL_FROM`, `NODE_ENV=production`. `JWT_SECRET` and `MONGODB_URI` are now enforced in production. Full list: `backend/.env.example`.

## Manual test checklist
1. Register (8+ char password) → login → request "Forgot password" → open the link → set a new password → old password and old sessions stop working.
2. Provider: complete KYC (images), have an admin approve it → post a ride (try "repeat daily ×3").
3. Seeker: search → book → provider accepts → seeker cancels another booking and sees the seat return.
4. Provider: checklist → start ride → "Live tracking & SOS" → share location; seeker opens the same page and sees updates.
5. Press SOS (two taps) → provider/admin get a notification; admin sees it under notifications.
6. Open `/api/kyc/document/<id>/aadhar` without a token → 401; as another user → 403.
7. Complete the ride → both sides rate each other.

## Pre-push audit fixes (static analysis)
- **Location search crashed whenever the fallback list was used** (`found` / `bangaloreAreas` undefined in `api.js`), i.e. exactly when the geocoding service was unreachable. Fixed.
- **RideCard crashed the Search page** ("rendered fewer hooks") the moment a ride's last seat was booked. Hooks now run before the early return.
- **KYC page threw a ReferenceError** (`setVehicleType`) when loading a submitted provider's status. Removed.
- Access-denied checks in ProviderBookings, SearchRides, MyBookings, AdminDashboard and AdminSettings ran *before* React hooks (breaks on role/user changes, e.g. logging out). Moved into wrapper components.
- Removed a dead, broken `backend/socket/socket.js` (undefined `socket`, never imported).
- Production dependency vulnerabilities fixed with `npm audit fix` (0 remaining); user-supplied names are HTML-escaped in emails; invalid ride ids return 400.

## Test campaign (see TESTING.md)
Added: 80 backend tests (incl. concurrency, fuzz over all 84 routes, real rate limiting, socket round-trips), 236 frontend tests (all pages x roles x API conditions), contract tests (real API client vs live backend), and an A/B probe script comparing original vs fixed code (original 6/32 pass, fixed 32/32).
Bugs found and fixed by them: duplicate bookings on double-click; seats released several times for one answer; ~1,400 HTTP-500s from malformed ids/bodies; deleting a user left orphaned rides; API client now always returns arrays for list endpoints; AuthImage failure fallback; req.body always an object.
