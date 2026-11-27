# Req87 — Coordinator decisions

> As a Coordinator, I should be able to approve or reject an extra-hours request and provide a response note.
>
> Approval confirms the eligibility rules and itemized cost, then makes the request available for the student to settle. Approval alone does not activate the extra hours or add the courses to the usable schedule.

## Live checks, 26 November 2026

13 authenticated localhost checks passed. Real submitted Mazen request approved with a retained note, total EGP3200 and Awaiting Payment Choice. Entire draft document unchanged, with no charge or extra-hours entitlement created. Blank/whitespace/null/object/overlength notes rejected; Advisor/Student forbidden; unsupported decision rejected; duplicate approval and changing Approved to Rejected blocked. Owned Req86 fixture01 failed a fresh GPA-probation recheck, had its GPA restored in finally, then was rejected through the real endpoint with a note and no charge/activation.

The affected fixture statuses changed intentionally: Mazen is now Approved and fixture01 Rejected. Previous Req86 baseline counts no longer apply.

## Regression and CI

Existing extra-hours tests cover concurrent decisions (one winner), rollback on failed save, live standing/limit checks, valid graduation limit, rejection and settlement refusal, role matrix, note validation and approval without charges/activation. Added forged-price/current-rate assertions and the exact2000-character note boundary. Advising-draft integration tests cover eligibility and schedule integration.

GitHub Actions uses a disposable local Mongo8 replica set and a test-named database, with no team credentials. It runs the backend suites and focused frontend tests, lint and production build. CI result pending; this document does not yet claim the GitHub run passed. The live13cases are independent of that pending result.
