# Testing report

Everything below was actually executed. Numbers come from the last full run; nothing here is an estimate.

## How to run

| Layer | Command | What it does |
|---|---|---|
| Backend (unit + API + sockets + fuzz + concurrency) | `cd backend && npm test` | Jest + Supertest, in-memory MongoDB (`mongodb-memory-server`). To use your own server: `MONGODB_TEST_URI=mongodb://host:27017 npm test` |
| Frontend (components, all pages, API client) | `cd frontend && npm test` | Vitest + Testing Library (jsdom) |
| Contract (real frontend API client vs a real running backend) | start the backend, then `cd frontend && VITE_API_URL=http://localhost:5000 TEST_ADMIN_KEY=<your ADMIN_KEY> npm run test:contract` | Registers users, runs the whole ride lifecycle, KYC, SOS, sockets |
| Attack/behaviour probes (A/B comparison) | `node backend/tests/ab/probes.js <BASE_URL> <ADMIN_KEY>` | 32 black-box probes you can aim at any version of the backend |

## Results of the last run

| Suite | Result |
|---|---|
| Backend | **80 tests passed** (8 suites). Statement coverage **76%**, branches **62%**, functions 80% (was 64% / 51% before the extra tests) |
| Fuzz | 84 routes x hostile input (wrong types, `$` operators, huge strings, bad ids, non-JSON bodies) as user / admin / anonymous = **4,543 requests, 0 server errors** (it found 1,394 before the fixes) |
| Frontend | **236 tests passed**: every page rendered for 4 roles under 3 API conditions (failing / empty list / empty object) = 220 renders, plus 16 regression tests |
| Contract | **8 tests passed**, 0 errors in the server log |
| Static analysis | ESLint: **0 errors** (undefined variables, React hook rules) |
| Dependencies | `npm audit --omit=dev`: **0 vulnerabilities** (backend and frontend) |

### Bugs the tests found (and which are now fixed)
* Double-clicking *Book* created 8 bookings for one person; answering one request 3x released seats 3x - now atomic + unique index.
* Any malformed id in a URL returned HTTP 500 on ~60 routes (1,394 server errors) - now a clean 400.
* A request with a non-JSON body crashed routes that read `req.body`.
* Deleting a user left their rides/bookings orphaned and failed on some databases.
* `RideCard` crashed the Search page when the last seat was booked; five pages ran access checks before React hooks; location search crashed when its fallback was used; KYC page referenced an undefined function.
* A failed KYC-document load never triggered the page's fallback.

## A/B comparison: original code (A) vs fixed code (B)

The same 32 HTTP probes were fired at both versions (each on its own fresh database).
Each probe is PASS when the app resists the attack / does the right thing.

| | A: original | B: fixed |
|---|---|---|
| PASS / FAIL / n.a. | **6 / 23 / 3** | **32 / 0 / 0** |

| ID | Probe | A: original | B: fixed |
|---|---|---|---|
| S01 | Password reset without proof of email ownership | FAIL | PASS |
| S02 | User promotes themselves to admin via profile update | n/a | PASS |
| S03 | User approves their own KYC | FAIL | PASS |
| S04 | KYC documents downloadable without logging in | FAIL | PASS |
| S05 | Any user can list every incident report | FAIL | PASS |
| S06 | Any user can list all SOS alerts (with phone numbers) | FAIL | PASS |
| S07 | Stranger can read another ride's chat history | FAIL | PASS |
| S08 | Stranger can read a ride's passenger list incl. phone numbers | FAIL | PASS |
| S09 | Admin account creatable with the key hard-coded in the source ("freewheel") | FAIL | PASS |
| S10 | Browser from an unknown origin is allowed (CORS) | FAIL | PASS |
| S11 | NoSQL operator injection in login | PASS | PASS |
| S12 | User with no shared ride can rate a driver | FAIL | PASS |
| S13 | Ratings (names, colleges) readable without logging in | FAIL | PASS |
| S14 | Stranger can start posting 'live location' for someone else's ride | n/a | PASS |
| S15 | Stranger can trigger an SOS on a ride they are not part of | PASS | PASS |
| S16 | Weak password (3 characters) accepted at sign-up | FAIL | PASS |
| S17 | Provider can overwrite protected ride fields (status, seats) via update | FAIL | PASS |
| S18 | Server advertises its framework (X-Powered-By) / no security headers | FAIL | PASS |
| S19 | Location lookup usable without logging in | PASS | PASS |
| S20 | Unlimited password guessing (25 wrong logins) | FAIL | PASS |
| R01 | Malformed id in the URL gives a clean 4xx (not a 500) | FAIL | PASS |
| R02 | Request with a non-JSON body does not crash a route | FAIL | PASS |
| R03 | Booking the same ride 6x at once creates exactly one booking | PASS | PASS |
| R04 | Seeker cannot book their own ride (provider books own) | FAIL | PASS |
| R05 | Past dates / absurd values are rejected when posting a ride | PASS | PASS |
| F01 | Notifications can be listed | FAIL | PASS |
| F02 | Notifications are created for booking events | FAIL | PASS |
| F03 | Seeker can cancel their booking | FAIL | PASS |
| F04 | Recurring rides (daily x3) create three rides | FAIL | PASS |
| F05 | Rides are visible only inside the same college | n/a | PASS |
| F06 | Password reset works with an emailed token (forgot-password exists) | FAIL | PASS |
| F07 | SOS from a ride participant is accepted and stored | PASS | PASS |

`n/a` = inconclusive on that version (the probe could not set the scenario up or the test database cannot run the query), **not** a pass. For S02 the original code (`findByIdAndUpdate(userId, req.body)`) is exploitable on real MongoDB by code inspection, but this run could not prove it.

## What is NOT verified (please do not assume it works)

* **Real MongoDB.** Tests ran on a MongoDB-compatible stand-in (FerretDB). It does not make single-document updates atomic, so the two "seats under simultaneous booking" tests **skip themselves** here (a probe detects this and prints a warning); they run on `mongodb-memory-server`/Atlas. Geospatial features (`$near`, 2dsphere: nearby search, nearby suggestions, no-match suggestions, route-alert matching) were **not exercised**.
* **A real browser.** UI tests use jsdom. Layout, CSS, camera/file pickers, the browser's location permission prompt, mobile screens and cross-browser behaviour were **not tested**. Playwright/Chrome could not be installed in the build environment.
* **Real third-party services:** MongoDB Atlas, Resend (email), Cloudinary, Geoapify were mocked or skipped.
* **Production deployment:** Render settings, HTTPS, proxy headers (rate limits rely on `trust proxy`), CORS with your real frontend URL.
* **Load/performance at scale:** the heaviest checks were 12 simultaneous bookings and a 4.5k-request fuzz run.
* **Accessibility, usability and visual design.**
* **Product A/B testing (live user experiments).** That needs real traffic, so it was not possible or meaningful to run. The "A/B comparison" above compares *two versions of the code* with identical tests.
