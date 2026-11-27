# Req 84 — Coordinator request visibility

Verified manually on 26 November 2026.

> As a Coordinator, I should be able to view all extra-hours requests and their details.
>
> Each request shows the student, requesting Advisor, requested courses and hours, eligibility checks, itemized cost, Coordinator decision, settlement status and submission date.

| Clause | Observed result | Evidence |
| --- | --- | --- |
| Coordinator can view all requests | Tarek's unfiltered list displayed the three current requests: Dina, Mazen and Exit Exam Test. | User-supplied request-list evidence and live browser verification. |
| Student and requesting Advisor | Mazen/Heba, Dina/Nadia and Exit Exam Test/Salma displayed correctly on separate detail views. | User-supplied detail views. |
| Requested courses and hours | Mazen: CSEN 703, 4 hours. Dina: PHYSp 301, 2 hours. Exit Exam Test: AS 102, 2 hours. | User-supplied detail views. |
| Eligibility checks | Eligible, with allowance, projected total, limit and graduation flag displayed. | Mazen 31/31; Dina 34/34; Exit Exam Test 2/27. |
| Itemized cost | Each line shows type, hours, price per hour and subtotal; total matches. | Mazen 4 x EGP800 = EGP3,200; Dina and Exit Exam Test each 2 x EGP800 = EGP1,600. |
| Coordinator decision and settlement status | Pending and Not Applicable displayed separately. | All three request detail views. |
| Submission date | Date and time displayed on list and details. | User-supplied detail views. |

Result: Req 84 manually passed. This does not sign off the separate search, filter, decision or settlement requirements.

## Changes and regression checks

- Responsive Campus detail cards and itemized total; existing permissions and decision/payment actions retained.
- Reads stop waiting after 15 seconds. Superseded list reads cancel silently and release the loading indicator. Writes are not automatically cancelled or retried.
- Persistent inline errors retain Try again; accessible dismissible error notifications use a readable warning card.
- Database connection errors return a safe temporary-unavailability message. Network instability itself is not fixed by these UI changes.
- Return-destination labels update when the current detail changes.

Focused recovery/notification/error-handler tests, existing extra-hours UI tests, lint and production build are run against the publication branch. Transient connectivity was observed during manual testing; after recovery all three records loaded again. No decision or settlement was performed for this viewing requirement.

## Publication validation

32 client tests passed across the existing extra-hours UI suite and focused recovery/notification suites. Four backend database-error tests passed. ESLint and production build passed. The build reports a bundle-size advisory. The first regression run found nested paragraph markup and selectors needing to distinguish the persistent inline error from the new popup; markup and scoped assertions were corrected and the suites rerun successfully.
