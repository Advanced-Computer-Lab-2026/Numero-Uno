# Req 85 — Search extra-hours requests by student ID

> As a Coordinator, I should be able to search extra-hours requests using a student ID.

Extra notes: none. Dependency: Req83.

Manual acceptance on 26 November 2026, signed in as Dr. Tarek Zaki:

| Case | User action | Observed result |
| --- | --- | --- |
| Matching ID | Search TEST-R83-PLUS3 | Exactly one request: Mazen Adel, Dr. Heba Samir, 4 hours, EGP3,200. |
| Unknown ID | Search TEST-NOT-FOUND | Zero requests, explicit no-match message and no stale Mazen row. |
| Reset | Clear filters | Empty Student ID, All decisions, no active chip; all three requests restored. |

All three cases are evidenced by screenshots supplied by the user. Req85 passed manually.

UI reviewed against the original TA UI/UX slides and Abdallah's Campus notes: one primary Search action, visible result count, active-search feedback, readable names/IDs, neutral row striping and discoverable View request actions. Search no longer sits in an unnecessary nested card. The existing row action and request detail return were checked in the live browser after the style changes.

The PR adds a removable student-ID search chip and list presentation improvements. Advisor/settlement filter redesign remains outside this PR and awaits Req86 acceptance. No API permission, payment or academic data changes are included.

Publication validation: the existing extra-hours UI suite passes all27 tests; client ESLint and production build pass. Build retains the existing bundle-size advisory. This validation does not sign off Req86.
