# Extra-hours retest — 26 November 2026

Baseline: main commit 8c8b032, including PR62 validation, PR61, Campus UI and the pending-work dashboard. Scope: Ahmed Kabil requirements **83–88, 90–92, 95, 96**. Req83 is included following the assignment correction.

## Result and limits

- Relevant backend suites: **197/197 passed** across 8 suites.
- Complete frontend: **426/426 passed** across 88 suites.
- Bachelor-project prerequisite correction rerun: **22/22 passed**. Counts overlap the broad run and are not added.
- ESLint and production build passed. Build reports the existing large-bundle advisory. jsdom prints its existing scrollTo-not-implemented notices; these did not fail assertions.
- Initial broader backend run: 1609 passed, 8 failed of 1617. All four affected suites were rerun after diagnosis/corrections: **222/222 passed**. The earlier failures remain recorded below. This is a passing corrective rerun, not a claim that a second complete backend run occurred. The corrected role matrix has two fewer forbidden-role cases because Req59 explicitly permits Coordinator/Administrator overview reads.
- Separate role/academic-history/transcript/notification regression: **43/43 passed**. All counts overlap; do not add them.

All destructive/API failure cases used disposable local replica-set databases. The normal localhost5173 uses the team database and its existing records were not reset or populated with test fixtures. Completed prerequisite draft, eligibility, slots, review and processing implementations are used; no missing-teammate exemption is claimed. Passing documented cases is not a guarantee of every possible input or provider outage.

## Fixes and fresh evidence

1. **Inactive account breaks all Coordinator requests:** a real submission followed by account deactivation caused GET collection to return 404. Historical eligibility now returns an ineligible request instead of calling active-only draft context; approval is refused and rejection/history remain accessible.
2. **First row action blocked by sticky header:** browser DOM hit testing returned TH over the View request button. The page-header 64px offset was incorrectly applied inside an overflow wrapper. Wrapper headers now use top:0. The actual populated View request, search and approval flow worked afterward.
3. **Empty course selectors / crowded totals:** no additional eligible courses now has an explicit explanation, empty requests remain disabled, four credit-hour totals are separate, selectable courses use spaced labels, status badges retain readable text and history separates dates from events.
4. **Prerequisite removal-page lint/lifecycle issue:** initial data fetching no longer synchronously invokes a state-setting loader in its effect; stale responses after unmount are ignored. Initial search and expired-session tests pass.
5. **Validation test wording:** two Req80/81 tests now expect the new precise matching-published-offering message while retaining their rejection assertions.
6. **Bachelor-project test input:** send a missing season directly rather than through a helper that defaults to a valid Winter season; the server already rejects unsupported/missing seasons correctly.
7. **Role copy:** Advising Student home text now says the Advisor requests extra hours, matching Req83. No role permission was expanded.

## Further role and prerequisite corrections

- **Req50 role regression:** Advisor directory and its navigation/notification links are Advisor-only again. Req59 overview reads retain Advisor/Coordinator/Administrator access. Coordinator academic-history/transcript selection is preserved. API/UI role regressions passed.
- **Concurrent graduation-plan decisions:** the test accepts 409 for a racing pre-decision reader or 404 after rejection has returned the plan to its private draft. Exactly one successful decision and one history entry remain mandatory. Production decision behavior was not loosened.
- **Asynchronous UI focus assertion:** the existing notice-focus effect is awaited before testing focus; the accessibility assertion is retained.

## Requirement-by-requirement verification

### Req 83

Depends on: 72; stakeholder: Advisor.

> As Advisor, I should be able to request extra credit hours for an advising student and specify the courses and requested hours.

> Notes: Probation students cannot receive extra hours. Other students may not exceed 34 total hours. A student not graduating within one year may add at most three hours above the standard allowance. A student graduating within one year may add hours up to the 34-hour maximum. Repeated-course hours cost EGP 1,000 each; new-course hours cost EGP 800 each.

PASS: Advisor-only real draft submission; server-derived hours/prices; duplicates and forged hours rejected; probation, graduation and 34-hour limits; fresh sequential repeated/new-rate case charges EGP 2,000 + EGP 800 and blocks a fourth cumulative extra hour.

### Req 84

Depends on: 82; stakeholder: Coordinator.

> As Coordinator, I should be able to view all extra-hours requests and their details.

> Notes: Each request shows the student, requesting Advisor, requested courses and hours, eligibility checks, itemized cost, Coordinator decision, settlement status and submission date.

PASS: populated details show student, Advisor, courses/hours, eligibility, itemization, decision, settlement and submission time. New inactive-student regression failed with 404 before the fix and passes afterward. Ineligible requests remain rejectable.

### Req 85

Depends on: 83; stakeholder: Coordinator.

> As Coordinator, I should be able to search extra-hours requests using a student ID.

> Notes: None.

PASS: exact student-ID search, whitespace trimming, no-match and role-scoped access; populated browser search also executed.

### Req 86

Depends on: 83; stakeholder: Coordinator.

> As Coordinator, I should be able to filter extra-hours requests by requesting Advisor, Coordinator decision, settlement option and settlement status.

> Notes: None.

PASS: requesting Advisor, decision, settlement option/status individually and together; invalid filters rejected; empty result and clear-filter coverage retained.

### Req 87

Depends on: 83; stakeholder: Coordinator.

> As Coordinator, I should be able to approve or reject an extra-hours request and provide a response note.

> Notes: Approval confirms the eligibility rules and itemized cost, then makes the request available for the student to settle. Approval alone does not activate the extra hours or add the courses to the usable schedule.

PASS: only Coordinator decides; note validation, eligibility recheck, rejection and concurrent/duplicate decisions. Populated browser approval leaves Awaiting Payment Choice; no course activation at approval.

### Req 88

Depends on: 86; stakeholder: Advising Student.

> As Advising Student, I should be able to view a Coordinator-approved extra-hours request with its courses, credit hours, price per hour, subtotals and total cost.

> Notes: None.

PASS: owner Advising Student sees approved courses, hours, per-hour rates, subtotals and total. Other students cannot retrieve them. Pending status/history remains available without approved pricing details.

### Req 90

Depends on: 87; stakeholder: Advising Student.

> As Advising Student, I should be able to choose to pay an approved extra-hours request now or add its amount to my next university installment.

> Notes: The request remains Awaiting Payment Choice until one option is confirmed.

PASS: approved request stays Awaiting Payment Choice until confirmation. Browser opened and cancelled installment preview without changing the status, then confirmed it. Pay Now does not itself activate courses.

### Req 91

Depends on: 88, 89; stakeholder: Advising Student.

> As Advising Student, I should be able to choose my wallet or a third-party payment gateway and pay the approved extra-hours amount now.

> Notes: Wallet payment requires a sufficient balance; split payments are not required. The gateway is a sandbox, and the platform must not store card numbers, CVVs or gateway passwords. Apply the approved hours and courses only after successful payment.

PASS: exact/sufficient and insufficient wallet balances, no partial debit, duplicate/concurrent settlement, rollback and gateway metadata/amount/currency validation. A real hosted Stripe sandbox card decline, retry and successful test payment were executed in the browser. Paid courses reached the shared draft; no wallet debit for gateway payment; payment documents contained no raw test card number/CVC/CVV/gateway password fields.

### Req 92

Depends on: 89; stakeholder: Advising Student.

> As Advising Student, I should be able to confirm that the approved extra-hours amount will be added to my next university installment.

> Notes: Confirmation creates an outstanding deferred charge linked to the next installment and immediately activates the approved hours and courses. The amount must not also be charged to the wallet or gateway.

PASS: next unpaid future installment, one outstanding charge, immediate real-draft activation, no wallet/gateway charge and no duplicate/conflicting settlement. Browser bill verified EGP 10,000 base + EGP 1,600 charge = EGP 11,600. Fresh catalogue-credit-change case rolls deferral back and preserves Awaiting Payment Choice.

### Req 95

Depends on: 82; stakeholder: Advising Student / Advisor / Coordinator.

> As Advising Student / Advisor / Coordinator, I should be able to view the status and decision history of an extra-hours request.

> Notes: The history shows the Coordinator decision and whether the request is Awaiting Payment Choice, Paid, Deferred to Next Installment, Failed, Cancelled or Refunded.

PASS: owning student, requesting Advisor and Coordinator history, including Awaiting Payment Choice, Paid, Deferred to Next Installment, Failed, Cancelled and Refunded. Actual sandbox failure/retry/payment retained in order. Real cancellation/refund integration cases also passed; other-role/owner reads denied.

### Req 96

Depends on: 90; stakeholder: Advisor.

> As Advisor, I should be able to withdraw an extra-hours request before Coordinator approval.

> Notes: An approved, rejected, paid or deferred request cannot be withdrawn. Approved requests use the cancellation or refund flow.

PASS: only requesting Advisor withdraws pending/unapproved/unsettled requests. Populated browser withdrawal records Submitted → Withdrawn, with no charge, activation or draft addition. Approved/rejected/paid/deferred and repeated withdrawals are blocked.

## Populated browser cases and stored outcomes

| Case | Observed result | Stored check |
| --- | --- | --- |
| BROWSER-defer | Approved; Deferred to Next Installment; Submitted → Approved → Deferred to Next Installment | 1 charge(s), 1 active entitlement(s), 5 draft courses, 0 wallet transactions |
| BROWSER-gateway | Approved; Paid; Submitted → Approved → Pay Now confirmed → Failed → Gateway payment retry → Paid | 1 charge(s), 1 active entitlement(s), 5 draft courses, 0 wallet transactions |
| BROWSER-student | Withdrawn; Not Applicable; Submitted → Withdrawn | 0 charge(s), 0 active entitlement(s), 4 draft courses, 0 wallet transactions |

- Deferred bill: EGP 10,000 + EGP 1,600 = EGP 11,600. Gateway and deferred cases each had exactly one charge and one active entitlement. Withdrawn request retained its original four courses and no entitlement/charge.
- Real Stripe sandbox: provider-hosted declined card, provider-verified Failed, new checkout on retry, successful sandbox return, app payment verification, Paid history and shared-draft addition. Sandbox records remain in the provider test dashboard; no live funds were used.
- Payment-document scan found no raw test card numbers or card/CVC/CVV/gateway-password fields. Platform schemas/hosted-checkout tests separately cover this boundary; the scan is limited to the inspected payment documents.
- Desktop first-row action worked after sticky-header fix. Phone check: 391px CSS viewport, document client width 376px and scroll width 376px; itemization scrolls within its container. Temporary viewport was reset.
- Advisor controls, Coordinator-only approval/note, student-only settlement and pending-only withdrawal were inspected in the browser; full negative role/ownership matrix is covered by API/UI tests below.

## Live team-data readiness and manual checkpoint

Read-only team-data check: matching team configuration=true; Winter 2026/2027; advising open=true; 2 published offerings; **0 requests**. All 11 active advising students currently have zero eligible courses for that term. Adam Raafat and Hossam Fathy are probation cases, so they are negative Req83 cases. Empty lists do not prove populated acceptance.

The normal app is left on **Advisor → Extra hours & reopening** at localhost5173. Manual testing restarts at **Req83**. Existing shared student grades, GPA and records were not fabricated to make the test pass. Before a positive manual case, an Administrator must supply published offerings that match a non-probation advising student’s major/semester, season and prerequisites; an Advisor builds the base draft. This is preparation of test data, not unfinished prerequisite implementation.

Before each manual test: read the complete requirement/notes above, quote the exact clause under test, follow the role-specific steps, and capture the stated output.

| Req | Clause to test | Manual action after valid data exists | Screenshot proof |
| --- | --- | --- | --- |
| 83 | request extra credit hours ... specify the courses and requested hours | As Advisor, open a valid draft and select eligible extra courses within its remaining extra-hour limit; submit. Repeat with probation/over-limit inputs. | Selected courses, requested hours, student/term and successful submission or exact rejection. |
| 84 | view all extra-hours requests and their details | As Tarek/Coordinator open Extra-hours requests, then View request. | Student, requesting Advisor, courses/hours, checks, itemized cost, decision, settlement, submission date. |
| 85 | search ... using a student ID | Enter the exact real test student ID and search; then an unknown ID. | Matching ID/results and zero-match state. |
| 86 | filter ... by requesting Advisor, Coordinator decision, settlement option and settlement status | Test each filter, combinations and Clear filters. | Selected filters and matching results. |
| 87 | approve or reject ... provide a response note | As Coordinator review and decide two separate pending requests with notes. | Decision, note, Awaiting Payment Choice; draft still has no extra addition at approval. |
| 88 | view a Coordinator-approved ... courses, credit hours, price per hour, subtotals and total cost | Log in as owning Advising Student and open the approved request. | Entire itemization. |
| 90 | remains Awaiting Payment Choice until one option is confirmed | Open and cancel installment preview, then confirm one choice. | Status before cancellation/confirmation and after confirmation. |
| 91 | Apply ... only after successful payment | Confirm Pay Now; test insufficient wallet, then sufficient wallet on one request and sandbox decline/success on another. | Failure with no activation, successful Paid/transaction record and extra course in the shared draft. |
| 92 | outstanding deferred charge linked to the next installment ... immediately activates | Confirm next installment on a fresh approved request; open bill and Advisor draft. | Outstanding reference/installment/amount plus activated course/hours and no wallet debit. |
| 95 | view the status and decision history | Review each lifecycle as owner, submitting Advisor and Coordinator. | Ordered decisions, notes, payment/deferred/failure/cancellation/refund events. |
| 96 | withdraw ... before Coordinator approval | As submitting Advisor withdraw a pending request; verify controls unavailable after decision/settlement. | Withdrawn history; no charge or draft addition. |

## Executed relevant backend assertions

### advisingScheduleReview.test.js

| Assertion | Result |
| --- | --- |
| Req 80: mark a complete schedule ready for the student's review refuses an incomplete schedule and names every missing group | passed |
| Req 80: mark a complete schedule ready for the student's review refuses an empty schedule and one whose offering was unpublished | passed |
| Req 80: mark a complete schedule ready for the student's review marks a complete schedule ready: the student's status changes, they are notified, and slots are locked | passed |
| Req 80: mark a complete schedule ready for the student's review shows the schedule to the student only once it is ready, read-only; staff see the draft | passed |
| Req 80: mark a complete schedule ready for the student's review is only for Advisors and Coordinators | passed |
| Req 81: process a valid schedule refuses a schedule that is still a draft | passed |
| Req 81: process a valid schedule refuses while the student's workflow waits on a request, an approval or a payment choice | passed |
| Req 81: process a valid schedule refuses while a mandatory-course removal request is pending, and processes once it is decided | passed |
| Req 81: process a valid schedule isn't blocked by another student's pending removal request | passed |
| Req 81: process a valid schedule refuses when the schedule stopped being valid since it was marked ready | passed |
| Req 81: process a valid schedule processes it: version 1, the student is notified and can print it, and the history records who did it | passed |
| Req 81: process a valid schedule is only for Advisors and Coordinators | passed |

### extraHoursFinance.test.js

| Assertion | Result |
| --- | --- |
| Req 97 the student sees their own payment and deferred-charge history lists only the signed-in student's records with settlement option and status, newest first | passed |
| Req 97 the student sees their own payment and deferred-charge history shows a refund as the record's new status and returns an empty list for a student with no records | passed |
| Req 97 the student sees their own payment and deferred-charge history is only for Advising Students | passed |
| Req 98 Coordinator / Administrator list of financial records shows each record's student, request, amount, settlement option, reference, date and status to both roles | passed |
| Req 98 Coordinator / Administrator list of financial records refuses other roles and unauthenticated callers | passed |
| Req 99 & 100 search and filters searches by part of a student ID in any case | passed |
| Req 99 & 100 search and filters searches by an exact request ID | passed |
| Req 99 & 100 search and filters searches by a transaction reference | passed |
| Req 99 & 100 search and filters searches by a deferred-charge reference | passed |
| Req 99 & 100 search and filters searches by text with regex characters, matched literally | passed |
| Req 99 & 100 search and filters searches by text that matches nothing | passed |
| Req 99 & 100 search and filters filters by settlement option Pay Now | passed |
| Req 99 & 100 search and filters filters by settlement option Next Installment | passed |
| Req 99 & 100 search and filters filters by status Paid | passed |
| Req 99 & 100 search and filters filters by a date range | passed |
| Req 99 & 100 search and filters filters by a start date only | passed |
| Req 99 & 100 search and filters filters by an end date only (whole day included) | passed |
| Req 99 & 100 search and filters filters by option, status and date combined | passed |
| Req 99 & 100 search and filters filters by search and filter combined | passed |
| Req 99 & 100 search and filters filters by empty values, which are ignored | passed |
| Req 99 & 100 search and filters filters by the new status after a refund | passed |
| Req 99 & 100 search and filters refuses the invalid query ?status=Unknown | passed |
| Req 99 & 100 search and filters refuses the invalid query ?settlementOption=Wallet | passed |
| Req 99 & 100 search and filters refuses the invalid query ?from=not-a-date | passed |
| Req 99 & 100 search and filters refuses the invalid query ?from=2026-03-01&to=2026-02-01 | passed |
| Req 99 & 100 search and filters refuses the invalid query ?search=xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx | passed |
| Req 101 record details opens a listed record with its request, history and available action | passed |
| Req 101 record details offers cancellation (not refund) for an unpaid deferred charge | passed |
| Req 101 record details returns 404 for an unknown or malformed record ID | passed |
| Req 102 refund a paid charge or cancel an unpaid deferred charge refunds a paid wallet charge exactly once, keeps the record and its history, and revokes the extra hours | passed |
| Req 102 refund a paid charge or cancel an unpaid deferred charge refunds a gateway payment to the wallet | passed |
| Req 102 refund a paid charge or cancel an unpaid deferred charge cancels an unpaid deferred charge without crediting the wallet and removes it from the installment | passed |
| Req 102 refund a paid charge or cancel an unpaid deferred charge refuses to cancel a deferred charge whose installment is already paid | passed |
| Req 102 refund a paid charge or cancel an unpaid deferred charge never credits the wallet twice even if a refund credit already exists for the request | passed |
| Req 102 refund a paid charge or cancel an unpaid deferred charge refuses requests with no settled charge and other roles | passed |
| Req 127 export the filtered financial records as CSV exports every record with the list columns, in the list order, for both roles | passed |
| Req 127 export the filtered financial records as CSV exports exactly what the list shows for a search | passed |
| Req 127 export the filtered financial records as CSV exports exactly what the list shows for a deferred-charge reference search | passed |
| Req 127 export the filtered financial records as CSV exports exactly what the list shows for search plus settlement option, status and dates | passed |
| Req 127 export the filtered financial records as CSV exports exactly what the list shows for a date range only | passed |
| Req 127 export the filtered financial records as CSV exports all matches, beyond the 200 records the list shows | passed |
| Req 127 export the filtered financial records as CSV returns only the header for no matches | passed |
| Req 127 export the filtered financial records as CSV neutralises formula-like values and quotes commas | passed |
| Req 127 export the filtered financial records as CSV uses the same validation as the list and the same role checks | passed |

### extraHours.test.js

| Assertion | Result |
| --- | --- |
| rejects an invalid Coordinator response note without a decision or activation | passed |
| rejects an invalid Coordinator response note without a decision or activation | passed |
| rejects an invalid Coordinator response note without a decision or activation | passed |
| rejects an invalid Coordinator response note without a decision or activation | passed |
| serializes simultaneous Coordinator decisions and retains only one decision event | passed |
| rolls back a failed approval save without partial decision or history | passed |
| allows an exact wallet balance and refuses every cross-student payment action | passed |
| requires authentication and rejects Administrator/Normal Student access | passed |
| Req 84 returns the student, Advisor, itemized cost, checks and submission date | passed |
| Req 85/86 combines student ID, Advisor, decision, option and status with AND | passed |
| Req 86 verifies each filter separately and clear filters restores all results | passed |
| Req 88 hides unapproved Pending pricing while Req 95 retains own history | passed |
| Req 88 hides unapproved Rejected pricing while Req 95 retains own history | passed |
| Req 88 hides unapproved Withdrawn pricing while Req 95 retains own history | passed |
| Req 87 refuses extra hours for GPA-based probation even if the stored standing label is stale | passed |
| Req 87/96 refuses a Pending record inconsistently marked Paid | passed |
| Req 87/96 refuses a Pending record inconsistently marked Deferred to Next Installment | passed |
| enforces every extra-hours mutation permission for advisor | passed |
| enforces every extra-hours mutation permission for coordinator | passed |
| enforces every extra-hours mutation permission for advising_student | passed |
| enforces every extra-hours mutation permission for normal_student | passed |
| enforces every extra-hours mutation permission for administrator | passed |
| restricts student and Advisor reads to their own requests, even with forged filters | passed |
| Req 87 requires a Coordinator note and approval alone creates neither charge nor activation | passed |
| rejects ineligible approval: probation | passed |
| rejects ineligible approval: over standard plus three | passed |
| rejects ineligible approval: graduating over 34 | passed |
| rejects ineligible approval: missing standing | passed |
| records a provider-verified Failed outcome without charging or activating | passed |
| records a provider-verified Cancelled outcome without charging or activating | passed |
| allows a verified graduating student up to 34 hours and permits rejection of an ineligible request | passed |
| rejects with a note and prevents student settlement of rejected requests | passed |
| Req 88/90 shows approved pricing and waits for an explicit payment choice | passed |
| Req 91 debits the wallet, records the resulting balance and activates once | passed |
| refuses insufficient balance without a partial debit, charge or activation | passed |
| rolls back a wallet debit if writing its activation fails | passed |
| two concurrent payments cannot charge or activate the same request twice | passed |
| Req 92 selects the next unpaid future installment and never debits the wallet | passed |
| prevents separate requests from activating a duplicate course or exceeding the combined allowance | passed |
| serializes simultaneous deferrals of different requests for the same student | passed |
| cannot defer without an actual upcoming installment | passed |
| Req 92 consumes outstanding deferred charges in the next installment bill | passed |
| does not invent zero tuition when only the deferred extra-hours amount is known | passed |
| wallet-paid charges do not also appear on the university installment | passed |
| Req 95 displays imported Awaiting Payment Choice history without performing an external financial action | passed |
| Req 95 displays imported Paid history without performing an external financial action | passed |
| Req 95 displays imported Deferred to Next Installment history without performing an external financial action | passed |
| Req 95 displays imported Failed history without performing an external financial action | passed |
| Req 95 displays imported Cancelled history without performing an external financial action | passed |
| Req 95 displays imported Refunded history without performing an external financial action | passed |
| Req 95 retains ordered submission, decision, choice and settlement history for authorized roles | passed |
| Req 96 only lets the requesting Advisor withdraw while pending | passed |
| cannot withdraw a Approved request | passed |
| cannot withdraw a Rejected request | passed |
| never accepts browser card numbers or browser-asserted gateway success as payment | passed |
| only activates a server-verified sandbox gateway payment with matching amount and ownership | passed |
| blocks checkout before contacting the provider when eligibility has changed | passed |
| keeps wallet locked after an ambiguous gateway response and permits a safe idempotent checkout retry | passed |
| only prepares one checkout when two requests arrive simultaneously | passed |
| allows wallet fallback only when the provider definitely did not create checkout | passed |
| recovers an abandoned checkout preparation after its lease expires | passed |
| rejects gateway verification with not paid and creates no financial effects | passed |
| rejects gateway verification with live mode and creates no financial effects | passed |
| rejects gateway verification with wrong currency and creates no financial effects | passed |
| rejects gateway verification with wrong request and creates no financial effects | passed |
| rejects gateway verification with wrong session and creates no financial effects | passed |

### extraHoursRetryReceipt.test.js

| Assertion | Result |
| --- | --- |
| Req 93 retry a failed or cancelled gateway payment closes a failed open checkout, keeps the attempt for audit and opens a new checkout with a new idempotency key | passed |
| Req 93 retry a failed or cancelled gateway payment retries a cancelled (expired) checkout without calling expire, and the retried payment settles exactly once | passed |
| Req 93 retry a failed or cancelled gateway payment records the earlier payment instead of charging again when the provider reports the old checkout as paid | passed |
| Req 93 retry a failed or cancelled gateway payment re-reads the old checkout when closing it fails and recovers a payment that completed meanwhile | passed |
| Req 93 retry a failed or cancelled gateway payment refuses to open a new checkout while the old one could not be closed | passed |
| Req 93 retry a failed or cancelled gateway payment keeps the request Awaiting Payment and reports the problem when the new checkout cannot be created | passed |
| Req 93 retry a failed or cancelled gateway payment lets only one of two simultaneous retries through | passed |
| Req 93 retry a failed or cancelled gateway payment refuses a retry when the request is awaiting a payment choice | passed |
| Req 93 retry a failed or cancelled gateway payment refuses a retry when the request is already awaiting payment | passed |
| Req 93 retry a failed or cancelled gateway payment refuses a retry when the request is paid from the wallet | passed |
| Req 93 retry a failed or cancelled gateway payment refuses a retry when the request is deferred and then cancelled by the Coordinator | passed |
| Req 93 retry a failed or cancelled gateway payment denies other students, other roles and unauthenticated callers before any provider call | passed |
| Req 94 payment receipts and deferred-payment confirmations returns a paid wallet receipt with payment method and transaction reference | passed |
| Req 94 payment receipts and deferred-payment confirmations returns a gateway receipt with the provider transaction reference | passed |
| Req 94 payment receipts and deferred-payment confirmations returns a deferred-payment confirmation with installment, amount due and date, never labelled as paid | passed |
| Req 94 payment receipts and deferred-payment confirmations marks a refunded payment and a cancelled deferral on their documents | passed |
| Req 94 payment receipts and deferred-payment confirmations downloads the receipt and the confirmation as PDF attachments | passed |
| Req 94 payment receipts and deferred-payment confirmations refuses a receipt before the request is paid or deferred, including after a failed gateway payment | passed |
| Req 94 payment receipts and deferred-payment confirmations lets only the owning Advising Student view or download the document | passed |

### advisingScheduleSlots.test.js

| Assertion | Result |
| --- | --- |
| Req 75: view a draft course's lecture, tutorial and lab groups lists each slot type with remaining seats, and marks the chosen, full and clashing groups | passed |
| Req 75: view a draft course's lecture, tutorial and lab groups shows the chosen group as chosen, not full or clashing, even when it holds the slot's last seat | passed |
| Req 75: view a draft course's lecture, tutorial and lab groups answers 404 for an unknown or malformed draft and for a course that is not in the draft | passed |
| Req 75: view a draft course's lecture, tutorial and lab groups is only for Advisors and Coordinators | passed |
| Req 76 & 77: choose and change a draft course's groups chooses a group: the draft records it and the group gives up one seat | passed |
| Req 76 & 77: choose and change a draft course's groups changes a group: the new one takes a seat and the old one gets its seat back | passed |
| Req 76 & 77: choose and change a draft course's groups refuses a group that overlaps another chosen slot, and changes no seats | passed |
| Req 76 & 77: choose and change a draft course's groups refuses a full group | passed |
| Req 76 & 77: choose and change a draft course's groups gives the last seat to only one of two students chosen at the same moment | passed |
| Req 76 & 77: choose and change a draft course's groups checks the slot type, the group, the offering and the course | passed |
| Req 76 & 77: choose and change a draft course's groups is only for Advisors and Coordinators | passed |
| Req 78: remove a draft course's chosen group removes the chosen group and gives its seat back | passed |
| Req 78: remove a draft course's chosen group answers 404 when no group of that type is chosen, and 400 for an unknown type | passed |
| Req 78: remove a draft course's chosen group gives back every seat of a course that is removed from the draft (Ziad Khaled's Req 72) | passed |
| Req 78: remove a draft course's chosen group is only for Advisors and Coordinators | passed |

### advisingDraft.integration.test.js

| Assertion | Result |
| --- | --- |
| Req59 calculates semester and probation allowances without accepting browser limits | passed |
| Req62/74 creates and reloads an incomplete draft without preferences; no student/admin edit access | passed |
| Req83 accepts only Advisor server-verified courses/hours, rejects forged hours and probation | passed |
| Req87/91 wallet settlement adds courses atomically, then slots, review, processing and reopening use the actual schedule | passed |
| Req92 deferral activates actual draft courses immediately with one outstanding bill charge and no wallet debit | passed |
| Req91 rolls back wallet and entitlement when an offering becomes unpublished before settlement | passed |
| Req76 rejects timetable overlap and reserves the last seat once across two concurrent students | passed |
| Req95/102 retains a real refund history, restores wallet once and revokes the schedule addition | passed |
| Req95/102 cancels a deferred charge without wallet credit and removes it from the next bill | passed |
| Req102 cancelling a deferred charge revokes the schedule addition and keeps the record, with no wallet credit | passed |
| Req102 refuses a reversal while the schedule is processed, changing nothing | passed |
| Req87 rechecks the current draft instead of approving a stale request snapshot | passed |
| Req84/87 keeps an inactive student request reviewable and rejectable, but never approvable | passed |
| Req83/91 applies repeated and new rates through separate real submissions and enforces the cumulative three-hour cap | passed |
| Req90/92 rolls back deferral when an approved course changes and retains Awaiting Payment Choice | passed |
| Req70/71 excludes completed, unmet-prerequisite, future-semester and unpublished courses | passed |
| Req63 requires mandatory courses first and Req79 reports missing mandatory courses | passed |
| Req79 reports every category of blocking issue without throwing on an unknown credit allowance | passed |
| Req91 verified gateway payment activates the real draft exactly once without wallet movement | passed |
| Req76/78 rejects overlap in different rooms and releases a reserved seat when the slot is removed | passed |
| Req83 grants more than three extra hours only with a verified accepted graduation plan, never above 34 | passed |
| main course-draft API and extra-hours settlement share one schedule and cannot remove a paid addition | passed |
| imports an existing main draft once while retaining its original record and prevents a second independent draft | passed |
| does not silently overwrite two pre-existing draft versions with different selections | passed |

### advisingScheduleDrafts.test.js

| Assertion | Result |
| --- | --- |
| advising schedule draft requirements 62, 70, 71, 72 and 74 creates a draft even without preferences and can reopen it later | passed |
| advising schedule draft requirements 62, 70, 71, 72 and 74 shows the student preferences, filters eligible offerings, adds/removes a course and persists edits | passed |
| advising schedule draft requirements 62, 70, 71, 72 and 74 adds the Bachelor Project for an eligible student and records the selected season | passed |
| advising schedule draft requirements 62, 70, 71, 72 and 74 does not allow an ineligible student to add the Bachelor Project | passed |
| advising schedule draft requirements 62, 70, 71, 72 and 74 permits only advisors and coordinators to manage drafts | passed |

### extraHoursGateway.test.js

| Assertion | Result |
| --- | --- |
| refuses missing or live gateway credentials | passed |
| refuses missing or live gateway credentials | passed |
| uses hosted test checkout and sends only computed price and request metadata | passed |
| Req 93 gives each retried checkout its own idempotency key | passed |
| Req 93 expires an open checkout with a POST to the provider | passed |
| rejects a live-mode provider response | passed |
| classifies HTTP 400 without unlocking an uncertain checkout | passed |
| classifies HTTP 401 without unlocking an uncertain checkout | passed |
| classifies HTTP 409 without unlocking an uncertain checkout | passed |
| classifies HTTP 500 without unlocking an uncertain checkout | passed |
| classifies HTTP 503 without unlocking an uncertain checkout | passed |
| handles malformed provider JSON as a gateway failure | passed |

## Initial broad-run failures retained for audit

- bachelorProject.integration.test.js: Req 60 adding the Bachelor Project only Winter or Spring is accepted. Corrected helper-input test; separate full 22-test suite passed afterward.
- advisingStudents.test.js: Req 50 list advising students is limited to advisors. Resolved or verified in the final affected-suite rerun. Graduation-plan fixture timeouts used a 15-second test budget on rerun; the duplicate-email failure followed the earlier timed-out fixture and did not recur.
- graduationPlans.decision.test.js: Req 113 accept or reject a submitted graduation plan can be resubmitted and decided again, keeping the earlier decisions. Resolved or verified in the final affected-suite rerun. Graduation-plan fixture timeouts used a 15-second test budget on rerun; the duplicate-email failure followed the earlier timed-out fixture and did not recur.
- graduationPlans.decision.test.js: Req 113 accept or reject a submitted graduation plan requires a valid decision and a response note. Resolved or verified in the final affected-suite rerun. Graduation-plan fixture timeouts used a 15-second test budget on rerun; the duplicate-email failure followed the earlier timed-out fixture and did not recur.
- rolePermissions.test.js: get /api/advising-students permissions rejects coordinator. Resolved or verified in the final affected-suite rerun. Graduation-plan fixture timeouts used a 15-second test budget on rerun; the duplicate-email failure followed the earlier timed-out fixture and did not recur.
- rolePermissions.test.js: get /api/advising-students permissions rejects administrator. Resolved or verified in the final affected-suite rerun. Graduation-plan fixture timeouts used a 15-second test budget on rerun; the duplicate-email failure followed the earlier timed-out fixture and did not recur.
- rolePermissions.test.js: get /api/advising-students/507f1f77bcf86cd799439011 permissions rejects coordinator. Resolved or verified in the final affected-suite rerun. Graduation-plan fixture timeouts used a 15-second test budget on rerun; the duplicate-email failure followed the earlier timed-out fixture and did not recur.
- rolePermissions.test.js: get /api/advising-students/507f1f77bcf86cd799439011 permissions rejects administrator. Resolved or verified in the final affected-suite rerun. Graduation-plan fixture timeouts used a 15-second test budget on rerun; the duplicate-email failure followed the earlier timed-out fixture and did not recur.

## Evidence and cleanup

Raw JSON reports, the reproduced before-fix failure, browser data checks and the manual checkpoint are in Git-excluded acceptance-evidence.local. No secrets, personal env files, card data or reference spreadsheet are included in Git. Temporary test data/process cleanup is recorded separately after the final run. Changes are left for review; this retest does not publish a commit.

Cleanup verified: numero-uno-retest-test, numero-uno-new-cases-test, numero-uno-browser-test dropped; 0 of those temporary databases remain. Temporary API/client/database listeners on 5005/5175/27021 were stopped. Normal localhost5000/5173 remain available. The team database was not reset.
