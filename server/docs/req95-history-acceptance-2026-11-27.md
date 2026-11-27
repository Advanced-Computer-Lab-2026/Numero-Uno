# Req 95 status and decision history acceptance

Requirement: Advising Student, requesting Advisor and Coordinator can view extra-hours status and decision history. Notes require Coordinator decision and Awaiting Payment Choice, Paid, Deferred to Next Installment, Failed, Cancelled and Refunded states.

## Evidence

Live read-only checks use actual Mazen wallet payment, Yassin Stripe payment, Dina deferral and Nadim provider-confirmed cancellation/retry. Compare full decision, response note, status and history across all three permitted roles and repeat reads. Require valid chronological dates, retained decision notes, unchanged stored history and 404 for another student or unrelated Advisor. These checks do not alter any completed payment.

Isolated integration workflows cover real application transitions for approval, rejection, wallet settlement, deferral, refunds and cancellation; provider decline and late-success cases use explicit mocks. Imported historical states are contract coverage only and are not counted as live financial workflows.

Added cross-role/repeated-read immutability and rejection/deferral history regressions. Added UI cases for each required settlement state, event order, semantic dates and response notes rendered as text rather than markup. CI also runs the finance integration suite, including application refund/cancellation transitions, alongside the existing payment, draft, gateway and retry suites.

The status/history UI already uses readable dates, a spaced timeline and module colours; no production UI change was needed. Exact test results are recorded on the pull request.
