# Extra-hours integration boundaries

Ahmed Kabil's confirmed scope is requirements84–88,90–92,95 and96. His Scrum Master removed83 from his assignment. The independent module implements request review, search/filtering, withdrawal, settlement, and history. Request83 is an external input contract requiring the teammates' advising draft, standard allowance and graduation eligibility sources. Requirements84 and95 explicitly list82 as a dependency; their screens work independently with fixtures, but reopening integration is not claimed complete.

## Request creation contract for requirement 83

`ExtraHoursRequest` stores an immutable server-produced snapshot: `student`, requesting `advisor`, `academicTerm`, `allowance`, `baseHours` (excluding the requested extra courses), verified `graduatingWithinYear`, and distinct `courses` with catalogue identity/code/name, actual credit hours and repeated/new classification. Its initial history entry should identify the submitting Advisor and date. Do not accept allowance, graduation eligibility, course hours or prices directly from the browser. No public creation endpoint is exposed until those authoritative sources are available.

`extraHoursService.eligibility` enforces probation exclusion, the 34-hour ceiling and the three-hours-above-allowance rule for students not graduating within a year. Rates are always computed on the server: repeated EGP 1,000/hour, new EGP 800/hour. Missing academic standing blocks approval. Approval alone produces no usable hours or financial charge.

`baseHours` excludes the extra courses already represented by active entitlements; eligibility adds those active entitlements itself. Do not count the same hours both in the draft base and in an entitlement. Request history entries record the Coordinator decision, settlement option and settlement status at the time of the transition; later financial/reopening handlers should retain those snapshots.

## Settled hours and courses

`ExtraHoursEntitlement` is created atomically only after verified payment or confirmed deferral. Read active entitlements by `student` and `academicTerm` when calculating the advising draft's approved extra allowance and usable requested courses. These records do not directly mutate or process a draft, assign slots, or bypass prerequisites/capacities. The advising builder must consume them before requirements 91/92 can be called fully integrated. The cancellation/refund owner must revoke the entitlement in the same transaction as their reversal and append a history event; do not delete prior records.

## Financial records

`UniversityInstallment` holds a student's dated installments. Confirmation selects their earliest unpaid future installment. Missing installments block confirmation rather than invent a due date. `extraHoursInstallmentService` now consumes outstanding deferred `ExtraHoursCharge` records and exposes the student's next bill through `GET /api/extra-hours/installments/next` and the Extra-hours requests screen. Its total is the known `baseAmount` plus outstanding deferred charges. Unknown base university fees remain null with explicit UI wording, rather than being invented as zero. Wallet/gateway payments are excluded. A deferral is `Outstanding`, not `Paid`, and never creates a wallet debit or credit.

`ExtraHoursCharge` has a unique request, amount, payment method, transaction/deferred reference, status and optional installment link. `WalletTransaction` retains payment debits with their resulting balance. A transaction updates the request, charge, wallet movement and activation together. MongoDB Atlas or another replica set is required.

## Sandbox gateway

Set `STRIPE_TEST_SECRET_KEY=sk_test_...` locally in the server environment and restart the server. Live keys are rejected. Hosted Stripe Checkout collects payment details on Stripe; this app has no card-number/CVV/password fields or storage. Prices and request/student metadata are server-generated. After returning, open the request and click **Check gateway payment**: the server retrieves the session from Stripe and checks test mode, ownership, currency, full amount and paid status before activation. A browser's claim of payment never activates hours. Opening checkout locks out wallet payment to avoid charging through both methods. A provider-confirmed decline is recorded as Failed; an expired unpaid session is Cancelled. Both retain history without a charge or entitlement. Retries of those terminal failed/cancelled payments and reversals belong to separately assigned requirements 93/102.

Checkout preparation is exclusive, with a60-second lease for recovery after a server crash. An ambiguous creation response keeps wallet payment locked and lets a later attempt reuse the same Stripe idempotency key. A definite pre-creation rejection may release the method lock; a timeout, malformed response, server error or idempotency conflict does not prove that no checkout exists. Existing valid sessions are retrieved rather than recreated. This preparation recovery is distinct from retrying a terminal failed/cancelled payment.

Provider contract: https://docs.stripe.com/api/checkout/sessions/create and https://docs.stripe.com/api/checkout/sessions/retrieve . Real hosted sandbox success, published declined-card and expired-checkout acceptance tests passed on14 November2026. Mocked provider tests remain separately identified; they are not evidence of a real Stripe payment.

## Routes and roles

- `GET /api/extra-hours`: Coordinator sees all and may combine exact student ID, Advisor, decision, option and settlement-status filters. Advisors see only requests they submitted; advising students see their own request/history. Administrator and normal students are denied.
- `GET /api/extra-hours/:id`: same ownership scope, including history.
- `GET /api/extra-hours/installments/next`: advising student only, own next installment and outstanding deferred charges; ignores any caller-supplied student ID.
- `POST /:id/decision`: Coordinator only, pending requests, required note, eligibility enforced for approval.
- `POST /:id/withdraw`: submitting Advisor only, pending requests only.
- `POST /:id/choice`: owner advising student, approved request, explicit `Pay Now` or `Next Installment`.
- `POST /:id/pay-wallet`, `/checkout`, `/confirm-gateway`: owner advising student only.

## Independent test data

Run `node scripts/seedExtraHoursDemo.js` after configuring the local database. It creates eight pending requests and four explicitly named demo accounts with password `Password123!`, a demo opening wallet credit and future demo installments. It never resets an existing account/wallet/request. Do not use it in production. Names, student IDs and email prefixes mark every fixture as demo data. Fixtures are not proof that requirement 83 has been integrated.

Use request ending `1` for wallet payment by `extra.hours.demo@student.guc.edu.eg` and request ending `3` for deferral by the separate student `extra.hours.defer@student.guc.edu.eg`. Request ending `2` is a repeated-course withdrawal fixture; request ending `4` is for rejection. Requests ending `5–8` are spare fixtures, not additional allowance: trying to activate the same course twice must be rejected. The separate deferral student prevents the two successful settlement demonstrations from violating the combined allowance/course-uniqueness checks.
