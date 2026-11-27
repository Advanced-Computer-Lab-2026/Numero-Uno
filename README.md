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

The seed also provides representative notification and wallet data. Card details must only be entered on Stripe's sandbox checkout; the platform never stores card numbers or CVCs.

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

Students sign in with their lower-case dotted names (for example `omar.fathy@student.guc.edu.eg`) and the seed password. The Coordinator (`tarek.zaki@guc.edu.eg`) and the Administrator (`mona.ibrahim@guc.edu.eg`) see every record on Extra-hours payments, where searching `60-87` lists just these cases (Req 98-101) and Export CSV downloads the filtered list (Req 127). A live retry opens a new Stripe sandbox checkout only when the server has `STRIPE_TEST_SECRET_KEY`; without it the retry closes the old attempt and says the new checkout could not be opened.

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
