# FreeWheels — Audit Pass 2 Changelog

## A note on scope, upfront

The request asked me to continue "until every module is working correctly"
and find every bug across the entire application. I want to be straight
about what that actually means here: I cannot prove a codebase of this
size is bug-free, and claiming so would not be honest. What I *can* do,
and did, is:

- Fix the two named critical bugs properly, with real verification (not
  just "should work now")
- Walk through the highest-risk areas (auth, security, the Ride/college
  data model, dead code) with actual evidence — reading the real code,
  testing the real logic, re-running the real build/boot — rather than
  guessing
- Tell you exactly what I checked, what I found, what I fixed, and what
  I did **not** get to, so you know where the remaining risk is

I did not modify ride booking/cancellation/completion flows, ratings,
incidents, admin dashboard, or chat UI in this pass — I read enough of
each to confirm they don't intersect with the bugs found, but did not
do a line-by-line audit of all of them. See "Not Covered" at the end.

---

## BUG 1 — Forgot Password Email Never Arrives

### Root causes found (there were two, not one)

1. **Missing `.env` configuration** (the original report). `EMAIL_USER`/
   `EMAIL_PASS` were not set, so the email service correctly no-op'd by
   design — not a crash, but also not an email. This was already
   diagnosed and documented in the previous pass.

2. **A real security bug found during this pass**: the password-reset
   token was generated and stored as **plaintext** in
   `resetPasswordToken`. Anyone with read access to the database
   (a leaked backup, an internal tool, a misconfigured admin panel) could
   use any user's stored token directly to reset their password — the
   value in the database *was* the valid credential. This is independent
   of whether email was configured; it would have been exploitable even
   with working email.

### Fixes made

- **`backend/services/email.service.js`** — completely rewritten to
  support multiple providers in priority order: generic SMTP via
  `EMAIL_HOST`/`EMAIL_PORT` (covers **Mailtrap**, Zoho, custom servers),
  Gmail (`EMAIL_USER`/`EMAIL_PASS` with no host = convenience default),
  **Resend** (`RESEND_API_KEY`, HTTP API), **SendGrid**
  (`SENDGRID_API_KEY`, SMTP relay). Explicit `connectionTimeout` /
  `greetingTimeout` / `socketTimeout` (10s/10s/15s) so a hanging SMTP
  connection fails fast with a clear error instead of hanging the
  request indefinitely. Real provider errors (auth failure, TLS issue,
  timeout) are now logged with the provider name and error code instead
  of swallowed.
- **`backend/auth/auth.controller.js`**:
  - `forgotPassword` now generates a random raw token, emails the **raw**
    token, but stores only its **SHA-256 hash** in the database.
  - `resetPassword` hashes the incoming token the same way before
    querying — the raw token is never compared against the database
    directly, and never persisted anywhere after the request completes.
  - Added a check rejecting a new password that matches the current one
    (`bcrypt.compare` against the existing hash) — was previously
    missing entirely, so the documented requirement "old password
    rejected" did not hold for the *reset* flow (it already worked
    correctly for the *login* flow, which was unaffected).
  - When email sending is skipped (not configured) or fails, the response
    now says so honestly instead of claiming "check your inbox" for an
    email that was never sent. In non-production, the raw reset URL is
    also returned in the response body (`devResetUrl`) for easy local
    testing without needing a working SMTP setup.
  - Removed two debug `console.log` lines that logged email addresses and
    password-match booleans on every login/registration attempt.
- **`backend/.env.example`** — documents all five provider options with
  the exact variable names for each.

### Verified, not just claimed

- Pure-logic unit test (no DB needed) confirming: raw token ≠ stored
  hash; correct raw token re-hashes to match; wrong token correctly
  fails to match; same-password correctly detected, different password
  correctly allowed. All four passed.
- `node --check` on every modified file: zero syntax errors.
- Full server boot test (with and without `.env` configured): clean
  start, clean graceful shutdown, no crash.

### Known limitation

I could not test the actual end-to-end "email arrives in an inbox" step,
because this environment's network is restricted to package registries
only — no SMTP, no MongoDB, no real network egress for live testing. The
code paths were read and verified line by line, and the pure-logic parts
were unit-tested, but a real send-and-receive test against your actual
SMTP/Mailtrap/Resend account should be the first thing you do after
deploying this.

---

## BUG 2 — College Search Does Not Work

### Root causes found

1. **`CollegeLocationSearch.jsx` existed and worked, but was only wired
   into `CreateRide.jsx`.** Registration (`RegisterPage.jsx`) had a
   separate, much smaller, hand-rolled autocomplete I built in an earlier
   session — not the real component, and not connected to any live
   search API.
2. **`CollegeLocationSearch.jsx` itself was hardcoded to ~150 Bangalore-
   only colleges**, with no fallback to a real search API and no national
   coverage — IIT/NIT/BITS/VIT/SRM/Anna University/JNTU were inconsistently
   represented or, in JNTU's case, completely absent.
3. **No keyboard navigation** — the component only handled `Escape`, not
   `ArrowUp`/`ArrowDown`/`Enter`, despite being a `combobox`-style input.
4. **No debounce** — every keystroke would have triggered a fresh search
   if it had been wired to a live API (it wasn't, since it was offline-only).
5. **The Ride model had no `college` field at all**, despite
   `server.js`'s socket chat handler already trying to read
   `ride.college` for college-isolated chat — meaning that isolation
   check has been silently disabled since it was written, for every ride
   ever created. This was a genuine, currently-live bug, not a hypothetical.

### Fixes made

- **`backend/location/location.routes.js`** — new `/college-search`
  endpoint. Uses Google Places Autocomplete (India-wide, biased toward
  results containing "college"/"university"/"institute"/IIT/NIT/etc.) as
  the primary source, falling back to Nominatim. Requires `GOOGLE_MAPS_API_KEY`
  for full national coverage; without it, falls back gracefully to
  Nominatim (weaker India coverage, as already documented in this
  project's location-search history).
- **`frontend/src/services/api.js`** — added `searchCollegeLocation()`
  calling the new endpoint.
- **`frontend/src/data/nationalColleges.js`** (new file) — merged the
  150 Bangalore colleges (with verified coordinates) and the 100-college
  national list into one 226-entry deduplicated dataset, used as an
  instant offline fallback while the network call is in flight, and as a
  fallback if it fails. Added missing **JNTU** (Hyderabad/Kakinada/
  Anantapur) and a real **MIT** entry (MIT Manipal, MIT World Peace
  University) — both explicitly required and previously absent.
  - Fixed a substring-match bug in the search ranking: searching "mit"
    incorrectly ranked "A**mit**y University" above actual MIT results,
    because plain substring matching doesn't respect word boundaries.
    Rewrote the ranking to prefer matches at the start of a word.
- **`frontend/src/components/CollegeLocationSearch.jsx`** — rewritten to:
  call the new backend endpoint with a 300ms debounce, merge backend +
  offline results (deduplicated), show offline results instantly while
  the network call is in flight, and support full keyboard navigation
  (`ArrowUp`/`ArrowDown` to move, `Enter` to select, `Escape` to close),
  with proper ARIA roles (`combobox`/`listbox`/`option`) for accessibility.
- **`frontend/src/pages/RegisterPage.jsx`** — replaced the smaller
  hand-rolled dropdown with the same shared `CollegeLocationSearch`
  component used in `CreateRide.jsx`, so both places now use identical,
  fully-featured search. Removed ~30 lines of now-duplicate dropdown
  logic and unused state.
- **`backend/rides/rides.model.js`** — added the missing `college` field
  (indexed), with a comment explaining it's a snapshot of the provider's
  college at ride-creation time (not a live lookup), so historical rides
  stay correctly scoped even if a provider's college changes later.
- **`backend/rides/rides.controller.js`** — `createRide` now populates
  `college` from the authenticated provider's profile.
- **`backend/scripts/backfill-ride-college.js`** (new file) — migration
  script to backfill `college` on rides created before this fix. **You
  should run this once** (`node scripts/backfill-ride-college.js`) after
  deploying, or chat-room isolation will remain silently disabled for
  every ride that existed before this change.
- **`backend/config/collegeDomains.js`** and
  **`frontend/src/data/collegeDomains.js`** — synced (added JNTU/MIT to
  both) so college-email validation at registration recognizes the same
  colleges the search now surfaces.
- Removed dead code: unused `COLLEGE_PRESETS`/`CITY_PRESETS` constants in
  `CreateRide.jsx` (declared, never referenced).

### Deliberately NOT changed

Ride search (`searchRides`) was left untouched — it filters by
geographic proximity, not by college. I considered adding a college
filter there but didn't: a seeker should be able to find a ride from a
*different* college if it's geographically convenient, so restricting
search by college would be a regression, not a fix. The `college` field
on Ride exists for chat-isolation and identification purposes, which is
what the original code already (silently, brokenly) intended.

### Verified, not just claimed

- Direct unit tests of `searchNationalColleges()`: confirmed correct
  results for "IIT Bombay", "nit", "bits", "vit", "srm", "anna", "jntu",
  "mit" (after the word-boundary fix), and case-insensitivity.
- `npm run build` on the frontend: clean, zero errors, after every change
  in this pass.
- `node --check` on every modified backend file: zero syntax errors.
- Live curl test of the new `/api/location/college-search` endpoint:
  correctly returns 401 without a token (proving the route is registered
  and reachable) without crashing the server.

### Known limitation

I could not test the live Google Places-backed search end-to-end, since
this sandbox has no network access to Google's APIs and no real
`GOOGLE_MAPS_API_KEY` to test with. The offline dataset (226 colleges)
and the merge/dedup/ranking logic were tested directly and work
correctly; the Google Places branch was read carefully against Google's
documented API shape but not exercised against a live response.

---

## Additional bugs found during the broader audit (Step 3)

| # | Bug | Severity | File(s) | Fix |
|---|---|---|---|---|
| 1 | **ReDoS vulnerability**: user-supplied `email` (and `college`) interpolated directly into `new RegExp()` without escaping. A crafted input like `(a+)+$` could hang the Node.js event loop for the whole server. | **High** | `auth/auth.controller.js` (5 sites), `community/community.controller.js` (1 site) | New `backend/utils/regexUtils.js` with `escapeRegex()`; applied everywhere. Verified with a literal attack-pattern test — confirmed the pattern is now treated as a literal string instead of causing backtracking. |
| 2 | **Credential leak in a migration script**: `migrateKyc.js` logged the raw `CLOUDINARY_API_KEY` value to the console (only the secret was masked, not the key). | **Medium** | `scripts/migrateKyc.js` | Now logs `"OK"`/`"MISSING"` like the secret already did, never the raw value. |
| 3 | **`ride.college` referenced in live code but didn't exist on the schema**, silently disabling the college-isolation check on ride chat in `server.js` for every ride ever created. | **High** (silent security/privacy gap, not a crash) | `rides/rides.model.js`, `rides/rides.controller.js` | See Bug 2 fixes above. Migration script provided for existing data. |
| 4 | Dead, unused duplicate Socket.IO setup file, never imported anywhere (`server.js` has its own complete inline implementation). | Low (code hygiene) | `backend/socket/socket.js` | Deleted. |
| 5 | Debug `console.log` statements logging login/registration attempts and emails, and 9 separate debug logs in `searchRides` that would fire on every search request in production. | Low (log noise, minor info exposure) | `auth/auth.controller.js`, `rides/rides.controller.js`, `frontend/src/services/api.js` | Removed. |
| 6 | Dead, unused constants (`COLLEGE_PRESETS`, `CITY_PRESETS`) in `CreateRide.jsx`. | Low (code hygiene) | `frontend/src/pages/CreateRide.jsx` | Removed. |

### Checked and found OK (no fix needed)

- **XSS**: no `dangerouslySetInnerHTML` anywhere in the frontend — React's
  default JSX rendering escapes all text content, so there's no obvious
  injection vector from chat/ride/notification content as currently
  rendered.
- **Helmet, rate limiting, CORS allowlist**: already correctly configured
  from the previous hardening pass; re-verified still present and wired
  correctly in `server.js`.
- **Password hashing**: bcrypt used consistently; `password` field is
  `select: false` by default with explicit opt-in only where needed
  (login, reset-password same-password check).

---

## Files Changed

**Backend:**
- `auth/auth.controller.js` — token hashing, same-password check, ReDoS fix, debug log removal
- `services/email.service.js` — multi-provider rewrite
- `location/location.routes.js` — new `/college-search` endpoint
- `rides/rides.model.js` — added `college` field
- `rides/rides.controller.js` — populate `college` on create, debug log removal
- `community/community.controller.js` — ReDoS fix
- `config/collegeDomains.js` — added JNTU, MIT entries
- `.env.example` — documented all email provider options

**Backend (new files):**
- `utils/regexUtils.js` — `escapeRegex()` helper
- `scripts/backfill-ride-college.js` — migration for existing rides

**Backend (deleted):**
- `socket/socket.js` — dead, unused duplicate

**Frontend:**
- `components/CollegeLocationSearch.jsx` — rewritten: backend search + offline fallback + keyboard nav
- `pages/RegisterPage.jsx` — now uses the shared component
- `pages/CreateRide.jsx` — removed dead constants
- `data/collegeDomains.js` — added JNTU, MIT entries
- `services/api.js` — added `searchCollegeLocation()`, removed debug logs

**Frontend (new files):**
- `data/nationalColleges.js` — merged 226-college offline dataset

---

## Database Changes Required

Run this once after deploying, against your real database:

```bash
cd backend
node scripts/backfill-ride-college.js
```

This backfills the `college` field on any ride created before this
update. Without running it, college-scoped chat isolation remains
disabled for pre-existing rides (new rides created after this deploy are
unaffected — they get `college` set automatically).

No schema migration tool is used in this project (no Mongoose migrations
framework); the new `college` field on `Ride` is optional at the schema
level (not `required`), so existing rows are not invalidated by the
schema change itself — only the backfill script actually populates them.

---

## Environment Variable Changes

New optional variables (all degrade gracefully if unset):

```
# Email — pick ONE of these four options (see .env.example for full docs)
EMAIL_HOST=                 # generic SMTP / Mailtrap
EMAIL_PORT=
RESEND_API_KEY=
SENDGRID_API_KEY=
EMAIL_FROM=                 # optional override for the "from" address shown
```

No existing environment variables were renamed or removed.

---

## New Packages

None. This pass used only Node's built-in `crypto` module (already a
dependency-free standard library import) and existing packages
(`nodemailer`, already installed in the previous pass).

---

## Test Results

| Test | Result |
|---|---|
| Backend: `node --check` on every `.js` file | Zero syntax errors |
| Backend: full server boot (no MongoDB available in this sandbox) | Clean start, clean graceful shutdown |
| Backend: live curl test of `/health` | Responds correctly |
| Backend: live curl test of new `/api/location/college-search` (no auth) | Correct 401, no crash |
| Backend: token-hashing logic (pure unit test) | All 4 properties verified correct |
| Backend: ReDoS fix (pure unit test with actual attack pattern) | Confirmed pattern no longer causes backtracking; confirmed `+` in emails still matches correctly |
| Frontend: `npm run build` | Clean, zero errors, after every change |
| Frontend: `searchNationalColleges()` (direct unit test) | Correct results for IIT/NIT/BITS/VIT/SRM/Anna/JNTU/MIT, case-insensitive |
| End-to-end: real email delivery | NOT TESTED — no SMTP access in this sandbox |
| End-to-end: real MongoDB-backed flows (register, login, create ride, search, chat) | NOT TESTED — no MongoDB access in this sandbox |
| End-to-end: live Google Places college search | NOT TESTED — no network access to Google APIs in this sandbox |

---

## Not Covered In This Pass

Being direct about this rather than implying full coverage: I did not do
a line-by-line audit of booking accept/reject flow, ride completion,
ratings/reviews, the admin dashboard, incidents reporting, KYC document
upload, or the chat UI components beyond the one server-side isolation
bug found. I read enough of each to confirm they don't intersect with
the two named bugs or the issues found during the security sweep, but a
full audit of those areas, with the same level of verification applied
here, would be a reasonable next pass if you want it.

The single most valuable thing to do next is the end-to-end test I
couldn't run here: register a user, log in, request a password reset,
confirm the email actually arrives, click the link, set a new password,
log in with it — against your real database and real email provider.
