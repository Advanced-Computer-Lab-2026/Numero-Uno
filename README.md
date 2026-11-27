# University Scheduling System

A MERN-based University Scheduling System developed as part of the ACL course project.

## Technologies

- Frontend: React + Vite
- Backend: Node.js + Express
- Database: MongoDB Atlas
- ODM: Mongoose
- Authentication: JWT
- Password Hashing: bcrypt
- API Testing: Postman

---
## Local setup and evaluation data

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

## Stripe, payments and wallets

Extra-hours approval does not activate hours or courses. The student must settle an approved request first. The supported settlement paths are:

- **Wallet**: deducts the approved amount immediately when the wallet has enough balance.
- **Pay by card**: opens Stripe Checkout. Return to the application and use **Check gateway payment** if verification is not automatic.
- **Next installment**: creates an outstanding deferred charge and activates the approved hours; it is not a paid receipt.

For Stripe sandbox testing only, use the public test card `4242 4242 4242 4242`, expiry `12/34`, and CVC `123`. Never place those values in the application environment or database. Card fields are entered on Stripe-hosted Checkout; the platform stores only payment metadata such as the provider reference, amount, status and timestamps.

The payment lifecycle is visible in the request history and includes statuses such as `Awaiting Payment Choice`, `Awaiting Payment`, `Paid`, `Failed`, `Cancelled`, `Refunded`, `Deferred to Next Installment`, and `Not Applicable`. A failed or cancelled gateway attempt must not charge the student or activate hours. A wallet payment requires the full amount; split payments are not supported.

Wallet balances and transaction history are seeded idempotently by `npm run seed`. The wallet history records credits, debits, references and running balances; refunds and deferred-charge reversals are handled through the request's financial reversal workflow and retain an audit history.

### Payment-record evaluation cases (Req 93, 94, 97-102, 127)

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

### Schedule and slot-change evaluation cases (Req 35-37, 40-48, 75-82)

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

### Exit-exam and schedule-history evaluation cases (Req 108, 109, 115, 123-126)

Run from `server/` after `npm run seed:evaluation` (both are additive; `--remove` undoes them):

- `node scripts/seedExitExamEligibleStudents.js`: three more students eligible for an exit exam (60-8305–8307).
- `node scripts/seedEvaluationScheduleActivity.js`: schedule processing/reopening history across Sept 2025, Feb 2026 and Nov 2026 for searching, filtering and exporting (Req 123-126), and a second pending exit-exam request.

Dina Sherif (60-8303) also has a submitted graduation plan in which her approved exit exam covers CSEN 1001.

---
## Project Structure

```text
Numero-Uno-main/
│
├── client/                 # React frontend
│
├── server/                 # Node.js + Express backend
│   ├── controllers/
│   ├── models/
│   ├── routes/
│   ├── services/
│   ├── middleware/
│   ├── data/
│   ├── tests/
│   ├── .env.example
│   ├── index.js
│   ├── app.js
│   ├── seed.js
│   └── package.json
│
├── README.md
└── .gitignore
