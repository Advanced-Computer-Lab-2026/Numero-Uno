# University Scheduling System

A MERN-based University Scheduling System developed as part of the ACL course project.

## Motivation

Advising schedules, course groups, extra-hours approvals, academic records, and student requests were handled across separate tools and paper workflows. This system gives students, Advisors, Coordinators, and Administrators one place to complete and track those tasks, while keeping schedule changes and financial actions auditable.

## Build Status

Latest local verification (December 2026, `main`):

| Check | Command | Result |
| --- | --- | --- |
| Client tests | `cd client && npm test -- --run` | 538 tests passed in 59 files (Vitest) |
| Client lint | `cd client && npm run lint` | No errors |
| Client build | `cd client && npm run build` | Passes, with a warning that the main bundle is over 500 kB |
| Server tests | `cd server && npx jest --runInBand` | Passes on a MongoDB replica set (as in CI); see the known issues below |
| CI | `.github/workflows/extra-hours.yml` | Runs the extra-hours regression suite on every pull request against a disposable MongoDB replica set |

Known issues and limitations (there is no perfect project):

- **Server tests need a replica set.** Seventeen server test files use MongoDB transactions, so they fail against a plain local `mongod`. Run MongoDB as a single-node replica set (as the CI workflow does) to run the full suite.
- **Run server tests in band.** The suites share one test database, so `npx jest --runInBand` is needed; running them in parallel makes them clear each other's data.
- **Large client bundle.** Vite warns that the main JavaScript bundle is larger than 500 kB; splitting it by page is future work.
- **Occasional slow client test.** `App.offeringDuplication.test.jsx` can time out once under a heavily loaded full run and passes when run again or alone.
- **Optional services need their own keys.** Stripe Checkout, Google Calendar sync and real email delivery only work when their credentials are in `server/.env`; without them the app falls back (for example, email previews on Ethereal).
- **GitHub Actions billing.** The workflow can be blocked when the repository owner's Actions budget is used up; that is an account setting, not a test result.
- **Estimates are estimates.** The Graduation Time Machine, Career Explorer and Policy Sandbox work from the student's recorded courses and the credit-hour rules; they ignore seat capacity, and students with incomplete course histories are listed as not counted.

## Code Style

- Client code uses JavaScript ES modules, React functional components, and hooks. React components use `PascalCase`; functions and variables use `camelCase`.
- Server code uses CommonJS modules. Services and helpers use `camelCase`; Mongoose model files use descriptive `PascalCase` names.
- Keep route definitions thin: authenticate and authorize at the route, validate and coordinate application logic in services, and return the shared JSON response envelope.
- Prefer small functions, explicit role/status checks, named constants for repeated values, and tests for user-visible behavior and edge cases.
- Use two spaces for indentation, single quotes in JavaScript, and semicolons in server JavaScript to match the surrounding files.

## Screenshots

These screenshots show the running application with seeded demonstration data:

| Screen | Preview |
| --- | --- |
| Coordinator home | ![Coordinator home](docs/screenshots/coordinator-home.png) |
| Coordinator pending work | ![Pending work dashboard](docs/screenshots/coordinator-pending-work.png) |
| Extra-hours requests | ![Extra-hours requests](docs/screenshots/extra-hours-requests.png) |
| Financial records (empty state) | ![Financial records empty state](docs/screenshots/financial-records-empty.png) |
| Academic records | ![Student academic record](docs/screenshots/academic-records.png) |

The financial-records screenshot intentionally shows the empty state; use the payment seed instructions below to populate that screen for a populated example.

## Tech/Framework used

The project is a **MERN** stack application.

| Part | Technology |
| --- | --- |
| Frontend | [React 19](https://react.dev/) with [Vite](https://vite.dev/), plain CSS with a shared theme (`client/src/theme.css`) |
| Backend | [Node.js](https://nodejs.org/) and [Express 5](https://expressjs.com/), REST API under `/api` |
| Database | [MongoDB Atlas](https://www.mongodb.com/atlas) through [Mongoose](https://mongoosejs.com/) |
| Authentication | JSON Web Tokens (`jsonwebtoken`), passwords hashed with `bcryptjs`, `express-rate-limit` on sign-in |
| Payments | [Stripe](https://stripe.com/) Checkout in sandbox (test) mode, plus an in-app wallet |
| Email | `nodemailer` with Gmail SMTP (Ethereal previews in development) |
| Calendar | Google Calendar API through OAuth 2.0 |
| Documents | `pdfkit` for receipts and printable schedules, CSV export |
| Testing | [Vitest](https://vitest.dev/) and React Testing Library (client), [Jest](https://jestjs.io/) and Supertest (server), Postman for manual API checks |
| Quality and CI | ESLint (with the React Hooks rules), GitHub Actions |

### Project Structure

```text
Numero-Uno/
├── client/                 # React + Vite frontend
│   └── src/
│       ├── api/            # One file of fetch helpers per backend area
│       ├── components/     # Shared components and ui/ building blocks
│       ├── pages/          # One component (and test) per page
│       └── utils/          # Pure helpers (estimates, schedule checks, ...)
├── server/                 # Node.js + Express backend
│   ├── controllers/        # Read the request, call a service, send the response
│   ├── models/             # Mongoose schemas
│   ├── routes/             # Endpoints with authentication and role checks
│   ├── services/           # Business rules and database work
│   ├── middleware/         # Authentication, authorization, rate limiting
│   ├── data/               # MET curriculum and electives (CSV)
│   ├── scripts/            # Evaluation and demo seed scripts
│   ├── tests/              # Jest + Supertest suites
│   ├── app.js, index.js, seed.js
│   └── .env.example
├── docs/                   # Screenshots and the Sprint 3 test guide page
└── README.md
```

## Features

- Role-based accounts for students, Advisors, Coordinators, and Administrators, with JWT authentication.
- Course catalogue, academic terms, published offerings, weekly schedule templates, and student assignments.
- Advising schedule drafts with mandatory retakes, course and group selection, clash/capacity validation, student review, processing, reopening, and activity history.
- Extra-hours requests, Coordinator decisions, wallet settlement, Stripe sandbox Checkout, receipts, deferred charges, refunds, and financial records.
- Academic records and transcripts, graduation plans, exit-exam requests, mandatory-course removal requests, scheduling preferences, notifications, and calendar sync.
- Normal-student schedule swaps, advising-student slot-change requests, and the Coordinator pending-work dashboard.
- Sprint 3 extra features: Schedule Strength Meter, Graduation Time Machine, Career Explorer, Policy Sandbox and Advisor Workload Balancer (see [Sprint 3 extra features](#sprint-3-extra-features)).

### Sprint 3 extra features: how to test

Five features beyond the requirements sheet. All use the shared evaluation data (`npm run seed` and `npm run seed:evaluation` first) and the seed password (`SEED_PASSWORD`, default `Password123!`). The four with a page of their own start a short guided tour on the first visit; **Take the tour** (top right) replays it.

#### 1. Schedule Strength Meter

**Who:** Advisor. **What:** a live rating of an advising schedule draft, like a password-strength bar: free days, long gaps, heavy days, early or late classes and the student's own scheduling preferences (which weigh more). It suggests better groups for a course, previews them on the week, and applies them with one click (Undo available). It only advises; it never blocks a draft.

**Demo data:** `npm run seed:strength` in `server/` adds four CS semester-3 students with Winter 2026/2027 drafts under `nadia.farouk@guc.edu.eg` (`-- --reset` restores their starting weeks, `-- --remove` deletes them).

| Student / ID | Shows |
| --- | --- |
| Yousra Kamal / 60-9101 | A weak week and a "Thursday off" wish: apply the suggestions one by one (about 43 → 79) |
| Nadine Wagdy / 60-9102 | Classes on all six days: one change frees a day |
| Mariam Fouad / 60-9103 | Wishes first (nothing before 10:00, avoid Wednesday); full groups are never suggested |
| Hesham Raouf / 60-9104 | Already balanced, wishes met: nothing to suggest |

**How to test**
1. Sign in as `nadia.farouk@guc.edu.eg`, open **Advising schedules**, search `60-9101` and choose Winter 2026/2027.
2. The meter sits above **Courses in draft**, with a score, a four-part bar and the checks grouped into the student's preferences and "A healthy week".
3. Point at a check: the week view lights up the classes it is about.
4. Under **Best next change**, hover a suggestion to preview it on the week, then press **Apply**. The group changes, the score rises and **Undo** puts it back.
5. Open `60-9104`: it rates Good and has nothing to suggest.

#### 2. Graduation Time Machine

**Who:** Advising Student (own record), Advisor and Coordinator (any advising student). **Menu:** Academics → Graduation Time Machine. **What:** every course of the student's major on a prerequisite map (completed, being taken, available, locked, failed) and an estimated graduation term, worked out term by term within the credit-hour limit and the seasons each course is offered. Press **I fail this** on any course not yet passed to see the courses it blocks and how far the date moves. Nothing is saved.

**How to test**
1. Sign in as `omar.sameh@student.guc.edu.eg` (60-8401) and open the page. The tour starts; walk its steps.
2. The estimate reads **Winter 2029/2030**.
3. Point at a course: its prerequisites and the courses it unlocks light up with lines. Hold the mouse and drag the map sideways; long columns fold behind **Show N more**.
4. Press **I fail this** on CSEN 301: the courses that need it turn red, the old date is crossed out and the estimate becomes **Winter 2030/2031 (+2 terms later)**. Failing CSEN 401 instead gives **No delay**.
5. **Undo** or **Reset** returns to the real record. **Term by term** lists the estimated courses per term.
6. Sign in as the Advisor, search `60-8401`: the same map and estimate. An Administrator does not see the page.

#### 3. Career Explorer

**Who:** Advising Student, Advisor and Coordinator. **Menu:** Academics → Career Explorer. **What:** pick a career track (AI & Machine Learning, Data Science, Mobile & IoT, Smart Systems & Logic, Human-Computer Interaction) and see which of its electives are open, being taken or done, which are locked and by what, the graduation date with that track against the normal estimate, and a map of only the path to the track. The tracks are defined by elective code in `client/src/utils/careerTracks.js`, since the catalogue has no track field. Nothing is saved.

**How to test**
1. Sign in as `omar.sameh@student.guc.edu.eg` and open the page. The tour starts; the track with the most electives open is already chosen (AI & Machine Learning).
2. The summary reads **3 of 4 electives open now**, with CSEN 907 **Locked**: needs CSEN 901 first.
3. **Graduation with this track** shows Winter 2029/2030, **No delay**, and the two electives the estimate would take.
4. The path map shows CSEN 102 → 202 → 301 → 901 leading to the track's electives.
5. Choose **Mobile & IoT**: the summary, date and map change to that track.

#### 4. Policy Sandbox

**Who:** Coordinator only. **Menu:** Academics → Policy Sandbox. **What:** move the credit-hour allowance per term by −6 to +6 hours (never above 34; the probation cut and approved limits still apply) and compare how many advising students finish by their 10th semester today and with the change, with the students who move into or out of "on time". Students that cannot be counted are listed apart. It ignores seat capacity and changes no rule or record.

**Demo data:** `npm run seed:sandbox` in `server/` adds four CS semester-9 students under `nadia.farouk@guc.edu.eg` (`-- --remove` deletes them): Karim Elbanna / 60-9201 is on time from **+2**, Salma Adel / 60-9202 from **+4**, Omnia Hassan / 60-9203 (on probation) from **+5**, and Youssef Tawfik / 60-9204 stays late even at +6.

**How to test**
1. Sign in as `tarek.zaki@guc.edu.eg` and open the page. The tour starts.
2. With no change, **On time today** and **On time with the change** are equal.
3. Press **+** step by step: Karim appears under **Now on time** at +2, Salma at +4, Omnia at +5; Youssef never does. The number never goes down as the allowance rises.
4. Lower it to −2: **Now late** lists the students the cut would hold back, and the number never goes up as the allowance falls.
5. Press **Open in Time Machine** on a listed student: the Time Machine opens on them and shows the same "today" date.
6. Sign in as an Advisor or a student: the page is not in the menu, and `GET /api/policy-sandbox` returns 403.

#### 5. Advisor Workload Balancer

**Who:** Coordinator. **Where:** Advising → Advisor assignments, the **Balance workload** panel. **What:** each active advisor's number of advising students against the fair share, and a preview of the fewest moves that even them out. Students without an advisor are placed first; students in the middle of advising (an advising draft in progress, a pending slot-change, swap, mandatory-course removal, extra-hours or exit-exam request, or a graduation plan awaiting a decision) stay with their advisor. Only the moves the Coordinator keeps are applied, each through the normal assignment, so advisor history (Req 14) and the Advisor's notification (Req 119) are kept. A confirmed balance can be undone.

> Confirming changes advisor assignments on the shared database. **Undo this balance** moves the students back, but the receiving advisors keep their notifications.

**How to test**
1. Sign in as `tarek.zaki@guc.edu.eg` and open **Advisor assignments**. The chart shows each advisor's count, how many are staying, and the fair-share line.
2. Press **Balance**: every move (student, from, to) and each advisor's count before → after. Nothing has changed yet. Press **Cancel** and reload: the counts are the same.
3. Press **Balance** again, **Choose none**, tick two or three moves (the after-counts update) and press **Confirm**. Only those students move.
4. Sign in as a receiving advisor: the "assigned advising student" notification is there. Open a moved student: their advisor history has a new entry.
5. Back as the Coordinator, press **Undo this balance**: they return to their previous advisor.
6. When nothing can move, the panel says so and **Balance** is disabled.

A shareable, tickable version of these steps is in [`docs/sprint3-test-guide/index.html`](docs/sprint3-test-guide/index.html).

## Code Examples

Create or open an advising schedule draft:

```js
export const createAdvisingScheduleDraft = (token, studentId, academicTermId) =>
  request('/advising-schedule-drafts', { method: 'POST', token, body: { studentId, academicTermId } })
```

Add an eligible course to a draft:

```js
export const addDraftCourse = (token, id, offeringId) =>
  request(`/advising-schedule-drafts/${encodeURIComponent(id)}/courses`, {
    method: 'POST', token, body: { offeringId },
  })
```

Choose a lecture, tutorial, or lab slot:

```js
export const chooseDraftCourseSlot = (token, id, offeringId, type, slotId) =>
  request(`/advising-schedule-drafts/${encodeURIComponent(id)}/courses/${encodeURIComponent(offeringId)}/slots/${encodeURIComponent(type)}`, {
    method: 'PUT', token, body: { slotId },
  })
```

Submit an Advisor's extra-hours request:

```js
export const submitDraftExtraHours = (token, id, body) =>
  request(`/advising-drafts/${encodeURIComponent(id)}/extra-hours`, { method: 'POST', token, body })
```

Mark a complete draft ready for student review:

```js
export const markDraftReadyForReview = (token, id) =>
  request(`/advising-schedule-drafts/${encodeURIComponent(id)}/ready`, { method: 'POST', token, body: {} })
```

## Installation

### What you need

- [Node.js](https://nodejs.org/) 22 (with npm).
- A MongoDB database: a [MongoDB Atlas](https://www.mongodb.com/atlas) cluster for the app; for the server tests, a local MongoDB run as a single-node replica set.
- Optional, for the full integrations: Stripe test keys, a Google Cloud OAuth client (Calendar) and a Gmail app password (email).

### Steps

1. Clone the repository: `git clone https://github.com/Advanced-Computer-Lab-2026/Numero-Uno.git`.
2. Install the dependencies: `cd server && npm install`, then `cd ../client && npm install`.
3. Create `server/.env` from `server/.env.example` (see below).
4. Seed the database: `cd server && npm run seed`, then `npm run seed:evaluation`.
5. Start the server (`cd server && npm run dev`, port 5000) and the client (`cd client && npm run dev`, port 5173), then open http://localhost:5173.

### Local setup and evaluation data

Create `server/.env` from [`server/.env.example`](server/.env.example). Keep real database credentials, JWT secrets, Stripe keys and Google secrets only in `server/.env`; never commit that file.

Required server variables include:

```env
PORT=5000
MONGO_URI=<your MongoDB Atlas connection string>
JWT_SECRET=<long random secret>
JWT_EXPIRES_IN=8h
CLIENT_ORIGIN=http://localhost:5173
STRIPE_TEST_SECRET_KEY=<Stripe test secret>
```

For Google Calendar (Req 116), create an OAuth 2.0 Web application in Google Cloud and add this exact authorized redirect URI:

```env
GOOGLE_CLIENT_ID=<Google OAuth client ID>
GOOGLE_CLIENT_SECRET=<Google OAuth client secret>
GOOGLE_REDIRECT_URI=http://localhost:5000/api/calendar/google/callback
```

Start the services from two terminals:

```bash
cd server
npm install
npm run seed
npm run dev
```

```bash
cd client
npm install
npm run dev
```

`npm run seed` is safe to rerun. It upserts the evaluation accounts and populates the MET catalogue from `server/data/met-curriculum.csv` and `server/data/met-electives.csv`, including prerequisite links. The seeded evaluation database contains 10 core advising students, advisors, coordinator and administrator accounts, all catalogue courses, and 10 electives. Additional requirement-specific demo scripts live under `server/scripts/` and are run only when their requirement needs a dedicated workflow fixture.

The 10 electives are GUC's official MET electives (CSEN 905, 906, 907, 909, 910, 911, 1004, 1005, 1016 and DMET 911), with the prerequisites listed on GUC's course pages; GUC doesn't list their credit hours, so they use the 4 hours of Elective I/II in the curriculum sheet. The curriculum sheet lists a 2-hour semester-10 Seminar without a code, and GUC's site doesn't list it, so the catalogue uses codes no GUC course has: CSEN 1009 (CS) and DMET 1004 (DMET).

The seed also provides representative notification and wallet data. Card details must only be entered on Stripe's sandbox checkout; the platform never stores card numbers or CVCs.

After the core seed, run `cd server` then `npm run seed:evaluation` to add the missing evaluation starting cases to the configured database. This additive script uses name-based accounts and preserves existing workflow progress. It uses the application services to validate schedule review/processing, graduation plans, exit-exam decisions, mandatory-removal requests, normal-student assignments and swap submission. It does not reset the core students or existing payments. A failed run can be resumed with the same command.

All accounts below use `SEED_PASSWORD` (default `Password123!`) on creation. Advisor: `nadia.farouk@guc.edu.eg`; Coordinator: `tarek.zaki@guc.edu.eg`. Students use their lower-case dotted names, e.g. `reem.hesham@student.guc.edu.eg`.

| Student / ID | Prepared case |
| --- | --- |
| Seif Hamdy / 60-8101 | No advising schedule |
| Hana Fawzy / 60-8102 | Empty draft |
| Bassel Nader / 60-8103 | Course selected, groups incomplete |
| Malak Ashraf / 60-8104 | Complete draft with groups, ready to mark for review live |
| Adham Fouad / 60-8105 | Ready for student review |
| Reem Hesham / 60-8106 | Processed schedule for calendar/printing |
| Fady Sameh, Nada Sherif, Amr Raafat / 60-8201–8203 | Draft, submitted and accepted graduation plans |
| Salma Wael / 60-8301 | Approved exit-exam request (decided during rehearsal) |
| Karim Adel, Nourhan Fathy, Hazem Lotfy / 60-8305–8307 | Eligible to submit an exit-exam request live (`node scripts/seedExitExamEligibleStudents.js`) |
| Marwan Atef, Dina Sherif, Youssef Magdy / 60-8302–8304 | Pending, approved and rejected exit-exam requests |
| Omar Sameh, Laila Hamdy / 60-8401–8402 | Semester 5, failed CSEN 301 last Winter: two pending mandatory-course removals for live decisions |
| Ali Shady, Menna Tamer / 60-8501–8502 | Awaiting-payment CSEN 301 requests with EGP 10,000 / EGP 0 wallets |
| Karim Zeyad, Heba Nader, Mostafa Ashraf / 60-8503–8505 | Three pending extra-hours requests for live approval, rejection and withdrawal |
| Ramy Hany, Farah Nabil / 60-8601–8602 | Assigned G81/G82 schedules and an open matching swap |
| Hatem Amr / 60-8603 | Assignment filling the single-seat CSEN 301 lecture group 84 |
| Nour Fady / 60-8604 | Alternative CSEN 301 group G83 |
| Mira Yasser / 60-8605 | MATH 301 G85, different courses from the open CSEN 301 swap |

CSEN 301 lecture groups 81 (Tuesday 08:30), 82 (Wednesday 12:00) and 83 (Wednesday 10:15) are alternatives and group 84 (Sunday 13:45) has capacity one. MATH 301 lecture 85 meets at the same time as CSEN 301 lecture 82 (Wednesday 12:00–13:30), so choosing both, for example in Hana Fawzy's empty draft, shows a clash. Every prepared advising student has passed the courses of their earlier semesters, each in the term they took it. Rerunning the script on a database where an earlier version already ran also repairs those cases: it moves lecture groups 81–85 to these times, removes the Advisor from the prepared normal students and rebuilds the prepared students' earlier-term records. Existing course offerings and their earlier groups are retained. Existing extra-hours histories contain the payment scenarios; these new starting cases are prepared data, not evidence of live student payment.

Run `npm run check:evaluation` from `server/` for a read-only inventory and validation of the prepared complete schedules. This reports current database state, which can change after live demonstrations consume the starting cases.

Email delivery uses `GMAIL_USER` and `GMAIL_APP_PASSWORD` in `server/.env`. Without both, development uses Ethereal previews instead of delivery to real inboxes. Calendar demonstration requires signing in to Google with a student who has a processed schedule (for example Reem Hesham); environment variables alone do not establish that connection.

All seeded accounts use the password configured by `SEED_PASSWORD` (default: `Password123!`).

### Stripe, payments and wallets

Extra-hours approval does not activate hours or courses. The student must settle an approved request first. The supported settlement paths are:

- **Wallet**: deducts the approved amount immediately when the wallet has enough balance.
- **Pay by card**: opens Stripe Checkout. Return to the application and use **Check gateway payment** if verification is not automatic.
- **Next installment**: creates an outstanding deferred charge and activates the approved hours; it is not a paid receipt.

For Stripe sandbox testing only, use the public test card `4242 4242 4242 4242`, expiry `12/34`, and CVC `123`. Never place those values in the application environment or database. Card fields are entered on Stripe-hosted Checkout; the platform stores only payment metadata such as the provider reference, amount, status and timestamps.

The payment lifecycle is visible in the request history and includes statuses such as `Awaiting Payment Choice`, `Awaiting Payment`, `Paid`, `Failed`, `Cancelled`, `Refunded`, `Deferred to Next Installment`, and `Not Applicable`. A failed or cancelled gateway attempt must not charge the student or activate hours. A wallet payment requires the full amount; split payments are not supported.

Wallet balances and transaction history are seeded idempotently by `npm run seed`. The wallet history records credits, debits, references and running balances; refunds and deferred-charge reversals are handled through the request's financial reversal workflow and retain an audit history.

#### Payment-record evaluation cases (Req 93, 94, 97-102, 127)

Run `npm run seed:payments` from `server/` (after `npm run seed` and `npm run seed:evaluation`, which offers CSEN 301 in Winter 2026/2027). It adds eight advising students, each with one approved CSEN 301 extra-hours request taken to a prepared payment state through the application services. It is additive and resumable: it never resets a case, so a case used in a live demonstration stays as it is when the script runs again. The two card outcomes are recorded with a history note saying they are prepared cases; nothing was charged.

| Student / ID | Prepared case | Demonstrates |
| --- | --- | --- |
| Youssef Tarek / 60-8701 | Pay Now, card attempt **Failed** | Req 93: retry the gateway payment |
| Mariam Adel / 60-8702 | Pay Now, card checkout expired (**Cancelled**) | Req 93: retry the gateway payment |
| Omar Fathy / 60-8703 | Paid from the wallet | Req 94: payment receipt (view and PDF); Req 97: history |
| Salma Hany / 60-8704 | Deferred to installment EVAL-PAY-8704 | Req 94: deferred-payment confirmation (view and PDF); Req 97: history |
| Karim Lotfy / 60-8705 | Paid, then refunded by the Coordinator | Req 97-100: a Refunded record |
| Nadine Samir / 60-8706 | Paid from the wallet | Req 102: refund it live |
| Hossam Wael / 60-8707 | Deferred, installment unpaid | Req 102: cancel the deferred charge live |
| Rana Mostafa / 60-8708 | Deferred, then cancelled by the Coordinator | Req 98-100: a Cancelled record |

Students sign in with their lower-case dotted names (for example `omar.fathy@student.guc.edu.eg`) and the seed password. The Coordinator (`tarek.zaki@guc.edu.eg`) and the Administrator (`mona.ibrahim@guc.edu.eg`) see every record on Financial records (under Extra hours & payments), where searching `60-87` lists just these cases (Req 98-101) and Export CSV downloads the filtered list (Req 127). A live retry opens a new Stripe sandbox checkout only when the server has `STRIPE_TEST_SECRET_KEY`; without it the retry closes the old attempt and says the new checkout could not be opened.

#### Schedule and slot-change evaluation cases (Req 35-37, 40-48, 75-82)

Run `npm run seed:schedules` from `server/` (after `npm run seed` and `npm run seed:evaluation`). It adds eight semester-3 advising students with full Winter 2026/2027 schedules (every course that fits, with one group of each type) and two normal students, all built through the application services. It only moves each case forward, so a case used in a demonstration keeps its state on a rerun.

| Student / ID | Prepared case | Demonstrates |
| --- | --- | --- |
| Yara Hossam / 60-8909 | Ready, with a **pending** slot-change request | Req 43-48: approve or reject it live (60-8901 is not created on the shared database: its email is already taken) |
| Habiba Samir / 60-8902 | Ready, with a second **pending** request | Req 43-48: approve or reject it live |
| Hamza Wahid / 60-8903 | Request **approved**, moved to the replacement group | Req 41, 47 |
| Rawan Khalil / 60-8904 | Request **rejected** with a reason | Req 41, 48 |
| Jumana Fares / 60-8905 | Request **withdrawn** by the student | Req 42 |
| Adel Saeed / 60-8906 | Ready for student review | Req 81: process it live |
| Sara Mounir / 60-8907 | Processed | Req 82: reopen it live; Req 49: print |
| Kenzy Ayman / 60-8908 | Processed, then reopened with a reason | Req 82, 123: the reopening in the history |
| Moaz Tarek / 60-8951, Lojain Fathi / 60-8952 | Normal students in G81 and G82; Moaz has an open swap for G82 | Req 36-37: Lojain completes it live |

Students sign in with their lower-case dotted names (for example `yassin.adel@student.guc.edu.eg`) and the seed password; their Advisor is `nadia.farouk@guc.edu.eg`.

#### Exit-exam and schedule-history evaluation cases (Req 108, 109, 115, 123-126)

Run from `server/` after `npm run seed:evaluation` (both are additive; `--remove` undoes them):

- `node scripts/seedExitExamEligibleStudents.js`: three more students eligible for an exit exam (60-8305–8307).
- `node scripts/seedEvaluationScheduleActivity.js`: schedule processing/reopening history across Sept 2025, Feb 2026 and Nov 2026 for searching, filtering and exporting (Req 123-126), and a second pending exit-exam request.

Dina Sherif (60-8303) also has a submitted graduation plan in which her approved exit exam covers CSEN 1001.

## API References

The server mounts its JSON API under `/api`. Most endpoints require a bearer token; role permissions and request bodies are validated by the server.

| Method | Route | Purpose |
| --- | --- | --- |
| `POST` | `/api/auth/login` | Sign in and receive an access token |
| `POST` | `/api/advising-schedule-drafts` | Create a student's advising schedule draft |
| `PUT` | `/api/advising-schedule-drafts/:id/courses/:offeringId/slots/:type` | Select a lecture, tutorial, or lab slot |
| `POST` | `/api/advising-schedule-drafts/:id/ready` | Submit a complete draft for student review |
| `POST` | `/api/advising-schedule-drafts/:id/process` | Process a reviewed schedule |
| `POST` | `/api/advising-drafts/:id/extra-hours` | Submit an extra-hours request |
| `POST` | `/api/extra-hours/:id/decision` | Record a Coordinator decision |
| `GET` | `/api/schedule-activity` | Read schedule activity available to the signed-in user |
| `GET` | `/api/advising-students/:id/time-machine` | Graduation Time Machine data for one advising student |
| `GET` | `/api/policy-sandbox` | Policy Sandbox data (Coordinator only) |
| `GET` | `/api/advisors/balance` | Preview an even advisor workload (Coordinator only) |
| `POST` | `/api/advisors/balance` | Apply the chosen balance moves |
| `POST` | `/api/advisors/balance/undo` | Undo a balance |

All responses use one JSON envelope: `{ "success": true, "data": ... }` on success, or `{ "success": false, "error": "message" }` with a matching HTTP status (400, 401, 403, 404, 409).

## Tests

Run the automated suites from their folders:

```bash
cd client
npm test -- --run
```

```bash
cd server
npx jest --runInBand
```

The client has 538 Vitest + React Testing Library tests in 59 files; the server has 70 Jest + Supertest test files. Server tests need a local MongoDB test database run as a replica set (see Build Status).

Examples of server integration tests (Jest), with the file to run:

| # | Test | File |
| --- | --- | --- |
| 1 | `Req62/74 creates and reloads an incomplete draft without preferences; no student/admin edit access` | `tests/advisingDraft.integration.test.js` |
| 2 | `Req70/71 excludes completed, unmet-prerequisite, future-semester and unpublished courses` | `tests/advisingDraft.integration.test.js` |
| 3 | `Req63 requires mandatory courses first and Req79 reports missing mandatory courses` | `tests/advisingDraft.integration.test.js` |
| 4 | `Req76 rejects timetable overlap and reserves the last seat once across two concurrent students` | `tests/advisingDraft.integration.test.js` |
| 5 | `Req87/91 wallet settlement adds courses atomically, then slots, review, processing and reopening use the actual schedule` | `tests/advisingDraft.integration.test.js` |
| 6 | `applies only the chosen moves through the usual assignment, and skips a student changed since the preview` | `tests/workloadBalancer.test.js` |
| 7 | `undoes a balance, leaving previously unassigned students with their new advisor` | `tests/workloadBalancer.test.js` |
| 8 | `previews an even split, keeps students in the middle of advising, and changes nothing` | `tests/workloadBalancer.test.js` |

Run one file with, for example, `npx jest --runInBand tests/workloadBalancer.test.js` from `server/`.

For manual API checks, use Postman with base URL `http://localhost:5000/api`: call `POST /auth/login` with a seeded account, then send the returned token as `Authorization: Bearer <token>` on the other requests in [API References](#api-references).

## Contribute

Contributions from the project team are welcome. Create a feature branch, install dependencies in `client/` and `server/`, configure `server/.env` from `.env.example`, and run the relevant tests before opening a pull request. Keep secrets and real student/payment data out of commits. Include a description, verification steps, and screenshots for UI changes. The project remains in development; report bugs with steps to reproduce and expected versus actual behavior.

## Credits

- German University in Cairo MET curriculum and course pages: [GUC](https://www.guc.edu.eg/).
- Framework documentation: [React](https://react.dev/), [Vite](https://vite.dev/), [Node.js](https://nodejs.org/), [Express](https://expressjs.com/), [MongoDB](https://www.mongodb.com/docs/) and [Mongoose](https://mongoosejs.com/docs/).
- Testing documentation: [Vitest](https://vitest.dev/), [Jest](https://jestjs.io/), [React Testing Library](https://testing-library.com/docs/react-testing-library/intro/), [Supertest](https://github.com/ladjs/supertest) and [Postman](https://learning.postman.com/).
- Integrations: [Stripe API documentation](https://docs.stripe.com/), [Stripe test cards](https://docs.stripe.com/testing), [Google Calendar API guides](https://developers.google.com/calendar/api/guides/overview) and [Nodemailer](https://nodemailer.com/).
- Accessibility guidance: [WCAG 2.2](https://www.w3.org/TR/WCAG22/) and the [WAI-ARIA Authoring Practices](https://www.w3.org/WAI/ARIA/apg/).
- README structure: the course's README.MD file template.

## License

This project is licensed under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), as required for projects that use Stripe.

Third-party packages keep their own licenses (for example React, Express and Mongoose are MIT-licensed). Stripe and Google services are used under their own terms of service, in test (sandbox) mode only.
