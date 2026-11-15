# Extra-hours and advising integration

Ahmed's assigned scope is 84–88, 90–92, 95 and 96. Req83 was removed from his assignment, but the user subsequently authorized implementing the missing prerequisite flow. Requests now have a real advising-draft source.

## Draft and request source

Advisors/Coordinators create drafts through `/api/advising-drafts`; Administrators cannot perform their actions. Students read only their own review-ready/processed schedules. Drafts and reopened schedules are hidden. Optional ranked preferences, eligible published courses, mandatory-course ordering, saved incomplete drafts, transactional slot reservations, validation, readiness, processing and reasoned reopening are supported.

Standard allowances follow Req59: 34 hours for semesters3–4,30 for5–6,28 for7,24 from8 onward. Probation (GPA>=3.70 or probation standing) reduces this by25%, rounded up. A draft may be created while the profile is incomplete; an unknown allowance remains null and blocks processing/extra-hours approval rather than being invented.

Main's `/api/advising-schedule-drafts` contract is a compatibility adapter over the same `AdvisingDraft` used by `/api/advising-drafts`, settlement and student schedules. Its course edits cannot bypass the hour, mandatory-course, settled-course or processed-state guards. Both UI entry points therefore show the same records. The course screen uses preferences from its selected draft term and displays active approved extra hours explicitly.

Existing `AdvisingScheduleDraft` records are retained for lazy import when opened through either API. A nonconflicting record becomes one canonical draft with its existing selections. Two pre-existing versions with different selections return409 rather than silently overwriting either record. The original legacy collection is not deleted or bulk-rewritten by this merge.

Advisor-only `POST /api/advising-drafts/:id/extra-hours` accepts course IDs and requested hours. Catalogue hours, repeated/new classification, prices, allowance and draft base hours are server-derived. An accepted Coordinator graduation plan supplies within-one-year confirmation. Browser-supplied financial/eligibility fields are ignored. Probation,34-hour ceiling, non-graduating three-hour increase and duplicate request/course guards are enforced.

Mandatory-removal and bachelor-project flows are separate requirements and are not claimed fully implemented by this integration.

## Settlement and actual schedule

Coordinators alone decide requests with a note. Approval creates no activation or schedule addition. Students see their own approved course/price details and may read status/history before approval. Advisors read requests they submitted. Administrators cannot perform Coordinator review.

Wallet/gateway settlement or installment confirmation creates a unique charge and active entitlement. For draft-backed requests, the same MongoDB transaction adds the approved courses to the actual draft. Ineligible/unpublished courses, changed allowances or a noneditable draft roll back the financial writes and additions together. Legacy standalone records remain compatible; they do not fabricate a draft.

Activation does not choose arbitrary slots or process a schedule. Staff must assign required components and validate. Slot changes reserve/release seats atomically and prevent student timetable overlap across rooms. A shared student write serializes settlements and draft edits. Transactions require a replica set.

The existing weekly-schedule and registered-course APIs now consume review-ready/processed advising drafts; normal-student behavior is preserved. Reopening returns a processed schedule to Draft and hides it again. Processing blocks unresolved extra-hours requests. The separate pre-processing slot-change request workflow is absent in this checkout and is not claimed complete.

## Installments and reversals

Deferral selects the earliest actual upcoming unpaid UniversityInstallment; missing data blocks confirmation. Its bill consumes only Outstanding deferred charges. Unknown base tuition remains unknown. Paid wallet/gateway charges are excluded.

`POST /api/extra-hours-finance/:id/reverse` is Coordinator/Administrator-only, matching Req102. It requires a reason and an unreversed settled charge. Any associated schedule must be Draft. Paid amounts refund to the wallet once; deferred amounts cancel without wallet credit. Reversal releases extra-course seats, revokes entitlements, removes cancelled amounts from the bill and retains all history. A processed schedule is never silently changed.

The Coordinator request details have a reversal control. The separately owned Administrator financial-list/search/filter UI is not implemented by this integration; the reversal endpoint grants no Coordinator-review access.

## Sandbox gateway

Only a locally configured STRIPE_TEST_SECRET_KEY with an sk_test_ prefix is accepted. Hosted Stripe collects card data; the platform has no card-number/CVV/password fields or storage. Server verification checks test mode, session identity, owner/request metadata, EGP currency, full amount and successful payment. Browser return parameters never activate hours.

Exclusive checkout preparation, a recovery lease and provider idempotency prevent duplicate checkout/wallet charging. Ambiguous provider errors keep the wallet lock. Confirmed failures and expired unpaid sessions produce Failed/Cancelled history without activation. Terminal retry and receipt-download workflows are separate requirements.

## Test data

Tests use disposable databases and labelled accounts. Original Atlas records are not modified by isolated acceptance runs. The optional legacy seedExtraHoursDemo.js remains a fixture generator, not the submission flow or a mandatory setup step. Personal reports and source/evidence files remain locally Git-excluded.

<!-- latest-ta-audit -->

# Extra-hours verification and complete executed-test inventory

Audit date:15 November2026 (Africa/Cairo). Scope:requirements84–88,90–92,95,96.

## Current result

- Full backend:1181/1181 passed.
- Full frontend:279/279 passed.
- Focused audit:84/84 passed; overlaps the full suite, do not add these counts.
- Lint and production build passed. Role, ownership, lifecycle, eligibility, malformed note, exact balance, concurrency, rollback, shared draft, installment and reversal cases were checked.
- Approval now uses a transaction and the same student lock as draft edits/settlement; eligibility is rechecked inside that transaction and decision/history commit together.
- Sidebar icons added for Extra-hours requests and Advising schedules.
- The working localhost5173 was opened and Coordinator login/navigation/filter controls were checked. Its zero-request result verifies the empty state only; it is not positive Req84 detail evidence. No fake claim is made that empty production data proved populated details.
- Positive populated request/payment/schedule cases in this run use the isolated replica-set database. Earlier recorded browser wallet, installment, shared-draft and Stripe sandbox results remain historical evidence; no new real Stripe transaction is claimed by this audit.
- Every conceivable TA test cannot be enumerated or guaranteed. The exact executed assertion names/results follow; unexecuted scenarios are not called passes.

## Role boundaries

| Capability | Authorized stakeholder |
| --- | --- |
| View all/search/filter/approve/reject requests | Coordinator |
| Approved itemization, choose settlement, wallet/gateway payment or deferral | Owner Advising Student |
| Withdraw before approval | Submitting Advisor |
| View status/history | Owner Advising Student, submitting Advisor, Coordinator |
| Administrator/Normal Student access to these ten request actions | Denied |

Req102 separately permits Coordinator/Administrator financial reversals. That permission does not grant Administrator Coordinator-review access. Req83 was removed from Ahmed’s original assignment; the authorized prerequisite request/draft integration is preserved.

## Exact requirements and notes

### Req 84

Depends on:82; stakeholder:Coordinator; sprint:2; marks:2.

> As Coordinator, I should be able to view all extra-hours requests and their details.

> Notes: Each request shows the student, requesting Advisor, requested courses and hours, eligibility checks, itemized cost, Coordinator decision, settlement status and submission date.

**PASS for documented cases:** Complete Coordinator collection/details and role restrictions.

### Req 85

Depends on:83; stakeholder:Coordinator; sprint:2; marks:2.

> As Coordinator, I should be able to search extra-hours requests using a student ID.

> Notes: (None.)

**PASS for documented cases:** Exact student ID, whitespace, no match and owner isolation.

### Req 86

Depends on:83; stakeholder:Coordinator; sprint:2; marks:2.

> As Coordinator, I should be able to filter extra-hours requests by requesting Advisor, Coordinator decision, settlement option and settlement status.

> Notes: (None.)

**PASS for documented cases:** Each filter alone, AND combinations, clear filters and invalid values.

### Req 87

Depends on:83; stakeholder:Coordinator; sprint:2; marks:2.

> As Coordinator, I should be able to approve or reject an extra-hours request and provide a response note.

> Notes: Approval confirms the eligibility rules and itemized cost, then makes the request available for the student to settle. Approval alone does not activate the extra hours or add the courses to the usable schedule.

**PASS for documented cases:** Coordinator-only decisions, note validation, eligibility, probation, current hours, concurrent decisions and failure rollback. Approval creates no charge or activation.

### Req 88

Depends on:86; stakeholder:Advising Student; sprint:2; marks:2.

> As Advising Student, I should be able to view a Coordinator-approved extra-hours request with its courses, credit hours, price per hour, subtotals and total cost.

> Notes: (None.)

**PASS for documented cases:** Owner-only approved itemized courses/hours/rates/subtotals/total; unapproved status/history retained.

### Req 90

Depends on:87; stakeholder:Advising Student; sprint:2; marks:2.

> As Advising Student, I should be able to choose to pay an approved extra-hours request now or add its amount to my next university installment.

> Notes: The request remains Awaiting Payment Choice until one option is confirmed.

**PASS for documented cases:** Explicit confirmation only; no default choice, duplicate or conflicting settlement.

### Req 91

Depends on:88, 89; stakeholder:Advising Student; sprint:2; marks:2.

> As Advising Student, I should be able to choose my wallet or a third-party payment gateway and pay the approved extra-hours amount now.

> Notes: Wallet payment requires a sufficient balance; split payments are not required. The gateway is a sandbox, and the platform must not store card numbers, CVVs or gateway passwords. Apply the approved hours and courses only after successful payment.

**PASS for documented cases:** Exact/sufficient/insufficient wallet balances, atomic activation in the actual draft, one debit, provider sandbox verification, forged ownership/amount/currency/session, concurrency and rollback. No card/CVV/password storage.

### Req 92

Depends on:89; stakeholder:Advising Student; sprint:2; marks:2.

> As Advising Student, I should be able to confirm that the approved extra-hours amount will be added to my next university installment.

> Notes: Confirmation creates an outstanding deferred charge linked to the next installment and immediately activates the approved hours and courses. The amount must not also be charged to the wallet or gateway.

**PASS for documented cases:** Actual next unpaid installment, Outstanding charge and bill integration, immediate draft activation; missing installment and duplicate settlement guarded; no wallet/gateway debit.

### Req 95

Depends on:82; stakeholder:Advising Student / Advisor / Coordinator; sprint:2; marks:3.

> As Advising Student / Advisor / Coordinator, I should be able to view the status and decision history of an extra-hours request.

> Notes: The history shows the Coordinator decision and whether the request is Awaiting Payment Choice, Paid, Deferred to Next Installment, Failed, Cancelled or Refunded.

**PASS for documented cases:** Owner Student, submitting Advisor and Coordinator history; decision plus all required settlement statuses, refunds and deferred cancellation retained.

### Req 96

Depends on:90; stakeholder:Advisor; sprint:2; marks:2.

> As Advisor, I should be able to withdraw an extra-hours request before Coordinator approval.

> Notes: An approved, rejected, paid or deferred request cannot be withdrawn. Approved requests use the cancellation or refund flow.

**PASS for documented cases:** Requesting Advisor only, pending/unsettled only; wrong Advisor/role and approved/rejected/paid/deferred withdrawals denied.

## New cases in this audit

- Blank, null, object-valued and over2000-character decision notes leave the request Pending and do not activate courses.
- Simultaneous Approve/Reject decisions produce one success and one conflict with exactly one decision event.
- A simulated decision-save failure rolls back both decision and history.
- Cross-student choice, wallet, checkout and gateway confirmation attempts return denial before any provider call.
- Wallet balance exactly equal to the full approved amount succeeds once and ends at zero.

## Complete fresh assertion inventory

These tables include every executed backend/frontend assertion, including unrelated regression checks. A suite passing does not mean every requirement in the whole workbook has been implemented.

### Full backend

| Suite | Executed assertion | Result |
| --- | --- | --- |
| scheduleActivity.test.js | Req 123 recording schedule processing and reopening records a processing entry with the student, schedule version and staff member | passed |
| scheduleActivity.test.js | Req 123 recording schedule processing and reopening records a reopening entry with its reason, and accepts ids instead of documents | passed |
| scheduleActivity.test.js | Req 123 recording schedule processing and reopening refuses a reopening without a reason (undefined) | passed |
| scheduleActivity.test.js | Req 123 recording schedule processing and reopening refuses a reopening without a reason ("") | passed |
| scheduleActivity.test.js | Req 123 recording schedule processing and reopening refuses a reopening without a reason (" ") | passed |
| scheduleActivity.test.js | Req 123 recording schedule processing and reopening ignores a reason given for processing | passed |
| scheduleActivity.test.js | Req 123 recording schedule processing and reopening refuses the schedule version 0 | passed |
| scheduleActivity.test.js | Req 123 recording schedule processing and reopening refuses the schedule version -1 | passed |
| scheduleActivity.test.js | Req 123 recording schedule processing and reopening refuses the schedule version 1.5 | passed |
| scheduleActivity.test.js | Req 123 recording schedule processing and reopening refuses the schedule version "2" | passed |
| scheduleActivity.test.js | Req 123 recording schedule processing and reopening refuses the schedule version undefined | passed |
| scheduleActivity.test.js | Req 123 recording schedule processing and reopening refuses an unknown action | passed |
| scheduleActivity.test.js | Req 123 recording schedule processing and reopening only records for an Advising Student | passed |
| scheduleActivity.test.js | Req 123 recording schedule processing and reopening only records an action taken by an Advisor or a Coordinator | passed |
| scheduleActivity.test.js | Req 123 recording schedule processing and reopening keeps the entry as it was recorded when the accounts change afterwards | passed |
| scheduleActivity.test.js | Req 123 recording schedule processing and reopening does not let a saved entry be changed | passed |
| scheduleActivity.test.js | Req 123 GET /api/schedule-activity (global history) shows every advising student's entries, newest first, each with all the required details | passed |
| scheduleActivity.test.js | Req 123 GET /api/schedule-activity (global history) returns an empty history when nothing has been recorded | passed |
| scheduleActivity.test.js | Req 123 GET /api/schedule-activity (global history) returns only the newest entries when there are more than the limit, with the full total | passed |
| scheduleActivity.test.js | Req 123 GET /api/schedule-activity (global history) is open to a coordinator | passed |
| scheduleActivity.test.js | Req 123 GET /api/schedule-activity (global history) is open to a administrator | passed |
| scheduleActivity.test.js | Req 123 GET /api/schedule-activity (global history) returns 403 for a advisor | passed |
| scheduleActivity.test.js | Req 123 GET /api/schedule-activity (global history) returns 403 for a advising_student | passed |
| scheduleActivity.test.js | Req 123 GET /api/schedule-activity (global history) returns 403 for a normal_student | passed |
| scheduleActivity.test.js | Req 123 GET /api/schedule-activity (global history) returns 401 without a token | passed |
| scheduleActivity.test.js | Req 123 GET /api/schedule-activity (global history) has no post route: history cannot be written or removed by a request | passed |
| scheduleActivity.test.js | Req 123 GET /api/schedule-activity (global history) has no put route: history cannot be written or removed by a request | passed |
| scheduleActivity.test.js | Req 123 GET /api/schedule-activity (global history) has no patch route: history cannot be written or removed by a request | passed |
| scheduleActivity.test.js | Req 123 GET /api/schedule-activity (global history) has no delete route: history cannot be written or removed by a request | passed |
| scheduleActivity.test.js | Req 123 GET /api/schedule-activity/students/:studentId (one student's history) shows only the selected student's entries, newest first | passed |
| scheduleActivity.test.js | Req 123 GET /api/schedule-activity/students/:studentId (one student's history) returns an empty history for an advising student with no entries | passed |
| scheduleActivity.test.js | Req 123 GET /api/schedule-activity/students/:studentId (one student's history) returns 404 for a normal student, a staff account, an unknown id and a malformed id | passed |
| scheduleActivity.test.js | Req 123 GET /api/schedule-activity/students/:studentId (one student's history) returns 403 for a advisor, even for their own id | passed |
| scheduleActivity.test.js | Req 123 GET /api/schedule-activity/students/:studentId (one student's history) returns 403 for a advising_student, even for their own id | passed |
| scheduleActivity.test.js | Req 123 GET /api/schedule-activity/students/:studentId (one student's history) returns 403 for a normal_student, even for their own id | passed |
| scheduleActivity.test.js | Req 123 GET /api/schedule-activity/students/:studentId (one student's history) returns 401 without a token | passed |
| scheduleActivity.test.js | Req 124 filter the schedule activity history by action type and date range shows only processed entries | passed |
| scheduleActivity.test.js | Req 124 filter the schedule activity history by action type and date range shows only reopened entries | passed |
| scheduleActivity.test.js | Req 124 filter the schedule activity history by action type and date range shows entries inside a date range, including both of its ends | passed |
| scheduleActivity.test.js | Req 124 filter the schedule activity history by action type and date range accepts only a start date or only an end date | passed |
| scheduleActivity.test.js | Req 124 filter the schedule activity history by action type and date range reads a plain day as the whole day: "to" includes entries made during that day | passed |
| scheduleActivity.test.js | Req 124 filter the schedule activity history by action type and date range shows a single day when both dates are that day | passed |
| scheduleActivity.test.js | Req 124 filter the schedule activity history by action type and date range combines the action type with the date range | passed |
| scheduleActivity.test.js | Req 124 filter the schedule activity history by action type and date range returns an empty list when nothing matches | passed |
| scheduleActivity.test.js | Req 124 filter the schedule activity history by action type and date range treats empty filter values as "no filter" | passed |
| scheduleActivity.test.js | Req 124 filter the schedule activity history by action type and date range filters one student's history the same way | passed |
| scheduleActivity.test.js | Req 124 filter the schedule activity history by action type and date range refuses the filter action=deleted instead of ignoring it | passed |
| scheduleActivity.test.js | Req 124 filter the schedule activity history by action type and date range refuses the filter action=processed&action=reopened instead of ignoring it | passed |
| scheduleActivity.test.js | Req 124 filter the schedule activity history by action type and date range refuses the filter from=yesterday instead of ignoring it | passed |
| scheduleActivity.test.js | Req 124 filter the schedule activity history by action type and date range refuses the filter to=2026-13-45 instead of ignoring it | passed |
| scheduleActivity.test.js | Req 124 filter the schedule activity history by action type and date range refuses the filter from=2026-11-05&to=2026-11-01 instead of ignoring it | passed |
| scheduleActivity.test.js | Req 124 filter the schedule activity history by action type and date range never reads a query value as a database operator | passed |
| scheduleActivity.test.js | Req 124 filter the schedule activity history by action type and date range still refuses roles that may not view the history, with or without filters | passed |
| scheduleActivity.test.js | Req 125 search the schedule activity history by student ID or staff member's name or GUC email finds entries by a whole student ID | passed |
| scheduleActivity.test.js | Req 125 search the schedule activity history by student ID or staff member's name or GUC email finds entries by part of a student ID | passed |
| scheduleActivity.test.js | Req 125 search the schedule activity history by student ID or staff member's name or GUC email finds entries by a staff member's full name | passed |
| scheduleActivity.test.js | Req 125 search the schedule activity history by student ID or staff member's name or GUC email finds entries by part of a staff member's name | passed |
| scheduleActivity.test.js | Req 125 search the schedule activity history by student ID or staff member's name or GUC email finds entries by a staff member's GUC email | passed |
| scheduleActivity.test.js | Req 125 search the schedule activity history by student ID or staff member's name or GUC email finds entries by part of a staff member's GUC email | passed |
| scheduleActivity.test.js | Req 125 search the schedule activity history by student ID or staff member's name or GUC email finds entries by text in a different letter case | passed |
| scheduleActivity.test.js | Req 125 search the schedule activity history by student ID or staff member's name or GUC email finds entries by text with spaces around it | passed |
| scheduleActivity.test.js | Req 125 search the schedule activity history by student ID or staff member's name or GUC email finds entries by text shared by every entry | passed |
| scheduleActivity.test.js | Req 125 search the schedule activity history by student ID or staff member's name or GUC email does not search the student's name | passed |
| scheduleActivity.test.js | Req 125 search the schedule activity history by student ID or staff member's name or GUC email does not search the reopening reason | passed |
| scheduleActivity.test.js | Req 125 search the schedule activity history by student ID or staff member's name or GUC email does not search the action | passed |
| scheduleActivity.test.js | Req 125 search the schedule activity history by student ID or staff member's name or GUC email does not search text that is nowhere | passed |
| scheduleActivity.test.js | Req 125 search the schedule activity history by student ID or staff member's name or GUC email matches the text "." as typed, never as a pattern | passed |
| scheduleActivity.test.js | Req 125 search the schedule activity history by student ID or staff member's name or GUC email matches the text ".*" as typed, never as a pattern | passed |
| scheduleActivity.test.js | Req 125 search the schedule activity history by student ID or staff member's name or GUC email matches the text "58.1001" as typed, never as a pattern | passed |
| scheduleActivity.test.js | Req 125 search the schedule activity history by student ID or staff member's name or GUC email matches the text "(" as typed, never as a pattern | passed |
| scheduleActivity.test.js | Req 125 search the schedule activity history by student ID or staff member's name or GUC email matches the text "[a-z]" as typed, never as a pattern | passed |
| scheduleActivity.test.js | Req 125 search the schedule activity history by student ID or staff member's name or GUC email matches the text "\\" as typed, never as a pattern | passed |
| scheduleActivity.test.js | Req 125 search the schedule activity history by student ID or staff member's name or GUC email matches the text "$" as typed, never as a pattern | passed |
| scheduleActivity.test.js | Req 125 search the schedule activity history by student ID or staff member's name or GUC email treats an empty or blank search as "no search" | passed |
| scheduleActivity.test.js | Req 125 search the schedule activity history by student ID or staff member's name or GUC email combines with the action type and date range filters | passed |
| scheduleActivity.test.js | Req 125 search the schedule activity history by student ID or staff member's name or GUC email searches one student's history the same way | passed |
| scheduleActivity.test.js | Req 125 search the schedule activity history by student ID or staff member's name or GUC email refuses search text that is too long or sent more than once | passed |
| scheduleActivity.test.js | Req 125 search the schedule activity history by student ID or staff member's name or GUC email still refuses roles that may not view the history | passed |
| exitExam.test.js | Req 108 who may request an exit exam requires a login | passed |
| exitExam.test.js | Req 108 who may request an exit exam refuses a coordinator | passed |
| exitExam.test.js | Req 108 who may request an exit exam refuses a admin | passed |
| exitExam.test.js | Req 108 who may request an exit exam refuses a student | passed |
| exitExam.test.js | Req 108 who may request an exit exam lets any Advisor request one, not only the assigned Advisor | passed |
| exitExam.test.js | Req 108 eligibility shows the single remaining failed course as eligible | passed |
| exitExam.test.js | Req 108 eligibility is not eligible with no remaining failed course | passed |
| exitExam.test.js | Req 108 eligibility is not eligible with two remaining failed courses | passed |
| exitExam.test.js | Req 108 eligibility is not eligible while the failed course is being taken again | passed |
| exitExam.test.js | Req 108 eligibility answers 404 for anyone who is not an advising student, and for a made-up id | passed |
| exitExam.test.js | Req 108 creating the request saves a pending request naming the course, the reason and the Advisor | passed |
| exitExam.test.js | Req 108 creating the request requires a reason | passed |
| exitExam.test.js | Req 108 creating the request refuses a reason over 1000 characters | passed |
| exitExam.test.js | Req 108 creating the request must name the remaining failed course, not another one | passed |
| exitExam.test.js | Req 108 creating the request refuses a second request while one is pending or approved | passed |
| exitExam.test.js | Req 108 creating the request allows a new request once the previous one was rejected | passed |
| exitExam.test.js | Req 108 creating the request lets the database refuse two open requests for the same course | passed |
| exitExam.test.js | getApprovedExitExam (for the graduation plan, Req 103 and 107) returns null until a request is approved, then the approved course | passed |
| exitExam.test.js | getApprovedExitExam (for the graduation plan, Req 103 and 107) returns null for an invalid id | passed |
| exitExam.test.js | Req 109 Coordinator decision refuses a advisor | passed |
| exitExam.test.js | Req 109 Coordinator decision refuses a admin | passed |
| exitExam.test.js | Req 109 Coordinator decision refuses a student | passed |
| exitExam.test.js | Req 109 Coordinator decision lists every request for the Coordinator, pending first, and filters by status | passed |
| exitExam.test.js | Req 109 Coordinator decision approves with a note, recording who decided and when | passed |
| exitExam.test.js | Req 109 Coordinator decision rejects with a note and lets the Advisor ask again | passed |
| exitExam.test.js | Req 109 Coordinator decision requires a decision and a note | passed |
| exitExam.test.js | Req 109 Coordinator decision cannot decide a request twice | passed |
| exitExam.test.js | Req 109 Coordinator decision answers 404 for an unknown request | passed |
| exitExam.test.js | Req 109 Coordinator decision refuses approval once the course is no longer the only remaining failed course, but allows rejection | passed |
| exitExam.test.js | Req 115 Advising Student views their exit-exam requests requires a login | passed |
| exitExam.test.js | Req 115 Advising Student views their exit-exam requests refuses a advisor | passed |
| exitExam.test.js | Req 115 Advising Student views their exit-exam requests refuses a coordinator | passed |
| exitExam.test.js | Req 115 Advising Student views their exit-exam requests refuses a admin | passed |
| exitExam.test.js | Req 115 Advising Student views their exit-exam requests refuses a normalStudent | passed |
| exitExam.test.js | Req 115 Advising Student views their exit-exam requests shows an empty list before any request | passed |
| exitExam.test.js | Req 115 Advising Student views their exit-exam requests shows a pending request, then the Coordinator response once decided, newest first | passed |
| exitExam.test.js | Req 115 Advising Student views their exit-exam requests never shows another student's requests | passed |
| courses.test.js | POST /api/courses creating a course creates the course, returns 201 with it, and stores it with the admin as creator | passed |
| courses.test.js | POST /api/courses creating a course returns exactly the course fields and nothing internal | passed |
| courses.test.js | POST /api/courses creating a course keeps a different recommended semester per major (DMET 502: DMET 5, CS 7) | passed |
| courses.test.js | POST /api/courses creating a course links prerequisites and returns their code and name | passed |
| courses.test.js | POST /api/courses creating a course normalizes the code "csen102" to "CSEN 102" | passed |
| courses.test.js | POST /api/courses creating a course normalizes the code " csen 102 " to "CSEN 102" | passed |
| courses.test.js | POST /api/courses creating a course normalizes the code "dmet 1001" to "DMET 1001" | passed |
| courses.test.js | POST /api/courses creating a course normalizes the code " CHEMp 102 " to "CHEMp 102" | passed |
| courses.test.js | POST /api/courses creating a course normalizes the code "PHYSt 301" to "PHYSt 301" | passed |
| courses.test.js | POST /api/courses creating a course treats a practical and a theory part as two different courses (CHEMp 102, CHEMt 102) | passed |
| courses.test.js | POST /api/courses creating a course accepts an elective and a humanities course, and a course taught in several seasons | passed |
| courses.test.js | POST /api/courses creating a course counts a season sent twice once | passed |
| courses.test.js | POST /api/courses creating a course ignores createdBy, _id, faculty and unknown fields in the body | passed |
| courses.test.js | POST /api/courses creating a course accepts a missing prerequisites list as none | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 when code is missing | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 when name is missing | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 when creditHours is missing | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 when type is missing | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 when majors is missing | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 when seasons is missing | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for the code "CSEN" | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for the code "102" | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for the code "CS-102" | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for the code "CSEN 10" | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for the code "CSEN 12345" | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for the code "C 102" | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for the code "ABCDEF 102" | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for the code 102 | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for a blank name and for a name over 100 characters | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for credit hours 0 | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for credit hours 21 | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for credit hours 2.5 | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for credit hours -4 | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for credit hours "6" | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for credit hours null | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for the type "lab" | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for the type "Core" | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for the type "humanities" | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for no majors | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for an unknown major | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for a major that is not an object | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for the same major twice | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for semester 0 | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for semester 11 | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for semester 2.5 | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for a missing semester | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for majors that are not a list | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for no seasons | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for an unknown season | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for a season in the wrong case | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for seasons that are not a list | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for prerequisites that are not a list | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for prerequisites that are a malformed id | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for prerequisites that are a course code instead of an id | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for prerequisites that are an id that is not in the catalogue | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 for prerequisites that are more than 10 | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 (not 500) for no body at all | passed |
| courses.test.js | POST /api/courses rejected courses are not stored returns 400 (not 500) for an array | passed |
| courses.test.js | POST /api/courses rejected courses are not stored who may create a course returns 403 for a coordinator | passed |
| courses.test.js | POST /api/courses rejected courses are not stored who may create a course returns 403 for a advisor | passed |
| courses.test.js | POST /api/courses rejected courses are not stored who may create a course returns 403 for a advising student | passed |
| courses.test.js | POST /api/courses rejected courses are not stored who may create a course returns 403 for a normal student | passed |
| courses.test.js | POST /api/courses rejected courses are not stored who may create a course returns 401 without a token | passed |
| courses.test.js | POST /api/courses rejected courses are not stored who may create a course returns 401 for a garbage token | passed |
| courses.test.js | POST /api/courses rejected courses are not stored who may create a course returns 401 for a valid token whose admin account has been deactivated | passed |
| courses.test.js | POST /api/courses duplicate codes returns 409 for "CSEN 102" when CSEN 102 already exists | passed |
| courses.test.js | POST /api/courses duplicate codes returns 409 for "csen 102" when CSEN 102 already exists | passed |
| courses.test.js | POST /api/courses duplicate codes returns 409 for "CSEN102" when CSEN 102 already exists | passed |
| courses.test.js | POST /api/courses duplicate codes returns 409 for " Csen 102 " when CSEN 102 already exists | passed |
| courses.test.js | POST /api/courses duplicate codes compares codes ignoring case and names the stored course (chemp 102 vs CHEMp 102) | passed |
| courses.test.js | POST /api/courses creates only one course when the same code is submitted twice at the same moment | passed |
| courses.test.js | GET /api/courses lists the catalogue by code, numbers compared as numbers, with prerequisites filled in | passed |
| courses.test.js | GET /api/courses returns an empty list when the catalogue is empty | passed |
| courses.test.js | GET /api/courses rejects catalogue browsing by a coordinator | passed |
| courses.test.js | GET /api/courses rejects catalogue browsing by a advisor | passed |
| courses.test.js | GET /api/courses rejects catalogue browsing by a advising student | passed |
| courses.test.js | GET /api/courses rejects catalogue browsing by a normal student | passed |
| courses.test.js | GET /api/courses returns 401 without a token | passed |
| courses.test.js | PATCH /api/courses/:id updating a course updates every field, returns 200 with the course, and keeps the original creator | passed |
| courses.test.js | PATCH /api/courses/:id updating a course changes only the fields that are sent and returns the same shape as create | passed |
| courses.test.js | PATCH /api/courses/:id updating a course keeps the links of courses that require it when its code changes | passed |
| courses.test.js | PATCH /api/courses/:id updating a course accepts the course's own current values (a course never conflicts with itself) | passed |
| courses.test.js | PATCH /api/courses/:id updating a course can remove every prerequisite | passed |
| courses.test.js | PATCH /api/courses/:id updating a course ignores createdBy, _id, faculty and unknown fields | passed |
| courses.test.js | PATCH /api/courses/:id rejected updates leave the course unchanged returns 400 for an invalid code | passed |
| courses.test.js | PATCH /api/courses/:id rejected updates leave the course unchanged returns 400 for a blank name | passed |
| courses.test.js | PATCH /api/courses/:id rejected updates leave the course unchanged returns 400 for credit hours of 0 | passed |
| courses.test.js | PATCH /api/courses/:id rejected updates leave the course unchanged returns 400 for an unknown type | passed |
| courses.test.js | PATCH /api/courses/:id rejected updates leave the course unchanged returns 400 for no majors | passed |
| courses.test.js | PATCH /api/courses/:id rejected updates leave the course unchanged returns 400 for a semester of 11 | passed |
| courses.test.js | PATCH /api/courses/:id rejected updates leave the course unchanged returns 400 for no seasons | passed |
| courses.test.js | PATCH /api/courses/:id rejected updates leave the course unchanged returns 400 for a cleared code | passed |
| courses.test.js | PATCH /api/courses/:id rejected updates leave the course unchanged returns 400 "Nothing to update." for no body | passed |
| courses.test.js | PATCH /api/courses/:id rejected updates leave the course unchanged returns 400 "Nothing to update." for an empty object | passed |
| courses.test.js | PATCH /api/courses/:id rejected updates leave the course unchanged returns 400 "Nothing to update." for only unknown fields | passed |
| courses.test.js | PATCH /api/courses/:id rejected updates leave the course unchanged returns 400 "Nothing to update." for an array | passed |
| courses.test.js | PATCH /api/courses/:id rejected updates leave the course unchanged returns 409 for a code another course already uses, in any case | passed |
| courses.test.js | PATCH /api/courses/:id rejected updates leave the course unchanged returns 400 when the course is listed as its own prerequisite | passed |
| courses.test.js | PATCH /api/courses/:id rejected updates leave the course unchanged returns 400 for a prerequisite that is not in the catalogue | passed |
| courses.test.js | PATCH /api/courses/:id rejected updates leave the course unchanged returns 404 for a well-formed id that does not exist | passed |
| courses.test.js | PATCH /api/courses/:id rejected updates leave the course unchanged returns 404 (not 500) for the malformed id "not-an-object-id" | passed |
| courses.test.js | PATCH /api/courses/:id rejected updates leave the course unchanged returns 404 (not 500) for the malformed id "123" | passed |
| courses.test.js | PATCH /api/courses/:id rejected updates leave the course unchanged returns 404 (not 500) for the malformed id "zzzzzzzzzzzzzzzzzzzzzzzz" | passed |
| courses.test.js | PATCH /api/courses/:id rejected updates leave the course unchanged who may update a course returns 403 for a coordinator | passed |
| courses.test.js | PATCH /api/courses/:id rejected updates leave the course unchanged who may update a course returns 403 for a advisor | passed |
| courses.test.js | PATCH /api/courses/:id rejected updates leave the course unchanged who may update a course returns 403 for a advising student | passed |
| courses.test.js | PATCH /api/courses/:id rejected updates leave the course unchanged who may update a course returns 403 for a normal student | passed |
| courses.test.js | PATCH /api/courses/:id rejected updates leave the course unchanged who may update a course returns 401 without a token | passed |
| courses.test.js | PATCH /api/courses/:id rejected updates leave the course unchanged who may update a course returns 401 for a valid token whose admin account has been deactivated | passed |
| courses.test.js | PATCH /api/courses/:id prerequisite cycles rejects a direct cycle: CSEN 102 cannot require CSEN 202, which requires CSEN 102 | passed |
| courses.test.js | PATCH /api/courses/:id prerequisite cycles rejects a cycle through a chain: CSEN 102 -> CSEN 301 -> CSEN 202 -> CSEN 102 | passed |
| courses.test.js | PATCH /api/courses/:id prerequisite cycles allows a prerequisite that shares an ancestor but forms no cycle | passed |
| courses.test.js | PATCH /api/courses/:id lets only one of two simultaneous renames claim the same code | passed |
| courses.test.js | DELETE /api/courses/:id deletes a course no other course requires and responds with what was deleted | passed |
| courses.test.js | DELETE /api/courses/:id leaves the deleted course out of the catalogue and frees its code | passed |
| courses.test.js | DELETE /api/courses/:id returns 409 naming every course that requires it, and keeps it | passed |
| courses.test.js | DELETE /api/courses/:id can delete a course once the courses that required it no longer do | passed |
| courses.test.js | DELETE /api/courses/:id can delete a course that has prerequisites itself; they stay | passed |
| courses.test.js | DELETE /api/courses/:id a course that is offered in a term returns 409 naming the term, and keeps the course and its offering | passed |
| courses.test.js | DELETE /api/courses/:id a course that is offered in a term names every term it is offered in, earliest first | passed |
| courses.test.js | DELETE /api/courses/:id a course that is offered in a term can delete the course once its offerings are deleted | passed |
| courses.test.js | DELETE /api/courses/:id a course that is offered in a term isn't blocked by other courses' offerings | passed |
| courses.test.js | DELETE /api/courses/:id returns 404 for a course that was already deleted | passed |
| courses.test.js | DELETE /api/courses/:id returns 404 for a well-formed id that does not exist | passed |
| courses.test.js | DELETE /api/courses/:id returns 404 (not 500) for the malformed id "not-an-object-id" | passed |
| courses.test.js | DELETE /api/courses/:id returns 404 (not 500) for the malformed id "123" | passed |
| courses.test.js | DELETE /api/courses/:id returns 404 (not 500) for the malformed id "zzzzzzzzzzzzzzzzzzzzzzzz" | passed |
| courses.test.js | DELETE /api/courses/:id who may delete a course returns 403 for a coordinator | passed |
| courses.test.js | DELETE /api/courses/:id who may delete a course returns 403 for a advisor | passed |
| courses.test.js | DELETE /api/courses/:id who may delete a course returns 403 for a advising student | passed |
| courses.test.js | DELETE /api/courses/:id who may delete a course returns 403 for a normal student | passed |
| courses.test.js | DELETE /api/courses/:id who may delete a course returns 401 without a token | passed |
| courses.test.js | DELETE /api/courses/:id who may delete a course returns 401 for a valid token whose admin account has been deactivated | passed |
| courses.test.js | Course model rejects a course with no majors or no seasons even when courseService is bypassed | passed |
| courses.test.js | Course model defaults the faculty to MET | passed |
| extraHours.test.js | rejects an invalid Coordinator response note without a decision or activation | passed |
| extraHours.test.js | rejects an invalid Coordinator response note without a decision or activation | passed |
| extraHours.test.js | rejects an invalid Coordinator response note without a decision or activation | passed |
| extraHours.test.js | rejects an invalid Coordinator response note without a decision or activation | passed |
| extraHours.test.js | serializes simultaneous Coordinator decisions and retains only one decision event | passed |
| extraHours.test.js | rolls back a failed approval save without partial decision or history | passed |
| extraHours.test.js | allows an exact wallet balance and refuses every cross-student payment action | passed |
| extraHours.test.js | requires authentication and rejects Administrator/Normal Student access | passed |
| extraHours.test.js | Req 84 returns the student, Advisor, itemized cost, checks and submission date | passed |
| extraHours.test.js | Req 85/86 combines student ID, Advisor, decision, option and status with AND | passed |
| extraHours.test.js | Req 86 verifies each filter separately and clear filters restores all results | passed |
| extraHours.test.js | Req 88 hides unapproved Pending pricing while Req 95 retains own history | passed |
| extraHours.test.js | Req 88 hides unapproved Rejected pricing while Req 95 retains own history | passed |
| extraHours.test.js | Req 88 hides unapproved Withdrawn pricing while Req 95 retains own history | passed |
| extraHours.test.js | Req 87 refuses extra hours for GPA-based probation even if the stored standing label is stale | passed |
| extraHours.test.js | Req 87/96 refuses a Pending record inconsistently marked Paid | passed |
| extraHours.test.js | Req 87/96 refuses a Pending record inconsistently marked Deferred to Next Installment | passed |
| extraHours.test.js | enforces every extra-hours mutation permission for advisor | passed |
| extraHours.test.js | enforces every extra-hours mutation permission for coordinator | passed |
| extraHours.test.js | enforces every extra-hours mutation permission for advising_student | passed |
| extraHours.test.js | enforces every extra-hours mutation permission for normal_student | passed |
| extraHours.test.js | enforces every extra-hours mutation permission for administrator | passed |
| extraHours.test.js | restricts student and Advisor reads to their own requests, even with forged filters | passed |
| extraHours.test.js | Req 87 requires a Coordinator note and approval alone creates neither charge nor activation | passed |
| extraHours.test.js | rejects ineligible approval: probation | passed |
| extraHours.test.js | rejects ineligible approval: over standard plus three | passed |
| extraHours.test.js | rejects ineligible approval: graduating over 34 | passed |
| extraHours.test.js | rejects ineligible approval: missing standing | passed |
| extraHours.test.js | records a provider-verified Failed outcome without charging or activating | passed |
| extraHours.test.js | records a provider-verified Cancelled outcome without charging or activating | passed |
| extraHours.test.js | allows a verified graduating student up to 34 hours and permits rejection of an ineligible request | passed |
| extraHours.test.js | rejects with a note and prevents student settlement of rejected requests | passed |
| extraHours.test.js | Req 88/90 shows approved pricing and waits for an explicit payment choice | passed |
| extraHours.test.js | Req 91 debits the wallet, records the resulting balance and activates once | passed |
| extraHours.test.js | refuses insufficient balance without a partial debit, charge or activation | passed |
| extraHours.test.js | rolls back a wallet debit if writing its activation fails | passed |
| extraHours.test.js | two concurrent payments cannot charge or activate the same request twice | passed |
| extraHours.test.js | Req 92 selects the next unpaid future installment and never debits the wallet | passed |
| extraHours.test.js | prevents separate requests from activating a duplicate course or exceeding the combined allowance | passed |
| extraHours.test.js | serializes simultaneous deferrals of different requests for the same student | passed |
| extraHours.test.js | cannot defer without an actual upcoming installment | passed |
| extraHours.test.js | Req 92 consumes outstanding deferred charges in the next installment bill | passed |
| extraHours.test.js | does not invent zero tuition when only the deferred extra-hours amount is known | passed |
| extraHours.test.js | wallet-paid charges do not also appear on the university installment | passed |
| extraHours.test.js | Req 95 displays imported Awaiting Payment Choice history without performing an external financial action | passed |
| extraHours.test.js | Req 95 displays imported Paid history without performing an external financial action | passed |
| extraHours.test.js | Req 95 displays imported Deferred to Next Installment history without performing an external financial action | passed |
| extraHours.test.js | Req 95 displays imported Failed history without performing an external financial action | passed |
| extraHours.test.js | Req 95 displays imported Cancelled history without performing an external financial action | passed |
| extraHours.test.js | Req 95 displays imported Refunded history without performing an external financial action | passed |
| extraHours.test.js | Req 95 retains ordered submission, decision, choice and settlement history for authorized roles | passed |
| extraHours.test.js | Req 96 only lets the requesting Advisor withdraw while pending | passed |
| extraHours.test.js | cannot withdraw a Approved request | passed |
| extraHours.test.js | cannot withdraw a Rejected request | passed |
| extraHours.test.js | never accepts browser card numbers or browser-asserted gateway success as payment | passed |
| extraHours.test.js | only activates a server-verified sandbox gateway payment with matching amount and ownership | passed |
| extraHours.test.js | blocks checkout before contacting the provider when eligibility has changed | passed |
| extraHours.test.js | keeps wallet locked after an ambiguous gateway response and permits a safe idempotent checkout retry | passed |
| extraHours.test.js | only prepares one checkout when two requests arrive simultaneously | passed |
| extraHours.test.js | allows wallet fallback only when the provider definitely did not create checkout | passed |
| extraHours.test.js | recovers an abandoned checkout preparation after its lease expires | passed |
| extraHours.test.js | rejects gateway verification with not paid and creates no financial effects | passed |
| extraHours.test.js | rejects gateway verification with live mode and creates no financial effects | passed |
| extraHours.test.js | rejects gateway verification with wrong currency and creates no financial effects | passed |
| extraHours.test.js | rejects gateway verification with wrong request and creates no financial effects | passed |
| extraHours.test.js | rejects gateway verification with wrong session and creates no financial effects | passed |
| auth.passwordReset.test.js | POST /api/auth/forgot-password known active account returns 200 with the generic message and emails a 6-digit code to the account | passed |
| auth.passwordReset.test.js | POST /api/auth/forgot-password known active account treats the email as case- and whitespace-insensitive | passed |
| auth.passwordReset.test.js | POST /api/auth/forgot-password known active account works for a student account (@student.guc.edu.eg) | passed |
| auth.passwordReset.test.js | POST /api/auth/forgot-password known active account stores only a bcrypt hash of the OTP, with a ~10 minute expiry and 0 attempts | passed |
| auth.passwordReset.test.js | POST /api/auth/forgot-password known active account never leaks the plaintext OTP in the API response or in the stored user document | passed |
| auth.passwordReset.test.js | POST /api/auth/forgot-password known active account never exposes the OTP fields or hashes through the login response either | passed |
| auth.passwordReset.test.js | POST /api/auth/forgot-password no account enumeration answers an unknown email with 200 and a body identical to the one for a known email, sending nothing | passed |
| auth.passwordReset.test.js | POST /api/auth/forgot-password no account enumeration answers an inactive account with 200, an identical body, no email and no stored OTP | passed |
| auth.passwordReset.test.js | POST /api/auth/forgot-password requesting a new code invalidates the previous code (old code -> 400, new code -> 200) | passed |
| auth.passwordReset.test.js | POST /api/auth/forgot-password requesting a new code resets the attempt counter, so a new code gives a fresh set of guesses | passed |
| auth.passwordReset.test.js | POST /api/auth/forgot-password email send failure still returns 200 (and the same body) when the mail service rejects, and logs the failure | passed |
| auth.passwordReset.test.js | POST /api/auth/forgot-password input validation rejects the non-GUC email someone@gmail.com with 400 and sends nothing | passed |
| auth.passwordReset.test.js | POST /api/auth/forgot-password input validation rejects the non-GUC email x@evilguc.edu.eg with 400 and sends nothing | passed |
| auth.passwordReset.test.js | POST /api/auth/forgot-password input validation rejects the non-GUC email x@guc.edu.eg.evil.com with 400 and sends nothing | passed |
| auth.passwordReset.test.js | POST /api/auth/forgot-password input validation rejects the non-GUC email not-an-email with 400 and sends nothing | passed |
| auth.passwordReset.test.js | POST /api/auth/forgot-password input validation returns 400 (not 500) for missing body | passed |
| auth.passwordReset.test.js | POST /api/auth/forgot-password input validation returns 400 (not 500) for empty object | passed |
| auth.passwordReset.test.js | POST /api/auth/forgot-password input validation returns 400 (not 500) for empty email | passed |
| auth.passwordReset.test.js | POST /api/auth/forgot-password input validation returns 400 (not 500) for whitespace-only email | passed |
| auth.passwordReset.test.js | POST /api/auth/forgot-password input validation returns 400 (not 500) for numeric email | passed |
| auth.passwordReset.test.js | POST /api/auth/forgot-password input validation returns 400 (not 500) for object email (NoSQL injection attempt) | passed |
| auth.passwordReset.test.js | POST /api/auth/forgot-password input validation returns 400 (not 500) for array email | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password successful reset resets the password: 200, new password logs in, old password is rejected, OTP is cleared | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password successful reset stores the new password hashed, not in plaintext | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password successful reset accepts the email in a different case and with surrounding whitespace | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password successful reset works for a student account | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password expired OTP rejects an expired code with the generic 400, keeps the password and clears the OTP | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password expired OTP still rejects the expired code on a second try (it was cleared, not just refused once) | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password expired OTP rejects a code that expires exactly now (boundary: expiry is not inclusive) | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password wrong OTP rejects a wrong code with the exact generic 400 and leaves the password unchanged | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password wrong OTP does not burn the code: the correct code still works after one wrong guess | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password wrong OTP uses the same generic message for expired, wrong, reused and unknown-email cases | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password wrong OTP treats a malformed code (too short, letters, padded) as simply wrong, not a different error | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password wrong OTP locks the code after 5 wrong guesses: even the correct code is then rejected | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password wrong OTP still accepts the correct code on guess number 5 (the last allowed attempt) | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password wrong OTP after a lockout, requesting a new code works again | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password reused OTP rejects the same code a second time and keeps the password from the first reset | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password reused OTP lets only one of two simultaneous requests with the same code succeed | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password unknown or ineligible account answers an unknown email with the same 400 generic message as a wrong code | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password unknown or ineligible account answers a known account that never requested a code with the same generic 400 | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password unknown or ineligible account rejects a valid code if the account was deactivated after the code was issued | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password unknown or ineligible account does not let one user's code reset another user's password | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password new password rules rejects a weak password (too short) with 400 mentioning the requirements, without consuming the OTP | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password new password rules rejects a weak password (no number) with 400 mentioning the requirements, without consuming the OTP | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password new password rules rejects a weak password (no letter) with 400 mentioning the requirements, without consuming the OTP | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password new password rules rejects a weak password (longer than 72 bytes) with 400 mentioning the requirements, without consuming the OTP | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password new password rules does not reveal whether the account exists when the password is weak (checked first for everyone) | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password new password rules allows the new password to equal the old one (no history rule specified) | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password input validation rejects the non-GUC email someone@gmail.com with 400 before any DB lookup | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password input validation rejects the non-GUC email x@evilguc.edu.eg with 400 before any DB lookup | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password input validation rejects the non-GUC email x@guc.edu.eg.evil.com with 400 before any DB lookup | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password input validation rejects the non-GUC email not-an-email with 400 before any DB lookup | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password input validation returns 400 (not 500) for missing body | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password input validation returns 400 (not 500) for empty object | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password input validation returns 400 (not 500) for missing otp | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password input validation returns 400 (not 500) for missing newPassword | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password input validation returns 400 (not 500) for missing email | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password input validation returns 400 (not 500) for numeric otp | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password input validation returns 400 (not 500) for numeric newPassword | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password input validation returns 400 (not 500) for empty email | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password input validation returns 400 (not 500) for object email (NoSQL injection attempt) | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password input validation returns 400 (not 500) for array email | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password input validation returns 400 (not 500) for object otp (NoSQL injection attempt) | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password input validation returns 400 (not 500) for array otp | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password input validation does not count malformed-type requests as guesses against the stored code | passed |
| auth.passwordReset.test.js | POST /api/auth/reset-password input validation returns 400 (not 500) for malformed JSON | passed |
| users.directory.test.js | student directory (Req 6-9) Req 6: the list shows and filters legacy normal assignments as Schedule Assigned without mixing advising Processed schedules | passed |
| users.directory.test.js | student directory (Req 6-9) Req 6: the list lists every student (never staff), by name, with the directory fields and no private data | passed |
| users.directory.test.js | student directory (Req 6-9) Req 6: the list works for administrators too | passed |
| users.directory.test.js | student directory (Req 6-9) Req 7: search matches by student ID | passed |
| users.directory.test.js | student directory (Req 6-9) Req 7: search matches by part of a name, any case | passed |
| users.directory.test.js | student directory (Req 6-9) Req 7: search matches by email | passed |
| users.directory.test.js | student directory (Req 6-9) Req 7: search treats regular-expression characters literally instead of failing with 500 | passed |
| users.directory.test.js | student directory (Req 6-9) Req 8: filters filters by student type | passed |
| users.directory.test.js | student directory (Req 6-9) Req 8: filters filters by major | passed |
| users.directory.test.js | student directory (Req 6-9) Req 8: filters filters by current semester | passed |
| users.directory.test.js | student directory (Req 6-9) Req 8: filters filters by academic standing | passed |
| users.directory.test.js | student directory (Req 6-9) Req 8: filters filters by workflow status | passed |
| users.directory.test.js | student directory (Req 6-9) Req 8: filters filters by blocking step | passed |
| users.directory.test.js | student directory (Req 6-9) Req 8: filters filters by account status | passed |
| users.directory.test.js | student directory (Req 6-9) Req 8: filters filters by advisor | passed |
| users.directory.test.js | student directory (Req 6-9) Req 8: filters combines filters and search, and ignores empty ones | passed |
| users.directory.test.js | student directory (Req 6-9) Req 8: filters answers 400 for a non-student type | passed |
| users.directory.test.js | student directory (Req 6-9) Req 8: filters answers 400 for a malformed advisor id | passed |
| users.directory.test.js | student directory (Req 6-9) Req 8: filters answers 400 for a semester out of range | passed |
| users.directory.test.js | student directory (Req 6-9) Req 8: filters answers 400 for an unknown account status | passed |
| users.directory.test.js | student directory (Req 6-9) Req 8: filters offers the filter values: student types, advisors in the system and the values in use | passed |
| users.directory.test.js | student directory (Req 6-9) Req 9: one student opens a student with every detail | passed |
| users.directory.test.js | student directory (Req 6-9) Req 9: one student answers 404 (not 500) for the id "123" | passed |
| users.directory.test.js | student directory (Req 6-9) Req 9: one student answers 404 (not 500) for the id "not-an-id" | passed |
| users.directory.test.js | student directory (Req 6-9) Req 9: one student answers 404 (not 500) for the id "6af9863970b62621c42e5b54" | passed |
| users.directory.test.js | student directory (Req 6-9) Req 9: one student answers 404 for a user who is not a student | passed |
| users.directory.test.js | student directory (Req 6-9) who may use the directory returns 403 to an advisor | passed |
| users.directory.test.js | student directory (Req 6-9) who may use the directory returns 403 to a student | passed |
| users.directory.test.js | student directory (Req 6-9) who may use the directory returns 401 without a token | passed |
| terms.test.js | POST /api/terms creating a term creates the term, returns 201 with the term, and stores it with the admin as creator | passed |
| terms.test.js | POST /api/terms creating a term returns exactly the term fields and nothing internal | passed |
| terms.test.js | POST /api/terms creating a term ignores createdBy, _id and unknown fields in the body | passed |
| terms.test.js | POST /api/terms creating a term trims the season and academic year | passed |
| terms.test.js | POST /api/terms creating a term accepts a term in the past (needed to copy offerings from previous terms, Req 24) | passed |
| terms.test.js | POST /api/terms creating a term accepts a deadline written with a +02:00 offset and stores the same moment | passed |
| terms.test.js | POST /api/terms creating a term accepts teaching dates equal to the term start and end | passed |
| terms.test.js | POST /api/terms creating a term accepts deadlines up to the very end of the last teaching day | passed |
| terms.test.js | POST /api/terms creating a term accepts the next term starting the day after the previous one ends | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 when season is missing | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 when academicYear is missing | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 when termStart is missing | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 when termEnd is missing | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 when teachingStart is missing | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 when teachingEnd is missing | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 when advisingDeadline is missing | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 when swapDeadline is missing | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 when the season is blank ("") | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 when the season is blank (" ") | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the season "Fall" | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the season "winter" | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the season "WINTER" | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the season "Autumn" | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the season 7 | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the academic year "2026" | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the academic year "2026/2028" | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the academic year "2026/2026" | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the academic year "2027/2026" | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the academic year "2026-2027" | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the academic year "26/27" | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the academic year "abcd/efgh" | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the academic year 20262027 | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the term start "2026-02-30" | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the term start "2026-13-01" | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the term start "20-09-2026" | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the term start "2026/09/20" | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the term start "2026-09-20T00:00:00.000Z" | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the term start "soon" | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the term start 20260920 | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the advising deadline "2026-09-25" | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the advising deadline "2026-09-25T21:59" | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the advising deadline "2026-02-30T10:00:00.000Z" | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the advising deadline "2026-09-25 21:59:00Z" | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the advising deadline "tomorrow" | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 for the advising deadline 1790000000000 | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 (not 500) when there is no body at all | passed |
| terms.test.js | POST /api/terms missing or malformed values returns 400 (not 500) when the body is an array | passed |
| terms.test.js | POST /api/terms dates that do not fit together returns 400 for term end before term start and stores nothing | passed |
| terms.test.js | POST /api/terms dates that do not fit together returns 400 for term end equal to term start and stores nothing | passed |
| terms.test.js | POST /api/terms dates that do not fit together returns 400 for teaching starting before the term and stores nothing | passed |
| terms.test.js | POST /api/terms dates that do not fit together returns 400 for teaching ending after the term and stores nothing | passed |
| terms.test.js | POST /api/terms dates that do not fit together returns 400 for teaching end before teaching start and stores nothing | passed |
| terms.test.js | POST /api/terms dates that do not fit together returns 400 for an advising deadline after the last teaching day and stores nothing | passed |
| terms.test.js | POST /api/terms dates that do not fit together returns 400 for a swap deadline after the last teaching day and stores nothing | passed |
| terms.test.js | POST /api/terms conflicts with existing terms returns 409 for a second term with the same season and academic year | passed |
| terms.test.js | POST /api/terms conflicts with existing terms returns 409 naming the other term when the dates overlap it | passed |
| terms.test.js | POST /api/terms conflicts with existing terms returns 409 for a term entirely inside another one | passed |
| terms.test.js | POST /api/terms conflicts with existing terms allows the same season in a different academic year | passed |
| terms.test.js | POST /api/terms creates only one term when the same term is submitted twice at the same moment | passed |
| terms.test.js | POST /api/terms who may create a term returns 403 for a coordinator and stores nothing | passed |
| terms.test.js | POST /api/terms who may create a term returns 403 for a advisor and stores nothing | passed |
| terms.test.js | POST /api/terms who may create a term returns 403 for a advising student and stores nothing | passed |
| terms.test.js | POST /api/terms who may create a term returns 403 for a normal student and stores nothing | passed |
| terms.test.js | POST /api/terms who may create a term returns 401 without a token | passed |
| terms.test.js | POST /api/terms who may create a term returns 401 for a garbage token | passed |
| terms.test.js | POST /api/terms who may create a term returns 401 for a valid token whose admin account has been deactivated | passed |
| terms.test.js | GET /api/terms lists terms newest first in the same shape as create returns | passed |
| terms.test.js | GET /api/terms returns an empty list when there are no terms | passed |
| terms.test.js | GET /api/terms is readable by a coordinator too | passed |
| terms.test.js | GET /api/terms is readable by a advisor too | passed |
| terms.test.js | GET /api/terms is readable by a advising student too | passed |
| terms.test.js | GET /api/terms is readable by a normal student too | passed |
| terms.test.js | GET /api/terms returns 401 without a token | passed |
| terms.test.js | PATCH /api/terms/:id updating a term updates every field, returns 200 with the term, and keeps the original creator | passed |
| terms.test.js | PATCH /api/terms/:id updating a term changes only the fields that are sent and returns the same shape as create | passed |
| terms.test.js | PATCH /api/terms/:id updating a term accepts the term's own current values (a term never conflicts with itself) | passed |
| terms.test.js | PATCH /api/terms/:id updating a term lets a term move to dates that overlap only its own old dates | passed |
| terms.test.js | PATCH /api/terms/:id updating a term extends a deadline that has already passed, so the action is open again | passed |
| terms.test.js | PATCH /api/terms/:id updating a term trims the academic year and ignores createdBy, _id and unknown fields | passed |
| terms.test.js | PATCH /api/terms/:id rejected updates leave the term unchanged returns 400 for a term end before the term start | passed |
| terms.test.js | PATCH /api/terms/:id rejected updates leave the term unchanged returns 400 for a term end that cuts off teaching | passed |
| terms.test.js | PATCH /api/terms/:id rejected updates leave the term unchanged returns 400 for a teaching end before the stored swap deadline | passed |
| terms.test.js | PATCH /api/terms/:id rejected updates leave the term unchanged returns 400 for an unknown season | passed |
| terms.test.js | PATCH /api/terms/:id rejected updates leave the term unchanged returns 400 for a blank season | passed |
| terms.test.js | PATCH /api/terms/:id rejected updates leave the term unchanged returns 400 for a cleared deadline | passed |
| terms.test.js | PATCH /api/terms/:id rejected updates leave the term unchanged returns 400 for an academic year that is not two consecutive years | passed |
| terms.test.js | PATCH /api/terms/:id rejected updates leave the term unchanged returns 400 for a day that does not exist | passed |
| terms.test.js | PATCH /api/terms/:id rejected updates leave the term unchanged returns 400 for a deadline without a time zone | passed |
| terms.test.js | PATCH /api/terms/:id rejected updates leave the term unchanged returns 400 "Nothing to update." for no body | passed |
| terms.test.js | PATCH /api/terms/:id rejected updates leave the term unchanged returns 400 "Nothing to update." for an empty object | passed |
| terms.test.js | PATCH /api/terms/:id rejected updates leave the term unchanged returns 400 "Nothing to update." for only unknown fields | passed |
| terms.test.js | PATCH /api/terms/:id rejected updates leave the term unchanged returns 400 "Nothing to update." for an array | passed |
| terms.test.js | PATCH /api/terms/:id rejected updates leave the term unchanged conflicts with another term returns 409 when taking the other term's season and academic year | passed |
| terms.test.js | PATCH /api/terms/:id rejected updates leave the term unchanged conflicts with another term returns 409 naming the other term when the new dates overlap it | passed |
| terms.test.js | PATCH /api/terms/:id rejected updates leave the term unchanged returns 404 for a well-formed id that does not exist | passed |
| terms.test.js | PATCH /api/terms/:id rejected updates leave the term unchanged returns 404 (not 500) for the malformed id "not-an-object-id" | passed |
| terms.test.js | PATCH /api/terms/:id rejected updates leave the term unchanged returns 404 (not 500) for the malformed id "123" | passed |
| terms.test.js | PATCH /api/terms/:id rejected updates leave the term unchanged returns 404 (not 500) for the malformed id "zzzzzzzzzzzzzzzzzzzzzzzz" | passed |
| terms.test.js | PATCH /api/terms/:id rejected updates leave the term unchanged who may update a term returns 403 for a coordinator | passed |
| terms.test.js | PATCH /api/terms/:id rejected updates leave the term unchanged who may update a term returns 403 for a advisor | passed |
| terms.test.js | PATCH /api/terms/:id rejected updates leave the term unchanged who may update a term returns 403 for a advising student | passed |
| terms.test.js | PATCH /api/terms/:id rejected updates leave the term unchanged who may update a term returns 403 for a normal student | passed |
| terms.test.js | PATCH /api/terms/:id rejected updates leave the term unchanged who may update a term returns 401 without a token | passed |
| terms.test.js | PATCH /api/terms/:id rejected updates leave the term unchanged who may update a term returns 401 for a valid token whose admin account has been deactivated | passed |
| terms.test.js | PATCH /api/terms/:id lets only one of two simultaneous updates claim the same season and academic year | passed |
| terms.test.js | AcademicTerm model rejects dates that do not fit together even when termService is bypassed | passed |
| terms.test.js | termService deadlines is open before the deadline and at the exact deadline, and passed one millisecond after | passed |
| terms.test.js | termService deadlines checks the swap deadline separately from the advising deadline | passed |
| terms.test.js | termService deadlines works with a stored AcademicTerm document as well as a DTO | passed |
| terms.test.js | termService deadlines assertBeforeDeadline does nothing while open and throws a 403 naming the term once passed | passed |
| terms.test.js | termService deadlines throws for an unknown deadline kind instead of silently allowing the action | passed |
| advisingDraft.integration.test.js | Req59 calculates semester and probation allowances without accepting browser limits | passed |
| advisingDraft.integration.test.js | Req62/74 creates and reloads an incomplete draft without preferences; no student/admin edit access | passed |
| advisingDraft.integration.test.js | Req83 accepts only Advisor server-verified courses/hours, rejects forged hours and probation | passed |
| advisingDraft.integration.test.js | Req87/91 wallet settlement adds courses atomically, then slots, review, processing and reopening use the actual schedule | passed |
| advisingDraft.integration.test.js | Req92 deferral activates actual draft courses immediately with one outstanding bill charge and no wallet debit | passed |
| advisingDraft.integration.test.js | Req91 rolls back wallet and entitlement when an offering becomes unpublished before settlement | passed |
| advisingDraft.integration.test.js | Req76 rejects timetable overlap and reserves the last seat once across two concurrent students | passed |
| advisingDraft.integration.test.js | Req95/102 retains a real refund history, restores wallet once and revokes the schedule addition | passed |
| advisingDraft.integration.test.js | Req95/102 cancels a deferred charge without wallet credit and removes it from the next bill | passed |
| advisingDraft.integration.test.js | Req87 rechecks the current draft instead of approving a stale request snapshot | passed |
| advisingDraft.integration.test.js | Req70/71 excludes completed, unmet-prerequisite, future-semester and unpublished courses | passed |
| advisingDraft.integration.test.js | Req63 requires mandatory courses first and Req79 reports missing mandatory courses | passed |
| advisingDraft.integration.test.js | Req91 verified gateway payment activates the real draft exactly once without wallet movement | passed |
| advisingDraft.integration.test.js | Req76/78 rejects overlap in different rooms and releases a reserved seat when the slot is removed | passed |
| advisingDraft.integration.test.js | Req83 grants more than three extra hours only with a verified accepted graduation plan, never above 34 | passed |
| advisingDraft.integration.test.js | main course-draft API and extra-hours settlement share one schedule and cannot remove a paid addition | passed |
| advisingDraft.integration.test.js | imports an existing main draft once while retaining its original record and prevents a second independent draft | passed |
| advisingDraft.integration.test.js | does not silently overwrite two pre-existing draft versions with different selections | passed |
| scheduleTemplates.test.js | access is for Coordinators only | passed |
| scheduleTemplates.test.js | access gives Coordinators published scheduling inputs without granting Administrator access | passed |
| scheduleTemplates.test.js | Req 28 create a standard schedule template creates a draft with the chosen slots and total credit hours | passed |
| scheduleTemplates.test.js | Req 28 create a standard schedule template creates an empty draft and tidies the study group name | passed |
| scheduleTemplates.test.js | Req 28 create a standard schedule template allows one template per study group per term | passed |
| scheduleTemplates.test.js | Req 28 create a standard schedule template rejects bad input { academicTerm: undefined } | passed |
| scheduleTemplates.test.js | Req 28 create a standard schedule template rejects bad input { academicTerm: '6af98658e9cc6f4759b8cec6' } | passed |
| scheduleTemplates.test.js | Req 28 create a standard schedule template rejects bad input { major: 'EE' } | passed |
| scheduleTemplates.test.js | Req 28 create a standard schedule template rejects bad input { semester: 0 } | passed |
| scheduleTemplates.test.js | Req 28 create a standard schedule template rejects bad input { semester: '4' } | passed |
| scheduleTemplates.test.js | Req 28 create a standard schedule template rejects bad input { studyGroup: '' } | passed |
| scheduleTemplates.test.js | Req 28 create a standard schedule template rejects bad input { studyGroup: 'G1; drop' } | passed |
| scheduleTemplates.test.js | Req 28 create a standard schedule template rejects bad input { entries: 'CSEN 401' } | passed |
| scheduleTemplates.test.js | Req 28 create a standard schedule template rejects bad input { entries: [ { offering: 'nope' }, [length]: 1 ] } | passed |
| scheduleTemplates.test.js | Req 28 create a standard schedule template only uses published offerings of the same term that are open to the group | passed |
| scheduleTemplates.test.js | Req 28 create a standard schedule template needs exactly one group of every slot type the offering has | passed |
| scheduleTemplates.test.js | Req 28 create a standard schedule template refuses slots that overlap in time | passed |
| scheduleTemplates.test.js | Req 29 update a standard schedule template changes a draft's group and slots | passed |
| scheduleTemplates.test.js | Req 29 update a standard schedule template applies the same rules as creating | passed |
| scheduleTemplates.test.js | Req 29 update a standard schedule template cannot empty a published template | passed |
| scheduleTemplates.test.js | Req 29 update a standard schedule template moves assigned students' seats to the new slots and notifies them | passed |
| scheduleTemplates.test.js | Req 29 update a standard schedule template refuses to change the group while students follow it | passed |
| scheduleTemplates.test.js | Req 29 update a standard schedule template keeps every seat count unchanged when a new slot is full | passed |
| scheduleTemplates.test.js | publishing a template publishes and unpublishes | passed |
| scheduleTemplates.test.js | publishing a template needs at least one course and a boolean | passed |
| scheduleTemplates.test.js | publishing a template re-checks the courses, which may have changed since they were saved | passed |
| scheduleTemplates.test.js | publishing a template cannot unpublish while students follow the template | passed |
| scheduleTemplates.test.js | Req 30 assign or reassign normal students to a standard schedule group accepts a full batch of 500 IDs for validation instead of failing at the JSON size limit | passed |
| scheduleTemplates.test.js | Req 30 assign or reassign normal students to a standard schedule group only assigns to a published template | passed |
| scheduleTemplates.test.js | Req 30 assign or reassign normal students to a standard schedule group assigns students, taking a seat in each of the group's slots | passed |
| scheduleTemplates.test.js | Req 30 assign or reassign normal students to a standard schedule group reassigns a student to another group, releasing their old seats | passed |
| scheduleTemplates.test.js | Req 30 assign or reassign normal students to a standard schedule group leaves students who are already in the group as they are | passed |
| scheduleTemplates.test.js | Req 30 assign or reassign normal students to a standard schedule group assigns nobody when a slot does not have enough seats | passed |
| scheduleTemplates.test.js | Req 30 assign or reassign normal students to a standard schedule group rolls back seats and assignments if updating the student profile fails | passed |
| scheduleTemplates.test.js | Req 30 assign or reassign normal students to a standard schedule group does not double-count seats when the same student is assigned concurrently | passed |
| scheduleTemplates.test.js | Req 30 assign or reassign normal students to a standard schedule group only takes active normal students of the same major and semester | passed |
| scheduleTemplates.test.js | Req 30 assign or reassign normal students to a standard schedule group lists the group's eligible students with the group each follows | passed |
| scheduleTemplates.test.js | listing templates filters by term, major and semester and sorts by group | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 22: creating an offering rejects a client-supplied assignedStudentCount | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 22: creating an offering rejects a client-supplied remainingCapacity | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 22: creating an offering accepts several eligible semesters of the same major | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 22: creating an offering creates an unpublished offering with its slots and no assigned students | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 22: creating an offering answers 400 (not 500) for no course, and creates nothing | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 22: creating an offering answers 400 (not 500) for no term, and creates nothing | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 22: creating an offering answers 400 (not 500) for no eligible groups, and creates nothing | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 22: creating an offering answers 400 (not 500) for an unknown course, and creates nothing | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 22: creating an offering answers 400 (not 500) for a malformed term id, and creates nothing | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 22: creating an offering answers 400 (not 500) for an invalid major, and creates nothing | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 22: creating an offering answers 400 (not 500) for an invalid slot time, and creates nothing | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 22: creating an offering answers 400 (not 500) for a slot without a room, and creates nothing | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 22: creating an offering answers 400 (not 500) for malformed instructor ids, and creates nothing | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 22: creating an offering refuses a term whose season isn't one of the course's offering seasons | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 22: creating an offering answers 409 for a second offering of the same course in the same term | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 22: creating an offering answers 409 when two of its own slots clash | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 22: creating an offering answers 409 when a room is already taken by another offering of the same term at that time | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 22: creating an offering allows the same room at the same time in a different term | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 23: listing and viewing offerings shows administrators every offering of the term, with course and term details | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 23: listing and viewing offerings blocks a coordinator from the Administrator offering browser | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 23: listing and viewing offerings blocks a advisor from the Administrator offering browser | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 23: listing and viewing offerings blocks a normal student from the Administrator offering browser | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 23: listing and viewing offerings opens one offering with all its slots | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 23: listing and viewing offerings answers 404 (not 500) for the offering id "not-an-id" | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 23: listing and viewing offerings answers 404 (not 500) for the offering id "123" | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 23: listing and viewing offerings answers 404 (not 500) for the offering id "6af9865e9fd6f0cebcc5fa0c" | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 23: listing and viewing offerings answers 400 (not 500) for a malformed term filter | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 25: updating an offering or a slot rejects changing the type of a group referenced by a template | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 25: updating an offering or a slot rejects excluding the major/semester of a template that uses the offering | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 25: updating an offering or a slot rejects a slot change that clashes with a different course in an existing template | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 25: updating an offering or a slot updates instructors and eligible groups | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 25: updating an offering or a slot updates a slot | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 25: updating an offering or a slot refuses to lower a slot's capacity below its assigned students | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 25: updating an offering or a slot refuses to change the assigned-student count directly | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 25: updating an offering or a slot adds a slot, and refuses one whose room is taken by another offering at that time | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 25: updating an offering or a slot answers 404 for the slot id "not-an-id" | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 25: updating an offering or a slot answers 404 for the slot id "6af9865e9fd6f0cebcc5fa0d" | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 25: updating an offering or a slot refuses to change the course or term while a schedule template uses the offering | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 26: deleting an offering or a slot deletes an offering with no assigned students and no template | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 26: deleting an offering or a slot refuses while students are assigned to its slots | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 26: deleting an offering or a slot refuses while a schedule template uses it, naming the template | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 26: deleting an offering or a slot deletes a free slot, but not one with students or one a template uses | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 26: deleting an offering or a slot answers 404 (not 500) for a malformed offering id | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 27: publishing and unpublishing blocks an entire term when any offering has assigned seats, even without a template | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 27: publishing and unpublishing blocks unpublishing a draft template with an existing processed assignment | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 27: publishing and unpublishing publishes and unpublishes one offering | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 27: publishing and unpublishing publishes every offering of a term | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 27: publishing and unpublishing refuses to unpublish an offering a published template uses, and changes nothing | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 27: publishing and unpublishing allows unpublishing when only an unpublished template uses it | passed |
| courseOfferings.test.js | course offerings (Req 22-27) Req 27: publishing and unpublishing answers 400 for a missing term or a non-boolean value, and 404 for a term with no offerings | passed |
| courseOfferings.test.js | course offerings (Req 22-27) who may manage offerings returns 403 to a coordinator for every change | passed |
| courseOfferings.test.js | course offerings (Req 22-27) who may manage offerings returns 403 to a advisor for every change | passed |
| courseOfferings.test.js | course offerings (Req 22-27) who may manage offerings returns 403 to a normal student for every change | passed |
| courseOfferings.test.js | course offerings (Req 22-27) who may manage offerings returns 401 without a token | passed |
| studentSchedule.test.js | what students see of their standard schedule (Req 31-34, 49) Req 31 & 49: the weekly schedule gives a student their own week from /weekly, every slot with course, time and room, by day and time | passed |
| studentSchedule.test.js | what students see of their standard schedule (Req 31-34, 49) Req 31 & 49: the weekly schedule gives the same week for their own id | passed |
| studentSchedule.test.js | what students see of their standard schedule (Req 31-34, 49) Req 31 & 49: the weekly schedule refuses another student's schedule with 403 | passed |
| studentSchedule.test.js | what students see of their standard schedule (Req 31-34, 49) Req 31 & 49: the weekly schedule lets an advisor open a student's schedule by id | passed |
| studentSchedule.test.js | what students see of their standard schedule (Req 31-34, 49) Req 31 & 49: the weekly schedule lets a coordinator open a student's schedule by id | passed |
| studentSchedule.test.js | what students see of their standard schedule (Req 31-34, 49) Req 31 & 49: the weekly schedule lets an administrator open a student's schedule by id | passed |
| studentSchedule.test.js | what students see of their standard schedule (Req 31-34, 49) Req 31 & 49: the weekly schedule answers 404 for an id that is not a student | passed |
| studentSchedule.test.js | what students see of their standard schedule (Req 31-34, 49) Req 31 & 49: the weekly schedule gives a student without a group an empty schedule they cannot print | passed |
| studentSchedule.test.js | what students see of their standard schedule (Req 31-34, 49) Req 31 & 49: the weekly schedule shows the group of the latest term the student is assigned in | passed |
| studentSchedule.test.js | what students see of their standard schedule (Req 31-34, 49) Req 32 & 33: registered courses lists each course with its credit hours and assigned lecture and tutorial, and the total | passed |
| studentSchedule.test.js | what students see of their standard schedule (Req 31-34, 49) Req 32 & 33: registered courses is empty for a student without a group | passed |
| studentSchedule.test.js | what students see of their standard schedule (Req 31-34, 49) Req 34: eligible groups for a whole-schedule swap lists only published groups of the same term with exactly the same courses, other than their own | passed |
| studentSchedule.test.js | what students see of their standard schedule (Req 31-34, 49) Req 34: eligible groups for a whole-schedule swap is empty for a student without a group | passed |
| studentSchedule.test.js | what students see of their standard schedule (Req 31-34, 49) who may use these views keeps registered courses and swap groups for students, and swaps for normal students only | passed |
| studentSchedule.test.js | what students see of their standard schedule (Req 31-34, 49) who may use these views returns 401 without a token | passed |
| transcript.test.js | Req 55 transcript academic years lists the years the student attended, newest first | passed |
| transcript.test.js | Req 55 transcript academic years returns no years for a student without records | passed |
| transcript.test.js | Req 55 view transcript for a selected year groups results by season with regular, first-makeup and second-makeup columns | passed |
| transcript.test.js | Req 55 view transcript for a selected year does not include courses from other academic years | passed |
| transcript.test.js | Req 55 view transcript for a selected year rejects a missing or malformed academic year | passed |
| transcript.test.js | Req 55 view transcript for a selected year returns 400 for an invalid id and 404 for a non-advising student | passed |
| transcript.test.js | Req 55 transcript access rules lets an advising student view only their own transcript | passed |
| transcript.test.js | Req 55 transcript access rules is closed to administrators, normal students and anonymous users | passed |
| transcript.test.js | Req 55 transcript access rules lets Advisors and Coordinators, but not students, pick a student to view | passed |
| transcript.test.js | Req 56 download the transcript as a PDF returns a PDF attachment of the selected year | passed |
| transcript.test.js | Req 56 download the transcript as a PDF lets an advising student download only their own transcript | passed |
| transcript.test.js | Req 56 download the transcript as a PDF is closed to administrators and anonymous users | passed |
| transcript.test.js | Req 56 download the transcript as a PDF rejects a malformed academic year with a JSON error | passed |
| notifications.test.js | GET /api/notifications returns only the caller's own notifications lists the caller's notifications newest first with a correct unreadCount | passed |
| notifications.test.js | GET /api/notifications returns only the caller's own notifications lists only the other user's notifications for the other user (no cross-over) | passed |
| notifications.test.js | GET /api/notifications returns only the caller's own notifications returns exactly id, type, message, read, createdAt per item and no recipient | passed |
| notifications.test.js | GET /api/notifications returns only the caller's own notifications ignores ?userId=<other user id> | passed |
| notifications.test.js | GET /api/notifications returns only the caller's own notifications ignores ?recipient=<other user id> | passed |
| notifications.test.js | GET /api/notifications returns only the caller's own notifications ignores an id supplied in a request body | passed |
| notifications.test.js | GET /api/notifications returns only the caller's own notifications ignores an id supplied in custom headers | passed |
| notifications.test.js | GET /api/notifications returns an empty list and unreadCount 0 for a user with no notifications | passed |
| notifications.test.js | GET /api/notifications works for non-student roles too | passed |
| notifications.test.js | PATCH /api/notifications/:id/read marks the caller's notification as read and the change persists in the DB | passed |
| notifications.test.js | PATCH /api/notifications/:id/read only touches the targeted notification, not the caller's others | passed |
| notifications.test.js | PATCH /api/notifications/:id/read returns 404 when another user tries to mark it, and the doc stays unread in the DB | passed |
| notifications.test.js | PATCH /api/notifications/:id/read gives the same 404 for another user's notification as for a nonexistent one | passed |
| notifications.test.js | PATCH /api/notifications/:id/read returns 404 for a well-formed id that does not exist | passed |
| notifications.test.js | PATCH /api/notifications/:id/read returns 404 (not 500) for the malformed id "not-an-object-id" | passed |
| notifications.test.js | PATCH /api/notifications/:id/read returns 404 (not 500) for the malformed id "123" | passed |
| notifications.test.js | PATCH /api/notifications/:id/read returns 404 (not 500) for the malformed id "zzzzzzzzzzzzzzzzzzzzzzzz" | passed |
| notifications.test.js | PATCH /api/notifications/:id/read is idempotent: marking an already-read notification returns 200 and stays read | passed |
| notifications.test.js | PATCH /api/notifications/:id/read ignores a recipient/userId supplied in the body or query (cannot act as another user) | passed |
| notifications.test.js | PATCH /api/notifications/:id/read does not allow changing other fields through the body | passed |
| notifications.test.js | PATCH /api/notifications/read-all marks all of the caller's unread notifications as read and returns the updated count | passed |
| notifications.test.js | PATCH /api/notifications/read-all leaves another user's notifications untouched in the DB | passed |
| notifications.test.js | PATCH /api/notifications/read-all returns updated: 0 on a second call | passed |
| notifications.test.js | PATCH /api/notifications/read-all returns updated: 0 for a user with no notifications | passed |
| notifications.test.js | PATCH /api/notifications/read-all is not shadowed by the /:id/read route (read-all is not treated as an id) | passed |
| notifications.test.js | PATCH /api/notifications/read-all ignores a user id supplied in the query, body or headers | passed |
| notifications.test.js | authentication GET /api/notifications returns 401 with no Authorization header and no data | passed |
| notifications.test.js | authentication GET /api/notifications returns 401 for a garbage token and no data | passed |
| notifications.test.js | authentication PATCH /api/notifications/:id/read returns 401 with no Authorization header and no data | passed |
| notifications.test.js | authentication PATCH /api/notifications/:id/read returns 401 for a garbage token and no data | passed |
| notifications.test.js | authentication PATCH /api/notifications/read-all returns 401 with no Authorization header and no data | passed |
| notifications.test.js | authentication PATCH /api/notifications/read-all returns 401 for a garbage token and no data | passed |
| notifications.test.js | authentication does not modify anything when an unauthenticated request tries to mark read / read-all | passed |
| notifications.test.js | authentication returns 401 on all three routes for a valid token whose account has been deactivated | passed |
| notifications.test.js | notificationService.createNotification defaults the type to "general" when none is given | passed |
| notifications.test.js | notificationService.createNotification accepts an arbitrary type string (not an enum) and shows up in the recipient's list | passed |
| notifications.test.js | notificationService.createNotification rejects a notification without a message | passed |
| graduationPlans.filter.test.js | Req 111 filter submitted graduation plans filters by status | passed |
| graduationPlans.filter.test.js | Req 111 filter submitted graduation plans filters by Advisor | passed |
| graduationPlans.filter.test.js | Req 111 filter submitted graduation plans filters by submission date, including both ends | passed |
| graduationPlans.filter.test.js | Req 111 filter submitted graduation plans combines filters | passed |
| graduationPlans.filter.test.js | Req 111 filter submitted graduation plans never returns drafts, even when asked for | passed |
| graduationPlans.filter.test.js | Req 111 filter submitted graduation plans offers the statuses and the Advisors who submitted plans | passed |
| graduationPlans.filter.test.js | Req 111 filter submitted graduation plans rejects invalid filter values | passed |
| graduationPlans.filter.test.js | Req 111 filter submitted graduation plans keeps an Advisor's list to their own plans whatever the filter | passed |
| courseImport.test.js | POST /api/courses/import importing creates the courses in the file and reports them | passed |
| courseImport.test.js | POST /api/courses/import importing updates a course whose code is already in the catalogue, keeping its stored spelling and creator | passed |
| courseImport.test.js | POST /api/courses/import importing resolves prerequisites that point to rows further down the file | passed |
| courseImport.test.js | POST /api/courses/import importing links prerequisites to courses already in the catalogue | passed |
| courseImport.test.js | POST /api/courses/import importing reads a semester per major, loose spellings, a quoted name and lists in any case | passed |
| courseImport.test.js | POST /api/courses/import importing accepts header spellings in any case, an optional MET faculty column, and ignores unknown columns | passed |
| courseImport.test.js | POST /api/courses/import importing leaves courses that are not in the file untouched | passed |
| courseImport.test.js | POST /api/courses/import importing updates instead of duplicating when the same file is imported twice | passed |
| courseImport.test.js | POST /api/courses/import importing accepts a file larger than the 10 KB limit of the other routes | passed |
| courseImport.test.js | POST /api/courses/import when the catalogue changes while the courses are being written answers 409, not 500, when a course in the file was deleted meanwhile | passed |
| courseImport.test.js | POST /api/courses/import when the catalogue changes while the courses are being written answers 409 when another admin added one of the new codes meanwhile | passed |
| courseImport.test.js | POST /api/courses/import dry run (check only) reports what would be created and updated, and writes nothing | passed |
| courseImport.test.js | POST /api/courses/import the MET curriculum file imports cleanly into an empty catalogue, then updates every course on a second import | passed |
| courseImport.test.js | POST /api/courses/import the MET curriculum file then takes the 10 electives, whose prerequisites are all curriculum courses | passed |
| courseImport.test.js | POST /api/courses/import problems: reported by row, and nothing is imported reports a missing "code" column on row 1 | passed |
| courseImport.test.js | POST /api/courses/import problems: reported by row, and nothing is imported reports a missing "offering season" column on row 1 | passed |
| courseImport.test.js | POST /api/courses/import problems: reported by row, and nothing is imported reports a missing "prerequisites" column on row 1 | passed |
| courseImport.test.js | POST /api/courses/import problems: reported by row, and nothing is imported reports two columns for the same field | passed |
| courseImport.test.js | POST /api/courses/import problems: reported by row, and nothing is imported reports an empty file | passed |
| courseImport.test.js | POST /api/courses/import problems: reported by row, and nothing is imported reports a header with no courses | passed |
| courseImport.test.js | POST /api/courses/import problems: reported by row, and nothing is imported reports a quote that is never closed | passed |
| courseImport.test.js | POST /api/courses/import problems: reported by row, and nothing is imported refuses more than 500 courses | passed |
| courseImport.test.js | POST /api/courses/import problems: reported by row, and nothing is imported reports every problem in a row, each with its row number | passed |
| courseImport.test.js | POST /api/courses/import problems: reported by row, and nothing is imported reports missing credit hours | passed |
| courseImport.test.js | POST /api/courses/import problems: reported by row, and nothing is imported reports credit hours that are not a whole number | passed |
| courseImport.test.js | POST /api/courses/import problems: reported by row, and nothing is imported reports a missing major | passed |
| courseImport.test.js | POST /api/courses/import problems: reported by row, and nothing is imported reports a major listed twice | passed |
| courseImport.test.js | POST /api/courses/import problems: reported by row, and nothing is imported reports a semester above 10 | passed |
| courseImport.test.js | POST /api/courses/import problems: reported by row, and nothing is imported reports a semester for a major not in the major column | passed |
| courseImport.test.js | POST /api/courses/import problems: reported by row, and nothing is imported reports a missing semester for one major | passed |
| courseImport.test.js | POST /api/courses/import problems: reported by row, and nothing is imported reports a semester cell that makes no sense | passed |
| courseImport.test.js | POST /api/courses/import problems: reported by row, and nothing is imported reports a missing season | passed |
| courseImport.test.js | POST /api/courses/import problems: reported by row, and nothing is imported reports a faculty other than MET | passed |
| courseImport.test.js | POST /api/courses/import problems: reported by row, and nothing is imported reports a code that appears twice in the file, in any spelling | passed |
| courseImport.test.js | POST /api/courses/import problems: reported by row, and nothing is imported reports a prerequisite that is in neither the catalogue nor the file, and a course as its own prerequisite | passed |
| courseImport.test.js | POST /api/courses/import problems: reported by row, and nothing is imported reports a loop between rows of the file | passed |
| courseImport.test.js | POST /api/courses/import problems: reported by row, and nothing is imported reports a loop through a course already in the catalogue | passed |
| courseImport.test.js | POST /api/courses/import problems: reported by row, and nothing is imported imports nothing when only one row of many is invalid | passed |
| courseImport.test.js | POST /api/courses/import requests that are not a CSV file returns 400 for no body | passed |
| courseImport.test.js | POST /api/courses/import requests that are not a CSV file returns 400 for no csv | passed |
| courseImport.test.js | POST /api/courses/import requests that are not a CSV file returns 400 for csv that is not text | passed |
| courseImport.test.js | POST /api/courses/import requests that are not a CSV file returns 400 for an array | passed |
| courseImport.test.js | POST /api/courses/import who may import returns 403 for a coordinator | passed |
| courseImport.test.js | POST /api/courses/import who may import returns 403 for a advisor | passed |
| courseImport.test.js | POST /api/courses/import who may import returns 403 for a advising student | passed |
| courseImport.test.js | POST /api/courses/import who may import returns 401 without a token | passed |
| advisingStudents.test.js | Req 50 list advising students shows every advising student, including those of other advisors, but no normal students | passed |
| advisingStudents.test.js | Req 50 list advising students is limited to advisors | passed |
| advisingStudents.test.js | Req 51 search finds a student by 64-54 | passed |
| advisingStudents.test.js | Req 51 search finds a student by omar theirs | passed |
| advisingStudents.test.js | Req 51 search finds a student by OMAR@student | passed |
| advisingStudents.test.js | Req 51 search treats the search as plain text, not a regex | passed |
| advisingStudents.test.js | Req 52 filters filters by advisor (My assigned students) and combines filters | passed |
| advisingStudents.test.js | Req 52 filters filters by reason, schedule status and pending request type; blank filters are ignored | passed |
| advisingStudents.test.js | Req 52 filters rejects a malformed advisor id and offers filter options | passed |
| advisingStudents.test.js | Req 53 open a student lets any advisor open another advisor's student | passed |
| advisingStudents.test.js | Req 53 open a student 404s for normal students and unknown ids, 400s for bad ids | passed |
| graduationPlans.decision.test.js | Req 113 accept or reject a submitted graduation plan accepts a plan with a response note and tells the Advisor | passed |
| graduationPlans.decision.test.js | Req 113 accept or reject a submitted graduation plan rejects a plan back to its Advisor as a private draft that can be corrected and resubmitted | passed |
| graduationPlans.decision.test.js | Req 113 accept or reject a submitted graduation plan can be resubmitted and decided again, keeping the earlier decisions | passed |
| graduationPlans.decision.test.js | Req 113 accept or reject a submitted graduation plan requires a valid decision and a response note | passed |
| graduationPlans.decision.test.js | Req 113 accept or reject a submitted graduation plan decides a plan only once, and only as a Coordinator | passed |
| graduationPlans.decision.test.js | Req 113 accept or reject a submitted graduation plan cannot decide a private draft | passed |
| graduationPlans.create.test.js | plan window on 2026-11-13 the running term is Winter 2026/2027 and the plan covers the next three | passed |
| graduationPlans.create.test.js | plan window on 2027-01-20 the running term is Winter 2026/2027 and the plan covers the next three | passed |
| graduationPlans.create.test.js | plan window on 2027-03-01 the running term is Spring 2026/2027 and the plan covers the next three | passed |
| graduationPlans.create.test.js | plan window on 2027-08-01 the running term is Summer 2026/2027 and the plan covers the next three | passed |
| graduationPlans.create.test.js | Req 103 planning options lists the next three terms, the remaining courses and the optional electives | passed |
| graduationPlans.create.test.js | Req 103 planning options refuses another Advisor's student and non-Advisors | passed |
| graduationPlans.create.test.js | Req 103 create a graduation plan creates a draft that places every remaining course in the next terms | passed |
| graduationPlans.create.test.js | Req 103 create a graduation plan may add electives to the remaining core courses | passed |
| graduationPlans.create.test.js | Req 103 create a graduation plan respects offering seasons and prerequisite order | passed |
| graduationPlans.create.test.js | Req 103 create a graduation plan keeps each term within the student's standard or approved credit-hour limit | passed |
| graduationPlans.create.test.js | Req 103 create a graduation plan refuses completed courses, unknown terms, a second plan and other Advisors' students | passed |
| graduationPlans.create.test.js | Req 103 create a graduation plan opens a plan only for its creating Advisor | passed |
| academicRecords.test.js | Req 61 mandatory-course candidates lists failed and unattended courses that have not been passed or retaken since | passed |
| academicRecords.test.js | Req 61 mandatory-course candidates returns an empty list for a student with no failed or unattended courses | passed |
| academicRecords.test.js | Req 61 mandatory-course candidates is open to Advisors and Coordinators only | passed |
| academicRecords.test.js | Req 61 mandatory-course candidates returns 400 for an invalid id and 404 for a non-advising student | passed |
| academicRecords.test.js | Req 54 academic history for every allowed role lets Advisors and Coordinators view any advising student | passed |
| academicRecords.test.js | Req 54 academic history for every allowed role lets an advising student view only their own history | passed |
| academicRecords.test.js | Req 54 academic history for every allowed role is closed to administrators and anonymous users | passed |
| advisorAssignments.test.js | Req 14 assign / reassign advisor assigns an advisor to an advising student who has none | passed |
| advisorAssignments.test.js | Req 14 assign / reassign advisor reassigns without changing any other student data | passed |
| advisorAssignments.test.js | Req 14 assign / reassign advisor leaves the previous advisor account intact after reassignment | passed |
| advisorAssignments.test.js | Req 14 assign / reassign advisor appends assignment history with actor and time, preserves earlier entries, and ignores unchanged assignments | passed |
| advisorAssignments.test.js | Req 14 assign / reassign advisor rejects an inactive advisor | passed |
| advisorAssignments.test.js | Req 14 assign / reassign advisor rejects an advisor who is not in the advising system | passed |
| advisorAssignments.test.js | Req 14 assign / reassign advisor rejects invalid or missing ids | passed |
| advisorAssignments.test.js | Req 14 assign / reassign advisor returns 404 for an unknown student or a target who is not an advising student | passed |
| advisorAssignments.test.js | Req 14 assign / reassign advisor only allows coordinators | passed |
| advisorAssignments.test.js | Req 15 student views assigned advisor shows only the current advisor name and GUC email, and updates after reassignment | passed |
| graduationPlans.search.test.js | Req 112 search submitted graduation plans finds a plan by a student ID | passed |
| graduationPlans.search.test.js | Req 112 search submitted graduation plans finds a plan by part of a student ID | passed |
| graduationPlans.search.test.js | Req 112 search submitted graduation plans finds a plan by the Advisor's name in any case | passed |
| graduationPlans.search.test.js | Req 112 search submitted graduation plans finds a plan by the Advisor's GUC email | passed |
| graduationPlans.search.test.js | Req 112 search submitted graduation plans treats the search as plain text and finds nothing for unknown values | passed |
| graduationPlans.search.test.js | Req 112 search submitted graduation plans does not match student names, only IDs | passed |
| graduationPlans.search.test.js | Req 112 search submitted graduation plans combines with the filters | passed |
| auth.login.test.js | POST /api/auth/login successful login returns 200 with a JWT and the public user, and never leaks the password | passed |
| auth.login.test.js | POST /api/auth/login successful login logs a student in with a @student.guc.edu.eg email | passed |
| auth.login.test.js | POST /api/auth/login successful login treats the email as case- and whitespace-insensitive | passed |
| auth.login.test.js | POST /api/auth/login wrong credentials rejects a wrong password with 401 and the generic message | passed |
| auth.login.test.js | POST /api/auth/login wrong credentials answers an unknown email exactly like a wrong password (no account enumeration) | passed |
| auth.login.test.js | POST /api/auth/login inactive account returns 403 mentioning "inactive" even when the password is correct | passed |
| auth.login.test.js | POST /api/auth/login inactive account does not reveal the inactive status when the password is wrong | passed |
| auth.login.test.js | POST /api/auth/login email domain vs role the model refuses to create an advisor with a student email (sanity check) | passed |
| auth.login.test.js | POST /api/auth/login email domain vs role returns 403 for an advisor stored with a @student.guc.edu.eg email | passed |
| auth.login.test.js | POST /api/auth/login email domain vs role returns 403 for an advising student stored with a @guc.edu.eg email | passed |
| auth.login.test.js | POST /api/auth/login email domain vs role rejects the non-GUC email someone@gmail.com with 400 before any DB lookup | passed |
| auth.login.test.js | POST /api/auth/login email domain vs role rejects the non-GUC email x@evilguc.edu.eg with 400 before any DB lookup | passed |
| auth.login.test.js | POST /api/auth/login email domain vs role rejects the non-GUC email x@guc.edu.eg.evil.com with 400 before any DB lookup | passed |
| auth.login.test.js | POST /api/auth/login email domain vs role rejects the non-GUC email not-an-email with 400 before any DB lookup | passed |
| auth.login.test.js | POST /api/auth/login input validation returns 400 for missing body | passed |
| auth.login.test.js | POST /api/auth/login input validation returns 400 for empty object | passed |
| auth.login.test.js | POST /api/auth/login input validation returns 400 for missing password | passed |
| auth.login.test.js | POST /api/auth/login input validation returns 400 for missing email | passed |
| auth.login.test.js | POST /api/auth/login input validation returns 400 for empty email | passed |
| auth.login.test.js | POST /api/auth/login input validation returns 400 for whitespace-only email | passed |
| auth.login.test.js | POST /api/auth/login input validation returns 400 for empty password | passed |
| auth.login.test.js | POST /api/auth/login input validation returns 400 for numeric password | passed |
| auth.login.test.js | POST /api/auth/login input validation returns 400 for object email (NoSQL injection attempt) | passed |
| auth.login.test.js | POST /api/auth/login input validation returns 400 for array email | passed |
| auth.login.test.js | POST /api/auth/login input validation returns 400 (not 500) for malformed JSON | passed |
| auth.login.test.js | auth middleware (authenticate + authorize) accepts a token obtained from the real login endpoint | passed |
| auth.login.test.js | auth middleware (authenticate + authorize) rejects a request with no token (401) | passed |
| auth.login.test.js | auth middleware (authenticate + authorize) rejects a non-Bearer Authorization header (401) | passed |
| auth.login.test.js | auth middleware (authenticate + authorize) rejects a garbage token (401) | passed |
| auth.login.test.js | auth middleware (authenticate + authorize) rejects a token signed with a different secret (401) | passed |
| auth.login.test.js | auth middleware (authenticate + authorize) rejects an expired token (401) | passed |
| auth.login.test.js | auth middleware (authenticate + authorize) rejects a valid token for a user who has since been deactivated (401) | passed |
| auth.login.test.js | auth middleware (authenticate + authorize) rejects a valid token for a user who no longer exists (401) | passed |
| auth.login.test.js | auth middleware (authenticate + authorize) authorize() lets the right role through | passed |
| auth.login.test.js | auth middleware (authenticate + authorize) authorize() rejects the wrong role with 403 | passed |
| auth.login.test.js | auth middleware (authenticate + authorize) authorize() uses the role in the DB, not anything in the token | passed |
| calendarSync.test.js | Req 116 building the calendar events starts each slot on its first weekday of the teaching period | passed |
| calendarSync.test.js | Req 116 building the calendar events creates one weekly event per slot, in the university time zone, until the last teaching day | passed |
| calendarSync.test.js | Req 116 building the calendar events leaves out the instructor when none is assigned | passed |
| calendarSync.test.js | Req 116 connecting a calendar with OAuth sends the student to Google with an events-only scope and a signed state, never asking for a password | passed |
| calendarSync.test.js | Req 116 connecting a calendar with OAuth stores only the refresh token after the callback and redirects back to the app | passed |
| calendarSync.test.js | Req 116 connecting a calendar with OAuth refuses a forged or missing state, and a denied consent | passed |
| calendarSync.test.js | Req 116 connecting a calendar with OAuth explains when the server has no Google client configured | passed |
| calendarSync.test.js | Req 116 connecting a calendar with OAuth is only for students | passed |
| calendarSync.test.js | Req 116 synchronizing the processed schedule creates a recurring event per slot and replaces them on the next sync instead of duplicating | passed |
| calendarSync.test.js | Req 116 synchronizing the processed schedule remembers the events created before a failure so the next sync removes them | passed |
| calendarSync.test.js | Req 116 synchronizing the processed schedule needs a connection and a processed schedule | passed |
| calendarSync.test.js | Req 116 synchronizing the processed schedule asks to reconnect when Google no longer accepts the refresh token | passed |
| calendarSync.test.js | Req 116 synchronizing the processed schedule disconnects, revoking the token and forgetting it | passed |
| auth.logout.test.js | POST /api/auth/logout (Req 3) rejects a token that is used again after logout (401) | passed |
| auth.logout.test.js | POST /api/auth/logout (Req 3) invalidates a token from a second simultaneous session as well | passed |
| auth.logout.test.js | POST /api/auth/logout (Req 3) lets the user log in again afterwards and get a working token | passed |
| auth.logout.test.js | POST /api/auth/logout (Req 3) requires a valid token (401 without one, and the version is not bumped) | passed |
| auth.logout.test.js | POST /api/auth/logout (Req 3) answers 401 when the same token logs out twice, without bumping the version again | passed |
| auth.logout.test.js | POST /api/auth/logout (Req 3) only affects the caller: another user's token keeps working | passed |
| auth.logout.test.js | POST /api/auth/logout (Req 3) rejects a token that carries no tokenVersion at all (issued before this check existed) | passed |
| advisors.validation.test.js | Req 11 lookup and add validation rejects a missing or non-GUC email on lookup | passed |
| advisors.validation.test.js | Req 11 lookup and add validation returns 404 for an unknown email or an email that belongs to a non-advisor | passed |
| advisors.validation.test.js | Req 11 lookup and add validation rejects adding an unknown email, and sends no email | passed |
| advisors.validation.test.js | Req 11 lookup and add validation rejects adding an advisor who is already in the system, and sends no email | passed |
| advisors.validation.test.js | Req 11 lookup and add validation rejects adding an inactive advisor, and sends no email | passed |
| advisors.validation.test.js | Req 11 lookup and add validation lists only active advisors who are in the system | passed |
| advisors.validation.test.js | Req 12 removal validation rejects an invalid id, an unknown advisor and a non-advisor account | passed |
| advisors.validation.test.js | Req 12 removal validation rejects removing an advisor who is not in the system, and sends no email | passed |
| advisors.validation.test.js | Req 12 removal validation keeps the account active and allows re-adding after removal | passed |
| advisors.validation.test.js | Req 13 notification emails restores membership if sending the email fails (adding=true) | passed |
| advisors.validation.test.js | Req 13 notification emails restores membership if sending the email fails (adding=false) | passed |
| advisors.validation.test.js | Req 13 notification emails sends only one email for concurrent duplicate additions | passed |
| advisors.validation.test.js | Req 13 notification emails returns development preview status without claiming inbox delivery | passed |
| advisors.validation.test.js | Req 13 notification emails sends one email on add and one on removal with the right flag | passed |
| advisors.validation.test.js | access control only coordinators may use advisor endpoints | passed |
| graduationPlans.list.test.js | Req 110 view submitted graduation plans shows a Coordinator every submitted plan with its status, but no drafts | passed |
| graduationPlans.list.test.js | Req 110 view submitted graduation plans shows an Advisor only the plans they submitted | passed |
| graduationPlans.list.test.js | Req 110 view submitted graduation plans lets a Coordinator open a submitted plan but never a private draft | passed |
| graduationPlans.list.test.js | Req 110 view submitted graduation plans is not available to students or signed-out users | passed |
| schedulingPreferences.test.js | Req 57 submit or update scheduling preferences starts empty and shows the term and its advising deadline | passed |
| schedulingPreferences.test.js | Req 57 submit or update scheduling preferences saves preferences ranked in the order given | passed |
| schedulingPreferences.test.js | Req 57 submit or update scheduling preferences updates the same record when submitted again, re-ranking it | passed |
| schedulingPreferences.test.js | Req 57 submit or update scheduling preferences uses the term whose advising deadline comes next | passed |
| schedulingPreferences.test.js | Req 57 submit or update scheduling preferences blocks changes after the advising deadline but still shows what was submitted | passed |
| schedulingPreferences.test.js | Req 57 submit or update scheduling preferences returns 404 when no academic term exists | passed |
| schedulingPreferences.test.js | Req 57 preference validation needs a known type and its details | passed |
| schedulingPreferences.test.js | Req 57 preference validation rejects duplicates, contradictions and empty submissions | passed |
| schedulingPreferences.test.js | Req 57 preference validation keeps at least one teaching day | passed |
| schedulingPreferences.test.js | Req 57 access is only for Advising Students | passed |
| schedulingPreferences.test.js | Req 57 access keeps each student to their own preferences | passed |
| schedulingPreferences.test.js | Req 58 Advisors and Coordinators view a student's preferences shows the latest submitted preferences in priority order with their update time | passed |
| schedulingPreferences.test.js | Req 58 Advisors and Coordinators view a student's preferences returns null preferences when the student submitted none | passed |
| schedulingPreferences.test.js | Req 58 Advisors and Coordinators view a student's preferences is closed to students, administrators and anonymous users | passed |
| schedulingPreferences.test.js | Req 58 Advisors and Coordinators view a student's preferences returns 400 for an invalid id and 404 for a non-advising student | passed |
| wallet.test.js | GET /api/wallet returns a zero balance and an empty history for a student with no wallet yet | passed |
| wallet.test.js | GET /api/wallet returns the balance and the history newest first, each with amount, date, reference and resulting balance | passed |
| wallet.test.js | GET /api/wallet only ever shows the caller's own wallet, ignoring ids in the query, body or headers | passed |
| wallet.test.js | GET /api/wallet returns 403 for a normal_student | passed |
| wallet.test.js | GET /api/wallet returns 403 for a advisor | passed |
| wallet.test.js | GET /api/wallet returns 403 for a coordinator | passed |
| wallet.test.js | GET /api/wallet returns 403 for a administrator | passed |
| wallet.test.js | GET /api/wallet returns 401 without a token, with a garbage token, and for a deactivated account | passed |
| wallet.test.js | walletService credit and debit keeps the balance exact to two decimals | passed |
| wallet.test.js | walletService credit and debit refuses a debit larger than the balance and records nothing | passed |
| wallet.test.js | walletService credit and debit allows a debit of exactly the balance | passed |
| wallet.test.js | walletService credit and debit rejects the amount 0 | passed |
| wallet.test.js | walletService credit and debit rejects the amount -5 | passed |
| wallet.test.js | walletService credit and debit rejects the amount "abc" | passed |
| wallet.test.js | walletService credit and debit rejects the amount NaN | passed |
| wallet.test.js | walletService credit and debit does not lose money when credits run concurrently | passed |
| users.profile.test.js | GET /api/users/me students returns the extra student fields for an advising student, including the assigned advisor | passed |
| users.profile.test.js | GET /api/users/me students returns studentType "Normal" and advisor null for a normal student without an advisor | passed |
| users.profile.test.js | GET /api/users/me students exposes only the advisor name and email, not other advisor fields | passed |
| users.profile.test.js | GET /api/users/me non-student roles returns only fullName, email and role for advisor (no student block) | passed |
| users.profile.test.js | GET /api/users/me non-student roles returns only fullName, email and role for coordinator (no student block) | passed |
| users.profile.test.js | GET /api/users/me non-student roles returns only fullName, email and role for administrator (no student block) | passed |
| users.profile.test.js | GET /api/users/me ownership: the client cannot choose whose profile to see ignores ?id=<other user id> | passed |
| users.profile.test.js | GET /api/users/me ownership: the client cannot choose whose profile to see ignores ?userId=<other user id> | passed |
| users.profile.test.js | GET /api/users/me ownership: the client cannot choose whose profile to see ignores an id supplied in a request body | passed |
| users.profile.test.js | GET /api/users/me ownership: the client cannot choose whose profile to see ignores an id supplied in custom headers | passed |
| users.profile.test.js | GET /api/users/me ownership: the client cannot choose whose profile to see has no GET /api/users/:id route (404) | passed |
| users.profile.test.js | GET /api/users/me authentication returns 401 with no Authorization header | passed |
| users.profile.test.js | GET /api/users/me authentication returns 401 for a malformed/garbage token | passed |
| users.profile.test.js | GET /api/users/me authentication returns 401 for an expired token | passed |
| users.profile.test.js | GET /api/users/me authentication returns 401 for a valid token whose account has been deactivated | passed |
| users.profile.test.js | GET /api/users/me response never leaks sensitive or internal fields omits password, reset-OTP fields, gpa, _id and __v for a student (with advisor) | passed |
| users.profile.test.js | GET /api/users/me response never leaks sensitive or internal fields omits them for a non-student too | passed |
| graduationPlans.exitExam.test.js | Req 103, 107 an approved exit exam replaces its course in the plan no longer lists the covered course as remaining | passed |
| graduationPlans.exitExam.test.js | Req 103, 107 an approved exit exam replaces its course in the plan lets the plan be submitted without placing the covered course | passed |
| graduationPlans.exitExam.test.js | Req 103, 107 an approved exit exam replaces its course in the plan still requires the course when the exit exam is pending | passed |
| graduationPlans.exitExam.test.js | Req 103, 107 an approved exit exam replaces its course in the plan still requires the course when the exit exam is rejected | passed |
| graduationPlans.drafts.test.js | Req 106 save an unfinished plan as a private draft saves a plan with unassigned courses, reporting what is still missing | passed |
| graduationPlans.drafts.test.js | Req 106 save an unfinished plan as a private draft still refuses invalid placements in a draft | passed |
| graduationPlans.drafts.test.js | Req 106 save an unfinished plan as a private draft lists only the Advisor's own drafts | passed |
| graduationPlans.drafts.test.js | Req 106 save an unfinished plan as a private draft hides a draft from the Coordinator, the student and other Advisors | passed |
| graduationPlans.submit.test.js | Req 107 submit a finalized graduation plan submits a complete draft, makes it read-only and notifies the Coordinators | passed |
| graduationPlans.submit.test.js | Req 107 submit a finalized graduation plan refuses while a remaining course is unassigned | passed |
| graduationPlans.submit.test.js | Req 107 submit a finalized graduation plan checks the plan again against the latest records | passed |
| graduationPlans.submit.test.js | Req 107 submit a finalized graduation plan submits only once, and only the creating Advisor | passed |
| graduationPlans.update.test.js | Req 104 update a draft graduation plan replaces the placements of my draft | passed |
| graduationPlans.update.test.js | Req 104 update a draft graduation plan applies the planning rules to the update | passed |
| graduationPlans.update.test.js | Req 104 update a draft graduation plan cannot update a submitted plan | passed |
| graduationPlans.update.test.js | Req 104 update a draft graduation plan cannot update another Advisor's plan | passed |
| graduationPlans.delete.test.js | Req 105 delete a draft graduation plan deletes my draft, after which a new plan can be created for the student | passed |
| graduationPlans.delete.test.js | Req 105 delete a draft graduation plan cannot delete a submitted plan | passed |
| graduationPlans.delete.test.js | Req 105 delete a draft graduation plan cannot delete another Advisor's plan | passed |
| graduationPlans.student.test.js | Req 114 view my accepted graduation plan shows nothing while the plan is a draft or awaiting a decision, then the accepted plan | passed |
| graduationPlans.student.test.js | Req 114 view my accepted graduation plan only ever shows the signed-in student's own plan | passed |
| advisors.management.test.js | Req 11–15 advisor management looks up an advisor by GUC email, adds them and emails them | passed |
| advisors.management.test.js | Req 11–15 advisor management does not remove an advisor with advisees, but otherwise preserves their account and sends removal email | passed |
| advisors.management.test.js | Req 11–15 advisor management assigns and reassigns only the advisor field, then exposes the new advisor to the student | passed |
| advisors.management.test.js | Req 11–15 advisor management rejects non-coordinators and inactive/non-member advisors for assignment | passed |
| advisingScheduleDrafts.test.js | advising schedule draft requirements 62, 70, 71, 72 and 74 creates a draft even without preferences and can reopen it later | passed |
| advisingScheduleDrafts.test.js | advising schedule draft requirements 62, 70, 71, 72 and 74 shows the student preferences, filters eligible offerings, adds/removes a course and persists edits | passed |
| advisingScheduleDrafts.test.js | advising schedule draft requirements 62, 70, 71, 72 and 74 permits only advisors and coordinators to manage drafts | passed |
| users.accountStatus.test.js | Req 10 account-status management lets an administrator list public-safe account summaries | passed |
| users.accountStatus.test.js | Req 10 account-status management lets an administrator deactivate then reactivate an account without deleting it | passed |
| users.accountStatus.test.js | Req 10 account-status management refuses to let an administrator deactivate their own account, and keeps it active | passed |
| users.accountStatus.test.js | Req 10 account-status management rejects non-administrators and malformed status values | passed |
| rolePermissions.test.js | get /api/users/account-management permissions rejects normal_student | passed |
| rolePermissions.test.js | get /api/users/account-management permissions rejects advising_student | passed |
| rolePermissions.test.js | get /api/users/account-management permissions rejects advisor | passed |
| rolePermissions.test.js | get /api/users/account-management permissions rejects coordinator | passed |
| rolePermissions.test.js | patch /api/users/507f1f77bcf86cd799439011/active permissions rejects normal_student | passed |
| rolePermissions.test.js | patch /api/users/507f1f77bcf86cd799439011/active permissions rejects advising_student | passed |
| rolePermissions.test.js | patch /api/users/507f1f77bcf86cd799439011/active permissions rejects advisor | passed |
| rolePermissions.test.js | patch /api/users/507f1f77bcf86cd799439011/active permissions rejects coordinator | passed |
| rolePermissions.test.js | get /api/users/students permissions rejects normal_student | passed |
| rolePermissions.test.js | get /api/users/students permissions rejects advising_student | passed |
| rolePermissions.test.js | get /api/users/students permissions rejects advisor | passed |
| rolePermissions.test.js | get /api/users/students/filters permissions rejects normal_student | passed |
| rolePermissions.test.js | get /api/users/students/filters permissions rejects advising_student | passed |
| rolePermissions.test.js | get /api/users/students/filters permissions rejects advisor | passed |
| rolePermissions.test.js | get /api/users/students/507f1f77bcf86cd799439011 permissions rejects normal_student | passed |
| rolePermissions.test.js | get /api/users/students/507f1f77bcf86cd799439011 permissions rejects advising_student | passed |
| rolePermissions.test.js | get /api/users/students/507f1f77bcf86cd799439011 permissions rejects advisor | passed |
| rolePermissions.test.js | patch /api/users/students/507f1f77bcf86cd799439011/advisor permissions rejects normal_student | passed |
| rolePermissions.test.js | patch /api/users/students/507f1f77bcf86cd799439011/advisor permissions rejects advising_student | passed |
| rolePermissions.test.js | patch /api/users/students/507f1f77bcf86cd799439011/advisor permissions rejects advisor | passed |
| rolePermissions.test.js | patch /api/users/students/507f1f77bcf86cd799439011/advisor permissions rejects administrator | passed |
| rolePermissions.test.js | get /api/advisors permissions rejects normal_student | passed |
| rolePermissions.test.js | get /api/advisors permissions rejects advising_student | passed |
| rolePermissions.test.js | get /api/advisors permissions rejects advisor | passed |
| rolePermissions.test.js | get /api/advisors permissions rejects administrator | passed |
| rolePermissions.test.js | get /api/advisors/lookup permissions rejects normal_student | passed |
| rolePermissions.test.js | get /api/advisors/lookup permissions rejects advising_student | passed |
| rolePermissions.test.js | get /api/advisors/lookup permissions rejects advisor | passed |
| rolePermissions.test.js | get /api/advisors/lookup permissions rejects administrator | passed |
| rolePermissions.test.js | post /api/advisors permissions rejects normal_student | passed |
| rolePermissions.test.js | post /api/advisors permissions rejects advising_student | passed |
| rolePermissions.test.js | post /api/advisors permissions rejects advisor | passed |
| rolePermissions.test.js | post /api/advisors permissions rejects administrator | passed |
| rolePermissions.test.js | delete /api/advisors/507f1f77bcf86cd799439011 permissions rejects normal_student | passed |
| rolePermissions.test.js | delete /api/advisors/507f1f77bcf86cd799439011 permissions rejects advising_student | passed |
| rolePermissions.test.js | delete /api/advisors/507f1f77bcf86cd799439011 permissions rejects advisor | passed |
| rolePermissions.test.js | delete /api/advisors/507f1f77bcf86cd799439011 permissions rejects administrator | passed |
| rolePermissions.test.js | post /api/terms permissions rejects normal_student | passed |
| rolePermissions.test.js | post /api/terms permissions rejects advising_student | passed |
| rolePermissions.test.js | post /api/terms permissions rejects advisor | passed |
| rolePermissions.test.js | post /api/terms permissions rejects coordinator | passed |
| rolePermissions.test.js | patch /api/terms/507f1f77bcf86cd799439011 permissions rejects normal_student | passed |
| rolePermissions.test.js | patch /api/terms/507f1f77bcf86cd799439011 permissions rejects advising_student | passed |
| rolePermissions.test.js | patch /api/terms/507f1f77bcf86cd799439011 permissions rejects advisor | passed |
| rolePermissions.test.js | patch /api/terms/507f1f77bcf86cd799439011 permissions rejects coordinator | passed |
| rolePermissions.test.js | get /api/courses permissions rejects normal_student | passed |
| rolePermissions.test.js | get /api/courses permissions rejects advising_student | passed |
| rolePermissions.test.js | get /api/courses permissions rejects advisor | passed |
| rolePermissions.test.js | get /api/courses permissions rejects coordinator | passed |
| rolePermissions.test.js | post /api/courses permissions rejects normal_student | passed |
| rolePermissions.test.js | post /api/courses permissions rejects advising_student | passed |
| rolePermissions.test.js | post /api/courses permissions rejects advisor | passed |
| rolePermissions.test.js | post /api/courses permissions rejects coordinator | passed |
| rolePermissions.test.js | post /api/courses/import permissions rejects normal_student | passed |
| rolePermissions.test.js | post /api/courses/import permissions rejects advising_student | passed |
| rolePermissions.test.js | post /api/courses/import permissions rejects advisor | passed |
| rolePermissions.test.js | post /api/courses/import permissions rejects coordinator | passed |
| rolePermissions.test.js | patch /api/courses/507f1f77bcf86cd799439011 permissions rejects normal_student | passed |
| rolePermissions.test.js | patch /api/courses/507f1f77bcf86cd799439011 permissions rejects advising_student | passed |
| rolePermissions.test.js | patch /api/courses/507f1f77bcf86cd799439011 permissions rejects advisor | passed |
| rolePermissions.test.js | patch /api/courses/507f1f77bcf86cd799439011 permissions rejects coordinator | passed |
| rolePermissions.test.js | delete /api/courses/507f1f77bcf86cd799439011 permissions rejects normal_student | passed |
| rolePermissions.test.js | delete /api/courses/507f1f77bcf86cd799439011 permissions rejects advising_student | passed |
| rolePermissions.test.js | delete /api/courses/507f1f77bcf86cd799439011 permissions rejects advisor | passed |
| rolePermissions.test.js | delete /api/courses/507f1f77bcf86cd799439011 permissions rejects coordinator | passed |
| rolePermissions.test.js | get /api/course-offerings permissions rejects normal_student | passed |
| rolePermissions.test.js | get /api/course-offerings permissions rejects advising_student | passed |
| rolePermissions.test.js | get /api/course-offerings permissions rejects advisor | passed |
| rolePermissions.test.js | get /api/course-offerings permissions rejects coordinator | passed |
| rolePermissions.test.js | get /api/course-offerings/507f1f77bcf86cd799439011 permissions rejects normal_student | passed |
| rolePermissions.test.js | get /api/course-offerings/507f1f77bcf86cd799439011 permissions rejects advising_student | passed |
| rolePermissions.test.js | get /api/course-offerings/507f1f77bcf86cd799439011 permissions rejects advisor | passed |
| rolePermissions.test.js | get /api/course-offerings/507f1f77bcf86cd799439011 permissions rejects coordinator | passed |
| rolePermissions.test.js | get /api/course-offerings/instructors permissions rejects normal_student | passed |
| rolePermissions.test.js | get /api/course-offerings/instructors permissions rejects advising_student | passed |
| rolePermissions.test.js | get /api/course-offerings/instructors permissions rejects advisor | passed |
| rolePermissions.test.js | get /api/course-offerings/instructors permissions rejects coordinator | passed |
| rolePermissions.test.js | post /api/course-offerings permissions rejects normal_student | passed |
| rolePermissions.test.js | post /api/course-offerings permissions rejects advising_student | passed |
| rolePermissions.test.js | post /api/course-offerings permissions rejects advisor | passed |
| rolePermissions.test.js | post /api/course-offerings permissions rejects coordinator | passed |
| rolePermissions.test.js | post /api/course-offerings/publish permissions rejects normal_student | passed |
| rolePermissions.test.js | post /api/course-offerings/publish permissions rejects advising_student | passed |
| rolePermissions.test.js | post /api/course-offerings/publish permissions rejects advisor | passed |
| rolePermissions.test.js | post /api/course-offerings/publish permissions rejects coordinator | passed |
| rolePermissions.test.js | patch /api/course-offerings/507f1f77bcf86cd799439011 permissions rejects normal_student | passed |
| rolePermissions.test.js | patch /api/course-offerings/507f1f77bcf86cd799439011 permissions rejects advising_student | passed |
| rolePermissions.test.js | patch /api/course-offerings/507f1f77bcf86cd799439011 permissions rejects advisor | passed |
| rolePermissions.test.js | patch /api/course-offerings/507f1f77bcf86cd799439011 permissions rejects coordinator | passed |
| rolePermissions.test.js | delete /api/course-offerings/507f1f77bcf86cd799439011 permissions rejects normal_student | passed |
| rolePermissions.test.js | delete /api/course-offerings/507f1f77bcf86cd799439011 permissions rejects advising_student | passed |
| rolePermissions.test.js | delete /api/course-offerings/507f1f77bcf86cd799439011 permissions rejects advisor | passed |
| rolePermissions.test.js | delete /api/course-offerings/507f1f77bcf86cd799439011 permissions rejects coordinator | passed |
| rolePermissions.test.js | post /api/course-offerings/507f1f77bcf86cd799439011/slots permissions rejects normal_student | passed |
| rolePermissions.test.js | post /api/course-offerings/507f1f77bcf86cd799439011/slots permissions rejects advising_student | passed |
| rolePermissions.test.js | post /api/course-offerings/507f1f77bcf86cd799439011/slots permissions rejects advisor | passed |
| rolePermissions.test.js | post /api/course-offerings/507f1f77bcf86cd799439011/slots permissions rejects coordinator | passed |
| rolePermissions.test.js | patch /api/course-offerings/507f1f77bcf86cd799439011/slots/507f1f77bcf86cd799439011 permissions rejects normal_student | passed |
| rolePermissions.test.js | patch /api/course-offerings/507f1f77bcf86cd799439011/slots/507f1f77bcf86cd799439011 permissions rejects advising_student | passed |
| rolePermissions.test.js | patch /api/course-offerings/507f1f77bcf86cd799439011/slots/507f1f77bcf86cd799439011 permissions rejects advisor | passed |
| rolePermissions.test.js | patch /api/course-offerings/507f1f77bcf86cd799439011/slots/507f1f77bcf86cd799439011 permissions rejects coordinator | passed |
| rolePermissions.test.js | delete /api/course-offerings/507f1f77bcf86cd799439011/slots/507f1f77bcf86cd799439011 permissions rejects normal_student | passed |
| rolePermissions.test.js | delete /api/course-offerings/507f1f77bcf86cd799439011/slots/507f1f77bcf86cd799439011 permissions rejects advising_student | passed |
| rolePermissions.test.js | delete /api/course-offerings/507f1f77bcf86cd799439011/slots/507f1f77bcf86cd799439011 permissions rejects advisor | passed |
| rolePermissions.test.js | delete /api/course-offerings/507f1f77bcf86cd799439011/slots/507f1f77bcf86cd799439011 permissions rejects coordinator | passed |
| rolePermissions.test.js | get /api/schedule-templates permissions rejects normal_student | passed |
| rolePermissions.test.js | get /api/schedule-templates permissions rejects advising_student | passed |
| rolePermissions.test.js | get /api/schedule-templates permissions rejects advisor | passed |
| rolePermissions.test.js | get /api/schedule-templates permissions rejects administrator | passed |
| rolePermissions.test.js | get /api/schedule-templates/available-offerings permissions rejects normal_student | passed |
| rolePermissions.test.js | get /api/schedule-templates/available-offerings permissions rejects advising_student | passed |
| rolePermissions.test.js | get /api/schedule-templates/available-offerings permissions rejects advisor | passed |
| rolePermissions.test.js | get /api/schedule-templates/available-offerings permissions rejects administrator | passed |
| rolePermissions.test.js | get /api/schedule-templates/507f1f77bcf86cd799439011 permissions rejects normal_student | passed |
| rolePermissions.test.js | get /api/schedule-templates/507f1f77bcf86cd799439011 permissions rejects advising_student | passed |
| rolePermissions.test.js | get /api/schedule-templates/507f1f77bcf86cd799439011 permissions rejects advisor | passed |
| rolePermissions.test.js | get /api/schedule-templates/507f1f77bcf86cd799439011 permissions rejects administrator | passed |
| rolePermissions.test.js | post /api/schedule-templates permissions rejects normal_student | passed |
| rolePermissions.test.js | post /api/schedule-templates permissions rejects advising_student | passed |
| rolePermissions.test.js | post /api/schedule-templates permissions rejects advisor | passed |
| rolePermissions.test.js | post /api/schedule-templates permissions rejects administrator | passed |
| rolePermissions.test.js | patch /api/schedule-templates/507f1f77bcf86cd799439011 permissions rejects normal_student | passed |
| rolePermissions.test.js | patch /api/schedule-templates/507f1f77bcf86cd799439011 permissions rejects advising_student | passed |
| rolePermissions.test.js | patch /api/schedule-templates/507f1f77bcf86cd799439011 permissions rejects advisor | passed |
| rolePermissions.test.js | patch /api/schedule-templates/507f1f77bcf86cd799439011 permissions rejects administrator | passed |
| rolePermissions.test.js | post /api/schedule-templates/507f1f77bcf86cd799439011/publish permissions rejects normal_student | passed |
| rolePermissions.test.js | post /api/schedule-templates/507f1f77bcf86cd799439011/publish permissions rejects advising_student | passed |
| rolePermissions.test.js | post /api/schedule-templates/507f1f77bcf86cd799439011/publish permissions rejects advisor | passed |
| rolePermissions.test.js | post /api/schedule-templates/507f1f77bcf86cd799439011/publish permissions rejects administrator | passed |
| rolePermissions.test.js | get /api/schedule-templates/507f1f77bcf86cd799439011/students permissions rejects normal_student | passed |
| rolePermissions.test.js | get /api/schedule-templates/507f1f77bcf86cd799439011/students permissions rejects advising_student | passed |
| rolePermissions.test.js | get /api/schedule-templates/507f1f77bcf86cd799439011/students permissions rejects advisor | passed |
| rolePermissions.test.js | get /api/schedule-templates/507f1f77bcf86cd799439011/students permissions rejects administrator | passed |
| rolePermissions.test.js | post /api/schedule-templates/507f1f77bcf86cd799439011/students permissions rejects normal_student | passed |
| rolePermissions.test.js | post /api/schedule-templates/507f1f77bcf86cd799439011/students permissions rejects advising_student | passed |
| rolePermissions.test.js | post /api/schedule-templates/507f1f77bcf86cd799439011/students permissions rejects advisor | passed |
| rolePermissions.test.js | post /api/schedule-templates/507f1f77bcf86cd799439011/students permissions rejects administrator | passed |
| rolePermissions.test.js | get /api/schedule-templates/weekly permissions rejects advisor | passed |
| rolePermissions.test.js | get /api/schedule-templates/weekly permissions rejects coordinator | passed |
| rolePermissions.test.js | get /api/schedule-templates/weekly permissions rejects administrator | passed |
| rolePermissions.test.js | get /api/schedule-templates/registered-courses permissions rejects advisor | passed |
| rolePermissions.test.js | get /api/schedule-templates/registered-courses permissions rejects coordinator | passed |
| rolePermissions.test.js | get /api/schedule-templates/registered-courses permissions rejects administrator | passed |
| rolePermissions.test.js | get /api/schedule-templates/eligible-swap-groups permissions rejects advising_student | passed |
| rolePermissions.test.js | get /api/schedule-templates/eligible-swap-groups permissions rejects advisor | passed |
| rolePermissions.test.js | get /api/schedule-templates/eligible-swap-groups permissions rejects coordinator | passed |
| rolePermissions.test.js | get /api/schedule-templates/eligible-swap-groups permissions rejects administrator | passed |
| rolePermissions.test.js | get /api/advising-students permissions rejects normal_student | passed |
| rolePermissions.test.js | get /api/advising-students permissions rejects advising_student | passed |
| rolePermissions.test.js | get /api/advising-students permissions rejects coordinator | passed |
| rolePermissions.test.js | get /api/advising-students permissions rejects administrator | passed |
| rolePermissions.test.js | get /api/advising-students/507f1f77bcf86cd799439011 permissions rejects normal_student | passed |
| rolePermissions.test.js | get /api/advising-students/507f1f77bcf86cd799439011 permissions rejects advising_student | passed |
| rolePermissions.test.js | get /api/advising-students/507f1f77bcf86cd799439011 permissions rejects coordinator | passed |
| rolePermissions.test.js | get /api/advising-students/507f1f77bcf86cd799439011 permissions rejects administrator | passed |
| rolePermissions.test.js | get /api/advising-students/transcript/students permissions rejects normal_student | passed |
| rolePermissions.test.js | get /api/advising-students/transcript/students permissions rejects advising_student | passed |
| rolePermissions.test.js | get /api/advising-students/transcript/students permissions rejects administrator | passed |
| rolePermissions.test.js | get /api/advising-students/507f1f77bcf86cd799439011/academic-history permissions rejects normal_student | passed |
| rolePermissions.test.js | get /api/advising-students/507f1f77bcf86cd799439011/academic-history permissions rejects administrator | passed |
| rolePermissions.test.js | get /api/advising-students/507f1f77bcf86cd799439011/transcript/years permissions rejects normal_student | passed |
| rolePermissions.test.js | get /api/advising-students/507f1f77bcf86cd799439011/transcript/years permissions rejects administrator | passed |
| rolePermissions.test.js | get /api/advising-students/507f1f77bcf86cd799439011/transcript permissions rejects normal_student | passed |
| rolePermissions.test.js | get /api/advising-students/507f1f77bcf86cd799439011/transcript permissions rejects administrator | passed |
| rolePermissions.test.js | get /api/advising-students/507f1f77bcf86cd799439011/transcript/pdf permissions rejects normal_student | passed |
| rolePermissions.test.js | get /api/advising-students/507f1f77bcf86cd799439011/transcript/pdf permissions rejects administrator | passed |
| rolePermissions.test.js | get /api/advising-students/507f1f77bcf86cd799439011/mandatory-courses permissions rejects normal_student | passed |
| rolePermissions.test.js | get /api/advising-students/507f1f77bcf86cd799439011/mandatory-courses permissions rejects advising_student | passed |
| rolePermissions.test.js | get /api/advising-students/507f1f77bcf86cd799439011/mandatory-courses permissions rejects administrator | passed |
| rolePermissions.test.js | get /api/scheduling-preferences/me permissions rejects normal_student | passed |
| rolePermissions.test.js | get /api/scheduling-preferences/me permissions rejects advisor | passed |
| rolePermissions.test.js | get /api/scheduling-preferences/me permissions rejects coordinator | passed |
| rolePermissions.test.js | get /api/scheduling-preferences/me permissions rejects administrator | passed |
| rolePermissions.test.js | put /api/scheduling-preferences/me permissions rejects normal_student | passed |
| rolePermissions.test.js | put /api/scheduling-preferences/me permissions rejects advisor | passed |
| rolePermissions.test.js | put /api/scheduling-preferences/me permissions rejects coordinator | passed |
| rolePermissions.test.js | put /api/scheduling-preferences/me permissions rejects administrator | passed |
| rolePermissions.test.js | get /api/scheduling-preferences/students/507f1f77bcf86cd799439011 permissions rejects normal_student | passed |
| rolePermissions.test.js | get /api/scheduling-preferences/students/507f1f77bcf86cd799439011 permissions rejects advising_student | passed |
| rolePermissions.test.js | get /api/scheduling-preferences/students/507f1f77bcf86cd799439011 permissions rejects administrator | passed |
| rolePermissions.test.js | get /api/wallet permissions rejects normal_student | passed |
| rolePermissions.test.js | get /api/wallet permissions rejects advisor | passed |
| rolePermissions.test.js | get /api/wallet permissions rejects coordinator | passed |
| rolePermissions.test.js | get /api/wallet permissions rejects administrator | passed |
| rateLimiter.test.js | createRateLimiter (reusable middleware) allows 5 requests, then answers 429 in the standard error envelope | passed |
| rateLimiter.test.js | createRateLimiter (reusable middleware) accepts a custom limit and message | passed |
| rateLimiter.test.js | createRateLimiter (reusable middleware) counts only failed requests when skipSuccessfulRequests is set | passed |
| rateLimiter.test.js | createRateLimiter (reusable middleware) gives every limiter its own counter | passed |
| rateLimiter.test.js | password reset endpoints are rate limited (5 requests / 15 minutes / IP, each) forgot-password: the 6th request is blocked with 429 | passed |
| rateLimiter.test.js | password reset endpoints are rate limited (5 requests / 15 minutes / IP, each) reset-password has its own budget, separate from forgot-password | passed |
| rateLimiter.test.js | login is rate limited (10 failed attempts / 15 minutes / IP) allows 10 failed attempts, then answers 429 | passed |
| mailService.test.js | addresses the affected advisor and escapes the email HTML (added=true) | passed |
| mailService.test.js | addresses the affected advisor and escapes the email HTML (added=false) | passed |
| mailService.test.js | does not report a rejected recipient as a successful send | passed |
| mailService.test.js | uses arbitrary recipients for delivery checks, without hardcoding test addresses or changing roles | passed |
| mailService.test.js | rejects malformed or multiple recipient input: bad-address | passed |
| mailService.test.js | rejects malformed or multiple recipient input: one@example.net,two@example.net | passed |
| mailService.test.js | rejects malformed or multiple recipient input: victim@example.net Bcc: other@example.net | passed |
| mailService.test.js | labels Ethereal output as preview only | passed |
| mailService.test.js | requires both Gmail credentials | passed |
| mailService.test.js | rejects an ordinary-length password before attempting SMTP | passed |
| mailService.test.js | accepts the spaced display format of a Google app password | passed |
| mailService.test.js | never falls back to preview mode in production | passed |
| csv.test.js | parseCsv splits rows and cells and numbers each row by its line in the file | passed |
| csv.test.js | parseCsv reads quoted cells holding commas, escaped quotes and line breaks | passed |
| csv.test.js | parseCsv counts the line breaks inside a quoted cell when numbering the next rows | passed |
| csv.test.js | parseCsv accepts Windows and old Mac line endings and a UTF-8 byte-order mark | passed |
| csv.test.js | parseCsv skips blank lines and rows whose cells are all empty, keeping later row numbers right | passed |
| csv.test.js | parseCsv keeps empty cells, including a trailing one | passed |
| csv.test.js | parseCsv takes a quote in the middle of an unquoted cell literally | passed |
| csv.test.js | parseCsv returns no rows for an empty or blank file | passed |
| csv.test.js | parseCsv throws a CsvError naming the row of a quote that is never closed | passed |
| extraHoursGateway.test.js | refuses missing or live gateway credentials | passed |
| extraHoursGateway.test.js | refuses missing or live gateway credentials | passed |
| extraHoursGateway.test.js | uses hosted test checkout and sends only computed price and request metadata | passed |
| extraHoursGateway.test.js | rejects a live-mode provider response | passed |
| extraHoursGateway.test.js | classifies HTTP 400 without unlocking an uncertain checkout | passed |
| extraHoursGateway.test.js | classifies HTTP 401 without unlocking an uncertain checkout | passed |
| extraHoursGateway.test.js | classifies HTTP 409 without unlocking an uncertain checkout | passed |
| extraHoursGateway.test.js | classifies HTTP 500 without unlocking an uncertain checkout | passed |
| extraHoursGateway.test.js | classifies HTTP 503 without unlocking an uncertain checkout | passed |
| extraHoursGateway.test.js | handles malformed provider JSON as a gateway failure | passed |

### Full frontend

| Suite | Executed assertion | Result |
| --- | --- | --- |
| AdvisingDraftsPage.test.jsx | Advisor submits selected courses and derived requested hours without browser-supplied prices or allowance | passed |
| AdvisingDraftsPage.test.jsx | Coordinator can build a draft but does not receive the Advisor-only request submission control | passed |
| AdvisingScheduleDraftPage.integration.test.jsx | main UI displays preferences for the selected draft term instead of fetching an unrelated current term | passed |
| AdvisingScheduleDraftPage.integration.test.jsx | main UI protects settled extra courses from the ordinary remove action | passed |
| AdvisingScheduleDraftPage.integration.test.jsx | main UI accurately displays a processed schedule and disables ordinary course edits | passed |
| App.accountManagement.test.jsx | administrator account management shows account status and updates the changed row after a deactivation | passed |
| App.accountManagement.test.jsx | administrator account management does not show the account-management navigation item to a non-administrator | passed |
| App.advisingStudents.test.jsx | advisor advising-student directory lists all students, filters by advisor and opens details | passed |
| App.advisingStudents.test.jsx | advisor advising-student directory sends the search term when submitted | passed |
| App.advisingStudents.test.jsx | advisor advising-student directory is hidden from other roles | passed |
| App.advisorMembership.test.jsx | identifies development email previews on both addition and removal | passed |
| App.advisorMembership.test.jsx | shows the retry explanation when SMTP fails without claiming success | passed |
| App.calendarSync.test.jsx | calendar sync (Req 116) is linked for students only | passed |
| App.calendarSync.test.jsx | calendar sync (Req 116) connects through Google sign-in without ever asking for a password | passed |
| App.calendarSync.test.jsx | calendar sync (Req 116) refuses to leave the app for anything but Google sign-in over HTTPS | passed |
| App.calendarSync.test.jsx | calendar sync (Req 116) synchronizes the schedule and shows how many weekly events were added | passed |
| App.calendarSync.test.jsx | calendar sync (Req 116) shows the server's reason when synchronizing fails | passed |
| App.calendarSync.test.jsx | calendar sync (Req 116) disconnects | passed |
| App.calendarSync.test.jsx | calendar sync (Req 116) explains when the server has no calendar provider set up | passed |
| App.calendarSync.test.jsx | calendar sync (Req 116) opens on Google's redirect back with the outcome, then clears it from the address | passed |
| App.catalogue.test.jsx | course catalogue table (Req 19) lists every course by code with its details in columns | passed |
| App.catalogue.test.jsx | course catalogue table (Req 19) narrows the table by code or name as you type, and says when nothing matches | passed |
| App.catalogue.test.jsx | course catalogue table (Req 19) shows no table and no search box when the catalogue is empty | passed |
| App.catalogue.test.jsx | course details (Req 19) shows every field, the prerequisites and the courses that require it | passed |
| App.catalogue.test.jsx | course details (Req 19) keeps each major's own semester (DMET 502: CS 7, DMET 5) | passed |
| App.catalogue.test.jsx | course details (Req 19) opens a prerequisite's or a dependent's details from the details page | passed |
| App.catalogue.test.jsx | course details (Req 19) says "None" for a course without prerequisites and when no course requires it | passed |
| App.catalogue.test.jsx | course details (Req 19) goes back to the table, keeping the search and putting focus on the course's Details button | passed |
| App.catalogue.test.jsx | course details (Req 19) goes back to the table from a course reached through another course's details | passed |
| App.courseDelete.test.jsx | deleting a course (Req 21) asks for confirmation first, with focus on the question | passed |
| App.courseDelete.test.jsx | deleting a course (Req 21) Keep course closes the question without deleting and puts focus back on Delete course | passed |
| App.courseDelete.test.jsx | deleting a course (Req 21) deletes after confirming: back to the table without the course, with a focused message | passed |
| App.courseDelete.test.jsx | deleting a course (Req 21) no longer lists a deleted course under the courses it required | passed |
| App.courseDelete.test.jsx | deleting a course (Req 21) explains why a course other courses require cannot be deleted, and offers no Delete button | passed |
| App.courseDelete.test.jsx | deleting a course (Req 21) words the explanation for a single dependent | passed |
| App.courseDelete.test.jsx | deleting a course (Req 21) shows the server's reason when deleting fails, and keeps the course and the question open | passed |
| App.courseDelete.test.jsx | deleting a course (Req 21) does not carry an open question over to another course's details | passed |
| App.courseDelete.test.jsx | deleting a course (Req 21) logs out with a notice when the session has expired by the time the delete is sent | passed |
| App.courseEdit.test.jsx | editing a course (Req 20) opens the edit form filled in with the course's current values | passed |
| App.courseEdit.test.jsx | editing a course (Req 20) sends only the changed field, then shows the updated details with a focused success message | passed |
| App.courseEdit.test.jsx | editing a course (Req 20) shows a changed code in the table and in the prerequisites of the courses that require it | passed |
| App.courseEdit.test.jsx | editing a course (Req 20) sends nothing and says so when nothing has changed | passed |
| App.courseEdit.test.jsx | editing a course (Req 20) treats a prerequisite unticked and ticked again as no change | passed |
| App.courseEdit.test.jsx | editing a course (Req 20) sends the whole new list when prerequisites change, including an empty one | passed |
| App.courseEdit.test.jsx | editing a course (Req 20) does not offer the course itself or any course that already requires it as a prerequisite | passed |
| App.courseEdit.test.jsx | editing a course (Req 20) offers every other course, with no loop note, when nothing requires the course | passed |
| App.courseEdit.test.jsx | editing a course (Req 20) still checks the fields before sending | passed |
| App.courseEdit.test.jsx | editing a course (Req 20) shows the server's reason (e.g. the code is taken) and keeps the edits | passed |
| App.courseEdit.test.jsx | editing a course (Req 20) Cancel goes back to the course's details without saving | passed |
| App.courseEdit.test.jsx | editing a course (Req 20) logs out with a notice when the session has expired by the time the changes are sent | passed |
| App.courseImport.test.jsx | importing courses from a CSV file (Req 128) opens from the catalogue, explaining the file format with an example | passed |
| App.courseImport.test.jsx | importing courses from a CSV file (Req 128) checks a chosen file straight away and says what would be added and updated | passed |
| App.courseImport.test.jsx | importing courses from a CSV file (Req 128) imports after the check, then reloads the catalogue with a focused message | passed |
| App.courseImport.test.jsx | importing courses from a CSV file (Req 128) lists every problem by row and offers no import | passed |
| App.courseImport.test.jsx | importing courses from a CSV file (Req 128) shows a problem about the whole file as "File" and words a single problem | passed |
| App.courseImport.test.jsx | importing courses from a CSV file (Req 128) refuses a file over 512 KB without sending it | passed |
| App.courseImport.test.jsx | importing courses from a CSV file (Req 128) shows the problems found at import time if the catalogue changed after the check | passed |
| App.courseImport.test.jsx | importing courses from a CSV file (Req 128) shows the reason when the import request fails, and lets the admin choose another file | passed |
| App.courseImport.test.jsx | importing courses from a CSV file (Req 128) Choose another file clears the result and puts focus back on the file field | passed |
| App.courseImport.test.jsx | importing courses from a CSV file (Req 128) offers the example as a downloadable template | passed |
| App.courseImport.test.jsx | importing courses from a CSV file (Req 128) goes back to the catalogue without importing anything | passed |
| App.courseImport.test.jsx | importing courses from a CSV file (Req 128) logs out with a notice when the session has expired by the time the file is checked | passed |
| App.courseOfferings.test.jsx | clears corrected errors immediately and keeps slot inputs until successful submission | passed |
| App.courseOfferings.test.jsx | creates an offering with multiple semesters, adds lecture/tutorial/lab groups and publishes it | passed |
| App.courseOfferings.test.jsx | publishes and unpublishes all offerings of the chosen term | passed |
| App.courseOfferings.test.jsx | keeps published status when an active schedule blocks unpublishing | passed |
| App.courseOfferings.test.jsx | allows parallel tutorial/lab groups in different rooms, but rejects shared rooms and lecture clashes | passed |
| App.courses.test.jsx | course catalogue page (Req 18) does not offer the Course catalogue link to an advisor | passed |
| App.courses.test.jsx | course catalogue page (Req 18) does not offer the Course catalogue link to a student | passed |
| App.courses.test.jsx | course catalogue page (Req 18) shows how many courses the catalogue has, using the token | passed |
| App.courses.test.jsx | course catalogue page (Req 18) shows a loading state, then says when the catalogue is empty | passed |
| App.courses.test.jsx | course catalogue page (Req 18) shows an error with Try again, and recovers on retry | passed |
| App.courses.test.jsx | course catalogue page (Req 18) adds a course: sends the normalized details, then shows a focused success message and the new count | passed |
| App.courses.test.jsx | course catalogue page (Req 18) sends every chosen season in order, and no prerequisites when none are picked | passed |
| App.courses.test.jsx | course catalogue page (Req 18) keeps a major's semester field disabled until the major is ticked | passed |
| App.courses.test.jsx | course catalogue page (Req 18) narrows the prerequisite list by code or name and says what is selected | passed |
| App.courses.test.jsx | course catalogue page (Req 18) says there is nothing to pick when the catalogue is empty | passed |
| App.courses.test.jsx | course catalogue page (Req 18) explains every missing field next to it, focuses the first one, and sends nothing | passed |
| App.courses.test.jsx | course catalogue page (Req 18) asks for the semester of a ticked major and focuses it | passed |
| App.courses.test.jsx | course catalogue page (Req 18) catches an invalid code before sending | passed |
| App.courses.test.jsx | course catalogue page (Req 18) catches too many credit hours before sending | passed |
| App.courses.test.jsx | course catalogue page (Req 18) catches a semester above 10 before sending | passed |
| App.courses.test.jsx | course catalogue page (Req 18) shows the server's reason (e.g. the code already exists) and keeps what was typed | passed |
| App.courses.test.jsx | course catalogue page (Req 18) Cancel goes back to the catalogue without adding anything | passed |
| App.courses.test.jsx | course catalogue page (Req 18) logs out with a notice when the session has expired by the time the form is sent | passed |
| App.extraHours.test.jsx | does not expose the extra-hours navigation to administrator | passed |
| App.extraHours.test.jsx | does not expose the extra-hours navigation to normal_student | passed |
| App.extraHours.test.jsx | renders all itemized costs and requires a Coordinator response note before approval | passed |
| App.extraHours.test.jsx | combines the Coordinator search and all four filters in the API query | passed |
| App.extraHours.test.jsx | allows only the Advisor pending-request withdrawal action | passed |
| App.extraHours.test.jsx | hides stale results while searching and after a failed search | passed |
| App.extraHours.test.jsx | does not show withdrawal after a decision | passed |
| App.extraHours.test.jsx | makes the student explicitly confirm deferral and labels it as outstanding, not paid | passed |
| App.extraHours.test.jsx | displays insufficient funds and retains unpaid state | passed |
| App.extraHours.test.jsx | hides wallet payment once hosted checkout has started and never collects card details | passed |
| App.extraHours.test.jsx | shows the next installment with deferred charges included in its amount due | passed |
| App.extraHours.test.jsx | displays a Failed gateway result as a warning without a false success message | passed |
| App.extraHours.test.jsx | displays a Cancelled gateway result as a warning without a false success message | passed |
| App.extraHours.test.jsx | shows only status and history to a student before approval, without unapproved prices | passed |
| App.graduationPlans.test.jsx | graduation plans (Req 103) is linked only for Advisors and Coordinators | passed |
| App.graduationPlans.test.jsx | graduation plans (Req 103) lists only the Advisor's assigned students and explains placement problems before saving | passed |
| App.graduationPlans.test.jsx | graduation plans (Req 103) creates the plan with every remaining course placed and shows it | passed |
| App.graduationPlans.test.jsx | graduation plans (Req 103) shows the server's reason when saving fails | passed |
| App.graduationPlans.test.jsx | graduation plans (Req 103) lists my private drafts and opens one (Req 106) | passed |
| App.graduationPlans.test.jsx | graduation plans (Req 103) edits my draft and saves the changes (Req 104) | passed |
| App.graduationPlans.test.jsx | graduation plans (Req 103) offers no edit for a plan that is no longer a draft (Req 104) | passed |
| App.graduationPlans.test.jsx | graduation plans (Req 103) deletes my draft after confirming (Req 105) | passed |
| App.graduationPlans.test.jsx | graduation plans (Req 103) submits a complete draft, after which it is read-only (Req 107) | passed |
| App.graduationPlans.test.jsx | graduation plans (Req 103) cannot submit while a remaining course is unassigned (Req 107) | passed |
| App.graduationPlans.test.jsx | graduation plans (Req 103) shows a Coordinator the submitted plans and their statuses, without drafts or planning (Req 110) | passed |
| App.graduationPlans.test.jsx | graduation plans (Req 103) shows an Advisor the plans they submitted (Req 110) | passed |
| App.graduationPlans.test.jsx | graduation plans (Req 103) lets a Coordinator filter submitted plans by status, Advisor and submission date (Req 111) | passed |
| App.graduationPlans.test.jsx | graduation plans (Req 103) shows no filters to an Advisor (Req 111) | passed |
| App.graduationPlans.test.jsx | graduation plans (Req 103) lets a Coordinator search submitted plans by student ID or Advisor's name or email (Req 112) | passed |
| App.graduationPlans.test.jsx | graduation plans (Req 103) Coordinator decisions (Req 113) requires a response note | passed |
| App.graduationPlans.test.jsx | graduation plans (Req 103) Coordinator decisions (Req 113) accepts a plan with a note and shows the response | passed |
| App.graduationPlans.test.jsx | graduation plans (Req 103) Coordinator decisions (Req 113) rejects a plan, which returns it to the Advisor and closes it | passed |
| App.graduationPlans.test.jsx | graduation plans (Req 103) Coordinator decisions (Req 113) shows the server's reason when the decision fails | passed |
| App.graduationPlans.test.jsx | graduation plans (Req 103) shows the Advisor why their plan was rejected (Req 113) | passed |
| App.logout.test.jsx | logout clears the session, shows the login screen with a notice, and removes the signed-in content | passed |
| App.logout.test.jsx | signed-out users are kept away from protected content shows the login page when there is no session | passed |
| App.logout.test.jsx | signed-out users are kept away from protected content shows the login page and drops the stored session when the token is expired | passed |
| App.logout.test.jsx | signed-out users are kept away from protected content falls back to the login page when storage holds junk | passed |
| App.logout.test.jsx | signed-out users are kept away from protected content falls back to the login page when the stored token is not a JWT | passed |
| App.logout.test.jsx | Log out button on the signed-in screen is present for a student | passed |
| App.logout.test.jsx | Log out button on the signed-in screen is present for an advisor | passed |
| App.logout.test.jsx | stale content after logout (back button / other tabs) stays on the login page when the browser restores the old page from bfcache after logout | passed |
| App.logout.test.jsx | stale content after logout (back button / other tabs) swaps a restored signed-in page to the login page when another tab logged out (pageshow, persisted) | passed |
| App.logout.test.jsx | stale content after logout (back button / other tabs) does not re-check storage on a pageshow that is not a bfcache restore | passed |
| App.logout.test.jsx | stale content after logout (back button / other tabs) swaps to the login page when another tab logs out (storage event) | passed |
| App.logout.test.jsx | stale content after logout (back button / other tabs) keeps the signed-in screen on a storage event while the session is still valid | passed |
| App.logout.test.jsx | stale content after logout (back button / other tabs) picks up a login made in another tab (storage event) | passed |
| App.myGraduationPlan.test.jsx | my graduation plan (Req 114) is linked only for advising students | passed |
| App.myGraduationPlan.test.jsx | my graduation plan (Req 114) shows the accepted plan with each term, its courses and the Advisor | passed |
| App.myGraduationPlan.test.jsx | my graduation plan (Req 114) explains when there is no accepted plan yet | passed |
| App.myGraduationPlan.test.jsx | my graduation plan (Req 114) shows an error with Try again, and recovers on retry | passed |
| App.mySchedule.test.jsx | Req 31-34, 49: My schedule shows the week day by day with course, time and room, and the days off | passed |
| App.mySchedule.test.jsx | Req 31-34, 49: My schedule lists registered courses with the total, and shows the slots of a selected course | passed |
| App.mySchedule.test.jsx | Req 31-34, 49: My schedule shows a normal student the groups they could swap into, each with its schedule | passed |
| App.mySchedule.test.jsx | Req 31-34, 49: My schedule tells a student without a group that they don't have a schedule yet, with nothing to print | passed |
| App.mySchedule.test.jsx | Req 31-34, 49: My schedule doesn't ask for swap groups for an advising student | passed |
| App.mySchedule.test.jsx | Req 31-34, 49: My schedule shows the error and retries | passed |
| App.mySchedule.test.jsx | Req 31-34, 49: My schedule gives an administrator no "My schedule" link | passed |
| App.mySchedule.test.jsx | Req 31-34, 49: My schedule gives an advisor no "My schedule" link | passed |
| App.notifications.test.jsx | notifications page shows a skeleton while loading, then each notification with a read/unread badge | passed |
| App.notifications.test.jsx | notifications page shows an info message when there are no notifications | passed |
| App.notifications.test.jsx | notifications page shows an error with Try again, and recovers on retry | passed |
| App.notifications.test.jsx | notifications page marks one notification as read and keeps the list on screen | passed |
| App.notifications.test.jsx | notifications page marks all notifications as read | passed |
| App.notifications.test.jsx | notifications page shows an error and keeps the notification unread when marking fails | passed |
| App.notifications.test.jsx | notifications page logs out with a notice when the server says the session is invalid | passed |
| App.notifications.test.jsx | notifications page can go back to Home from the header | passed |
| App.profile.test.jsx | profile page shows a skeleton while loading, then the student fields | passed |
| App.profile.test.jsx | profile page shows only name, email and role for a non-student | passed |
| App.profile.test.jsx | profile page shows an error with Try again, and recovers on retry | passed |
| App.profile.test.jsx | profile page logs out with a notice when the server says the session is invalid | passed |
| App.profile.test.jsx | profile page can go back to Home from the header | passed |
| App.scheduleActivity.test.jsx | Req 123: global schedule activity history is linked in the sidebar for a coordinator | passed |
| App.scheduleActivity.test.jsx | Req 123: global schedule activity history is linked in the sidebar for a administrator | passed |
| App.scheduleActivity.test.jsx | Req 123: global schedule activity history is not linked for a advisor | passed |
| App.scheduleActivity.test.jsx | Req 123: global schedule activity history is not linked for a advising student | passed |
| App.scheduleActivity.test.jsx | Req 123: global schedule activity history is not linked for a normal student | passed |
| App.scheduleActivity.test.jsx | Req 123: global schedule activity history shows a loading state, then every entry with all the required details, newest first | passed |
| App.scheduleActivity.test.jsx | Req 123: global schedule activity history offers no way to add, edit or delete an entry | passed |
| App.scheduleActivity.test.jsx | Req 123: global schedule activity history explains an empty history | passed |
| App.scheduleActivity.test.jsx | Req 123: global schedule activity history says when only the newest entries are shown | passed |
| App.scheduleActivity.test.jsx | Req 123: global schedule activity history shows an error with a retry that loads the history | passed |
| App.scheduleActivity.test.jsx | Req 123: global schedule activity history sends the user back to the login page when the session has expired | passed |
| App.scheduleActivity.test.jsx | Req 123: one student's schedule activity, from the student's details shows a coordinator the selected advising student's history only | passed |
| App.scheduleActivity.test.jsx | Req 123: one student's schedule activity, from the student's details shows a administrator the selected advising student's history only | passed |
| App.scheduleActivity.test.jsx | Req 123: one student's schedule activity, from the student's details explains when the student has no history yet | passed |
| App.scheduleActivity.test.jsx | Req 123: one student's schedule activity, from the student's details is not shown for a normal student, who has no advising schedule | passed |
| App.scheduleActivity.test.jsx | Req 124: filter the schedule activity history by action type and date range gives a coordinator an action type filter and a date range, all empty at first | passed |
| App.scheduleActivity.test.jsx | Req 124: filter the schedule activity history by action type and date range gives a administrator an action type filter and a date range, all empty at first | passed |
| App.scheduleActivity.test.jsx | Req 124: filter the schedule activity history by action type and date range shows only Processed entries when that action type is chosen | passed |
| App.scheduleActivity.test.jsx | Req 124: filter the schedule activity history by action type and date range shows only Reopened entries when that action type is chosen | passed |
| App.scheduleActivity.test.jsx | Req 124: filter the schedule activity history by action type and date range sends the date range as whole days in the viewer's time zone, both ends included | passed |
| App.scheduleActivity.test.jsx | Req 124: filter the schedule activity history by action type and date range combines the action type with the date range | passed |
| App.scheduleActivity.test.jsx | Req 124: filter the schedule activity history by action type and date range clears every filter at once and shows the whole history again | passed |
| App.scheduleActivity.test.jsx | Req 124: filter the schedule activity history by action type and date range explains an end date before the start date instead of sending it | passed |
| App.scheduleActivity.test.jsx | Req 124: filter the schedule activity history by action type and date range shows the server's message when it refuses a filter, and keeps the filters to change | passed |
| App.scheduleActivity.test.jsx | Req 124: filter the schedule activity history by action type and date range has no filter bar on one student's history | passed |
| App.scheduleActivity.test.jsx | Req 125: search the schedule activity history by student ID or staff member's name or GUC email gives a coordinator a search box that says what it searches | passed |
| App.scheduleActivity.test.jsx | Req 125: search the schedule activity history by student ID or staff member's name or GUC email gives a administrator a search box that says what it searches | passed |
| App.scheduleActivity.test.jsx | Req 125: search the schedule activity history by student ID or staff member's name or GUC email finds entries by a student ID with the Search button | passed |
| App.scheduleActivity.test.jsx | Req 125: search the schedule activity history by student ID or staff member's name or GUC email finds entries by a staff member's name with the Search button | passed |
| App.scheduleActivity.test.jsx | Req 125: search the schedule activity history by student ID or staff member's name or GUC email finds entries by a staff member's GUC email with the Search button | passed |
| App.scheduleActivity.test.jsx | Req 125: search the schedule activity history by student ID or staff member's name or GUC email searches with Enter, and only then: typing alone sends nothing | passed |
| App.scheduleActivity.test.jsx | Req 125: search the schedule activity history by student ID or staff member's name or GUC email ignores spaces around the text and does not search again for the same text | passed |
| App.scheduleActivity.test.jsx | Req 125: search the schedule activity history by student ID or staff member's name or GUC email says what was searched for and where it looks when nothing matches | passed |
| App.scheduleActivity.test.jsx | Req 125: search the schedule activity history by student ID or staff member's name or GUC email combines with the action type filter | passed |
| App.scheduleActivity.test.jsx | Req 125: search the schedule activity history by student ID or staff member's name or GUC email shows the whole history again when the search box is emptied | passed |
| App.scheduleActivity.test.jsx | Req 125: search the schedule activity history by student ID or staff member's name or GUC email clears the search together with the filters | passed |
| App.scheduleActivity.test.jsx | Req 125: search the schedule activity history by student ID or staff member's name or GUC email does not accept more text than the server allows | passed |
| App.scheduleActivity.test.jsx | Req 125: search the schedule activity history by student ID or staff member's name or GUC email has no search box on one student's history | passed |
| App.scheduleActivity.test.jsx | Req 126: export the displayed schedule activity history lets a coordinator export every displayed entry, with all its details, in the displayed order | passed |
| App.scheduleActivity.test.jsx | Req 126: export the displayed schedule activity history lets a administrator export every displayed entry, with all its details, in the displayed order | passed |
| App.scheduleActivity.test.jsx | Req 126: export the displayed schedule activity history exports only what the filters leave on screen | passed |
| App.scheduleActivity.test.jsx | Req 126: export the displayed schedule activity history forgets the export confirmation when the list changes | passed |
| App.scheduleActivity.test.jsx | Req 126: export the displayed schedule activity history has no Export button when there is nothing to export | passed |
| App.scheduleActivity.test.jsx | Req 126: export the displayed schedule activity history has no Export button when the history failed to load | passed |
| App.scheduleActivity.test.jsx | Req 126: export the displayed schedule activity history exports one student's displayed history, named after the student | passed |
| App.scheduleActivity.test.jsx | Req 126: export the displayed schedule activity history starts the file with a byte-order mark so spreadsheet programs read it as UTF-8 | passed |
| App.scheduleActivity.test.jsx | Req 126: the exported file has only the header row for an empty list, and ends every line with CRLF | passed |
| App.scheduleActivity.test.jsx | Req 126: the exported file writes the date and time in the viewer's own time zone as YYYY-MM-DD HH:MM | passed |
| App.scheduleActivity.test.jsx | Req 126: the exported file quotes a reason that holds a comma, a quote or a line break | passed |
| App.scheduleActivity.test.jsx | Req 126: the exported file stops the reason %p from running as a spreadsheet formula | passed |
| App.scheduleActivity.test.jsx | Req 126: the exported file stops the reason %p from running as a spreadsheet formula | passed |
| App.scheduleActivity.test.jsx | Req 126: the exported file stops the reason %p from running as a spreadsheet formula | passed |
| App.scheduleActivity.test.jsx | Req 126: the exported file stops the reason %p from running as a spreadsheet formula | passed |
| App.scheduleActivity.test.jsx | Req 126: the exported file stops the reason %p from running as a spreadsheet formula | passed |
| App.scheduleActivity.test.jsx | Req 126: the exported file leaves the reason empty for a processing entry and keeps a student ID with a dash as it is | passed |
| App.scheduleActivity.test.jsx | Req 126: the exported file names the file after today, and after the student for one student's history | passed |
| App.scheduleTemplates.test.jsx | Req 28-30 schedule templates lists the templates of the selected term | passed |
| App.scheduleTemplates.test.jsx | Req 28-30 schedule templates creates a template from the offerings open to the chosen group | passed |
| App.scheduleTemplates.test.jsx | Req 28-30 schedule templates explains missing groups and clashes before sending anything | passed |
| App.scheduleTemplates.test.jsx | Req 28-30 schedule templates publishes a template and assigns students to its group | passed |
| App.scheduleTemplates.test.jsx | Req 28-30 schedule templates shows the server explanation when assigning fails | passed |
| App.scheduleTemplates.test.jsx | Req 28-30 schedule templates hides Coordinator actions from administrator | passed |
| App.scheduleTemplates.test.jsx | Req 28-30 schedule templates hides Coordinator actions from advisor | passed |
| App.scheduleTemplates.test.jsx | Req 28-30 schedule templates hides Coordinator actions from normal_student | passed |
| App.scheduleTemplates.test.jsx | Req 28-30 schedule templates hides Coordinator actions from advising_student | passed |
| App.scheduleTemplates.test.jsx | Req 28-30 schedule templates hides Administrator management from coordinator | passed |
| App.scheduleTemplates.test.jsx | Req 28-30 schedule templates hides Administrator management from advisor | passed |
| App.scheduleTemplates.test.jsx | Req 28-30 schedule templates hides Administrator management from normal_student | passed |
| App.scheduleTemplates.test.jsx | Req 28-30 schedule templates hides Administrator management from advising_student | passed |
| App.scheduleTemplates.test.jsx | Req 28-30 schedule templates cannot save while offerings load or after loading fails | passed |
| App.scheduleTemplates.test.jsx | Req 28-30 schedule templates edits existing slots without dropping other courses | passed |
| App.scheduleTemplates.test.jsx | Req 28-30 schedule templates requires explicit removal of a course that became unavailable | passed |
| App.staffSchedule.test.jsx | Req 31: staff view a student's weekly schedule shows the selected student's weekly calendar with days off | passed |
| App.staffSchedule.test.jsx | Req 31: staff view a student's weekly schedule tells an administrator when the student has no schedule yet | passed |
| App.staffSchedule.test.jsx | Req 31: staff view a student's weekly schedule shows the server explanation when the schedule cannot be loaded | passed |
| App.studentsDirectory.test.jsx | Req 6-9: student directory lists every student with type, advisor, workflow status and blocking step | passed |
| App.studentsDirectory.test.jsx | Req 6-9: student directory searches, combines filters and clears them | passed |
| App.studentsDirectory.test.jsx | Req 6-9: student directory shows the server explanation when a filter is refused | passed |
| App.studentsDirectory.test.jsx | Req 6-9: student directory opens a student's details and goes back to the list with focus on that student | passed |
| App.studentsDirectory.test.jsx | Req 6-9: student directory shows a 404 from the details request | passed |
| App.studentsDirectory.test.jsx | Req 6-9: student directory does not show the Students link to other roles | passed |
| App.terms.test.jsx | academic terms page (Req 16) does not offer the Academic terms link to an advisor | passed |
| App.terms.test.jsx | academic terms page (Req 16) does not offer the Academic terms link to a student | passed |
| App.terms.test.jsx | academic terms page (Req 16) lists the terms newest first with their dates, using the token | passed |
| App.terms.test.jsx | academic terms page (Req 16) shows a loading state, then an info message when there are no terms yet | passed |
| App.terms.test.jsx | academic terms page (Req 16) shows an error with Try again, and recovers on retry | passed |
| App.terms.test.jsx | academic terms page (Req 16) creates a term: sends the dates, then shows the term in the list with a focused success message | passed |
| App.terms.test.jsx | academic terms page (Req 16) adds the new term in date order among the existing ones | passed |
| App.terms.test.jsx | academic terms page (Req 16) explains every missing field next to it, focuses the first one, and sends nothing | passed |
| App.terms.test.jsx | academic terms page (Req 16) rejects an academic year that is not two consecutive years | passed |
| App.terms.test.jsx | academic terms page (Req 16) catches it before sending when teaching ends after the term | passed |
| App.terms.test.jsx | academic terms page (Req 16) catches it before sending when the term ends before it starts | passed |
| App.terms.test.jsx | academic terms page (Req 16) catches it before sending when the swap deadline is after teaching ends | passed |
| App.terms.test.jsx | academic terms page (Req 16) clears a field's error as soon as it is edited | passed |
| App.terms.test.jsx | academic terms page (Req 16) shows the server's reason (e.g. the term already exists) and keeps what was typed | passed |
| App.terms.test.jsx | academic terms page (Req 16) Cancel goes back to the list without creating anything | passed |
| App.terms.test.jsx | academic terms page (Req 16) logs out with a notice when the session has expired by the time the form is sent | passed |
| App.terms.test.jsx | academic terms page (Req 16) warns, without blocking, when a deadline has already passed | passed |
| App.terms.test.jsx | editing an academic term (Req 17) gives every term an Edit button named after it | passed |
| App.terms.test.jsx | editing an academic term (Req 17) opens the edit form filled in with the term's current values | passed |
| App.terms.test.jsx | editing an academic term (Req 17) sends only the changed field, then shows the updated term with a focused success message | passed |
| App.terms.test.jsx | editing an academic term (Req 17) renames and re-sorts a term when its season and dates change | passed |
| App.terms.test.jsx | editing an academic term (Req 17) sends nothing and says so when nothing has changed | passed |
| App.terms.test.jsx | editing an academic term (Req 17) treats a value changed and changed back as no change | passed |
| App.terms.test.jsx | editing an academic term (Req 17) still checks the dates before sending | passed |
| App.terms.test.jsx | editing an academic term (Req 17) shows the server's reason (e.g. a clash with another term) and keeps the edits | passed |
| App.terms.test.jsx | editing an academic term (Req 17) Cancel goes back to the list without saving | passed |
| App.terms.test.jsx | editing an academic term (Req 17) logs out with a notice when the session has expired by the time the changes are sent | passed |
| App.wallet.test.jsx | wallet page (Req 89) is only linked in the header for advising students | passed |
| App.wallet.test.jsx | wallet page (Req 89) shows a loading state, then the balance and each transaction with amount, date, reference and resulting balance | passed |
| App.wallet.test.jsx | wallet page (Req 89) shows a zero balance and an info message when there is no history | passed |
| App.wallet.test.jsx | wallet page (Req 89) shows an error with Try again, and recovers on retry | passed |
| App.wallet.test.jsx | wallet page (Req 89) logs out when the session is no longer valid | passed |
| useSession.test.jsx | useSession starts signed out with empty storage | passed |
| useSession.test.jsx | useSession starts signed in from a valid stored session | passed |
| useSession.test.jsx | useSession signIn stores the session and signOut clears both storage and state | passed |
| useSession.test.jsx | useSession signOut asks the server to invalidate the token before clearing the local session | passed |
| useSession.test.jsx | useSession still clears the local session when the logout API call fails | passed |
| useSession.test.jsx | useSession signs out locally after a timeout when the server never answers | passed |
| useSession.test.jsx | useSession signOut({ revoke: false }) skips the server call (the token was already rejected) | passed |
| useSession.test.jsx | useSession re-checks storage when the tab becomes visible and signs out an expired token | passed |
| useSession.test.jsx | useSession stops listening to window events after unmount | passed |

### Focused audit (overlapping)

| Suite | Executed assertion | Result |
| --- | --- | --- |
| extraHours.test.js | rejects an invalid Coordinator response note without a decision or activation | passed |
| extraHours.test.js | rejects an invalid Coordinator response note without a decision or activation | passed |
| extraHours.test.js | rejects an invalid Coordinator response note without a decision or activation | passed |
| extraHours.test.js | rejects an invalid Coordinator response note without a decision or activation | passed |
| extraHours.test.js | serializes simultaneous Coordinator decisions and retains only one decision event | passed |
| extraHours.test.js | rolls back a failed approval save without partial decision or history | passed |
| extraHours.test.js | allows an exact wallet balance and refuses every cross-student payment action | passed |
| extraHours.test.js | requires authentication and rejects Administrator/Normal Student access | passed |
| extraHours.test.js | Req 84 returns the student, Advisor, itemized cost, checks and submission date | passed |
| extraHours.test.js | Req 85/86 combines student ID, Advisor, decision, option and status with AND | passed |
| extraHours.test.js | Req 86 verifies each filter separately and clear filters restores all results | passed |
| extraHours.test.js | Req 88 hides unapproved Pending pricing while Req 95 retains own history | passed |
| extraHours.test.js | Req 88 hides unapproved Rejected pricing while Req 95 retains own history | passed |
| extraHours.test.js | Req 88 hides unapproved Withdrawn pricing while Req 95 retains own history | passed |
| extraHours.test.js | Req 87 refuses extra hours for GPA-based probation even if the stored standing label is stale | passed |
| extraHours.test.js | Req 87/96 refuses a Pending record inconsistently marked Paid | passed |
| extraHours.test.js | Req 87/96 refuses a Pending record inconsistently marked Deferred to Next Installment | passed |
| extraHours.test.js | enforces every extra-hours mutation permission for advisor | passed |
| extraHours.test.js | enforces every extra-hours mutation permission for coordinator | passed |
| extraHours.test.js | enforces every extra-hours mutation permission for advising_student | passed |
| extraHours.test.js | enforces every extra-hours mutation permission for normal_student | passed |
| extraHours.test.js | enforces every extra-hours mutation permission for administrator | passed |
| extraHours.test.js | restricts student and Advisor reads to their own requests, even with forged filters | passed |
| extraHours.test.js | Req 87 requires a Coordinator note and approval alone creates neither charge nor activation | passed |
| extraHours.test.js | rejects ineligible approval: probation | passed |
| extraHours.test.js | rejects ineligible approval: over standard plus three | passed |
| extraHours.test.js | rejects ineligible approval: graduating over 34 | passed |
| extraHours.test.js | rejects ineligible approval: missing standing | passed |
| extraHours.test.js | records a provider-verified Failed outcome without charging or activating | passed |
| extraHours.test.js | records a provider-verified Cancelled outcome without charging or activating | passed |
| extraHours.test.js | allows a verified graduating student up to 34 hours and permits rejection of an ineligible request | passed |
| extraHours.test.js | rejects with a note and prevents student settlement of rejected requests | passed |
| extraHours.test.js | Req 88/90 shows approved pricing and waits for an explicit payment choice | passed |
| extraHours.test.js | Req 91 debits the wallet, records the resulting balance and activates once | passed |
| extraHours.test.js | refuses insufficient balance without a partial debit, charge or activation | passed |
| extraHours.test.js | rolls back a wallet debit if writing its activation fails | passed |
| extraHours.test.js | two concurrent payments cannot charge or activate the same request twice | passed |
| extraHours.test.js | Req 92 selects the next unpaid future installment and never debits the wallet | passed |
| extraHours.test.js | prevents separate requests from activating a duplicate course or exceeding the combined allowance | passed |
| extraHours.test.js | serializes simultaneous deferrals of different requests for the same student | passed |
| extraHours.test.js | cannot defer without an actual upcoming installment | passed |
| extraHours.test.js | Req 92 consumes outstanding deferred charges in the next installment bill | passed |
| extraHours.test.js | does not invent zero tuition when only the deferred extra-hours amount is known | passed |
| extraHours.test.js | wallet-paid charges do not also appear on the university installment | passed |
| extraHours.test.js | Req 95 displays imported Awaiting Payment Choice history without performing an external financial action | passed |
| extraHours.test.js | Req 95 displays imported Paid history without performing an external financial action | passed |
| extraHours.test.js | Req 95 displays imported Deferred to Next Installment history without performing an external financial action | passed |
| extraHours.test.js | Req 95 displays imported Failed history without performing an external financial action | passed |
| extraHours.test.js | Req 95 displays imported Cancelled history without performing an external financial action | passed |
| extraHours.test.js | Req 95 displays imported Refunded history without performing an external financial action | passed |
| extraHours.test.js | Req 95 retains ordered submission, decision, choice and settlement history for authorized roles | passed |
| extraHours.test.js | Req 96 only lets the requesting Advisor withdraw while pending | passed |
| extraHours.test.js | cannot withdraw a Approved request | passed |
| extraHours.test.js | cannot withdraw a Rejected request | passed |
| extraHours.test.js | never accepts browser card numbers or browser-asserted gateway success as payment | passed |
| extraHours.test.js | only activates a server-verified sandbox gateway payment with matching amount and ownership | passed |
| extraHours.test.js | blocks checkout before contacting the provider when eligibility has changed | passed |
| extraHours.test.js | keeps wallet locked after an ambiguous gateway response and permits a safe idempotent checkout retry | passed |
| extraHours.test.js | only prepares one checkout when two requests arrive simultaneously | passed |
| extraHours.test.js | allows wallet fallback only when the provider definitely did not create checkout | passed |
| extraHours.test.js | recovers an abandoned checkout preparation after its lease expires | passed |
| extraHours.test.js | rejects gateway verification with not paid and creates no financial effects | passed |
| extraHours.test.js | rejects gateway verification with live mode and creates no financial effects | passed |
| extraHours.test.js | rejects gateway verification with wrong currency and creates no financial effects | passed |
| extraHours.test.js | rejects gateway verification with wrong request and creates no financial effects | passed |
| extraHours.test.js | rejects gateway verification with wrong session and creates no financial effects | passed |
| advisingDraft.integration.test.js | Req59 calculates semester and probation allowances without accepting browser limits | passed |
| advisingDraft.integration.test.js | Req62/74 creates and reloads an incomplete draft without preferences; no student/admin edit access | passed |
| advisingDraft.integration.test.js | Req83 accepts only Advisor server-verified courses/hours, rejects forged hours and probation | passed |
| advisingDraft.integration.test.js | Req87/91 wallet settlement adds courses atomically, then slots, review, processing and reopening use the actual schedule | passed |
| advisingDraft.integration.test.js | Req92 deferral activates actual draft courses immediately with one outstanding bill charge and no wallet debit | passed |
| advisingDraft.integration.test.js | Req91 rolls back wallet and entitlement when an offering becomes unpublished before settlement | passed |
| advisingDraft.integration.test.js | Req76 rejects timetable overlap and reserves the last seat once across two concurrent students | passed |
| advisingDraft.integration.test.js | Req95/102 retains a real refund history, restores wallet once and revokes the schedule addition | passed |
| advisingDraft.integration.test.js | Req95/102 cancels a deferred charge without wallet credit and removes it from the next bill | passed |
| advisingDraft.integration.test.js | Req87 rechecks the current draft instead of approving a stale request snapshot | passed |
| advisingDraft.integration.test.js | Req70/71 excludes completed, unmet-prerequisite, future-semester and unpublished courses | passed |
| advisingDraft.integration.test.js | Req63 requires mandatory courses first and Req79 reports missing mandatory courses | passed |
| advisingDraft.integration.test.js | Req91 verified gateway payment activates the real draft exactly once without wallet movement | passed |
| advisingDraft.integration.test.js | Req76/78 rejects overlap in different rooms and releases a reserved seat when the slot is removed | passed |
| advisingDraft.integration.test.js | Req83 grants more than three extra hours only with a verified accepted graduation plan, never above 34 | passed |
| advisingDraft.integration.test.js | main course-draft API and extra-hours settlement share one schedule and cannot remove a paid addition | passed |
| advisingDraft.integration.test.js | imports an existing main draft once while retaining its original record and prevents a second independent draft | passed |
| advisingDraft.integration.test.js | does not silently overwrite two pre-existing draft versions with different selections | passed |

## Prior recorded runs

Historical runs are retained in the local evidence folder, with their original failures and reruns. Their counts overlap and are not cumulative. Prior reports are not silently rewritten as if their tests occurred today.

| Result file | Recorded passing assertions | Recorded failed assertions |
| --- | --- | --- |
| backend-results.json | 898 | 0 |
| confirmed-scope-backend-results.json | 751 | 0 |
| confirmed-scope-frontend-results.json | 169 | 0 |
| frontend-results.json | 172 | 0 |
| integrated-cycle1-backend.json | 66 | 0 |
| integrated-cycle2-backend.json | 81 | 0 |
| integrated-cycle3-full-backend.json | 1165 | 0 |
| integrated-cycle3-full-frontend.json | 274 | 0 |
| integrated-cycle4-backend.json | 136 | 0 |
| integrated-cycle4-frontend.json | 261 | 13 |
| integrated-cycle5-backend.json | 138 | 0 |
| integrated-cycle5-frontend.json | 276 | 0 |
| post-merge-full-backend-2026-11-15.json | 1174 | 0 |
| post-merge-full-frontend-2026-11-15.json | 279 | 0 |
| sprint2-backend-results.json | 739 | 0 |
| sprint2-frontend-results.json | 168 | 0 |

## Boundaries and manual checkpoint

Manual testing resumes at Req84. First submit a real request as an Advisor if the clean app has none; then review it as Coordinator. Before each manual test, show its full requirement/notes, quote the clause under test, give steps and specify screenshot evidence.
Published eligible offerings and actual installment dates must exist; no tuition/due date is invented. Separate bachelor-project, mandatory-removal, slot-change-request, terminal gateway retry, receipt-download and Administrator finance-search interfaces are not claimed completed by these ten requirements.
Original Atlas data was not populated with automated fixtures. Disposable test data is cleared after collecting results. Personal reference files, screenshots, credentials and raw local evidence remain Git-excluded. No credentials/card data are included in this report.

Final cleanup verified: both disposable local databases were dropped. The main backend was restarted with the audited code and its login endpoint responds normally. No original Atlas test fixtures were added. Raw cleanup evidence: FINAL-TA-cleanup.json (local only).


## Live all-student schedule check — 15 November 2026

Checked all16 live students: no unexpected HTTP failures. Inactive student access correctly returned401. All10 advising academic-history/preferences endpoints returned200.

- Reset Tester: one processed6-hour course,three assigned slots.
- Ten advising students: Draft schedules with zero selected/eligible courses and no completed academic-course records. They have no student-visible completed schedule yet.
- Five other normal students: no assigned schedule; one is inactive.
- The assigned normal template is published. Stored slot counts match actual student assignments; no capacity-count mismatches.
- Hossam had a stale Processed directory label despite an authoritative Draft. Corrected the label to Draft without changing academic history,courses or grades. Fixed legacy import to synchronize workflow status transactionally.

Targeted regression:50/50 passed. These are fresh targeted results,not a new full-suite rerun.

Academic records is read-only. Valid transcript/history data and published eligible offerings are needed before manually building the missing schedules. Empty200 responses alone are not proof of populated schedules.

| Executed regression | Result |
| --- | --- |
| student directory (Req 6-9) Req 6: the list shows and filters legacy normal assignments as Schedule Assigned without mixing advising Processed schedules | passed |
| student directory (Req 6-9) Req 6: the list lists every student (never staff), by name, with the directory fields and no private data | passed |
| student directory (Req 6-9) Req 6: the list works for administrators too | passed |
| student directory (Req 6-9) Req 7: search matches by student ID | passed |
| student directory (Req 6-9) Req 7: search matches by part of a name, any case | passed |
| student directory (Req 6-9) Req 7: search matches by email | passed |
| student directory (Req 6-9) Req 7: search treats regular-expression characters literally instead of failing with 500 | passed |
| student directory (Req 6-9) Req 8: filters filters by student type | passed |
| student directory (Req 6-9) Req 8: filters filters by major | passed |
| student directory (Req 6-9) Req 8: filters filters by current semester | passed |
| student directory (Req 6-9) Req 8: filters filters by academic standing | passed |
| student directory (Req 6-9) Req 8: filters filters by workflow status | passed |
| student directory (Req 6-9) Req 8: filters filters by blocking step | passed |
| student directory (Req 6-9) Req 8: filters filters by account status | passed |
| student directory (Req 6-9) Req 8: filters filters by advisor | passed |
| student directory (Req 6-9) Req 8: filters combines filters and search, and ignores empty ones | passed |
| student directory (Req 6-9) Req 8: filters answers 400 for a non-student type | passed |
| student directory (Req 6-9) Req 8: filters answers 400 for a malformed advisor id | passed |
| student directory (Req 6-9) Req 8: filters answers 400 for a semester out of range | passed |
| student directory (Req 6-9) Req 8: filters answers 400 for an unknown account status | passed |
| student directory (Req 6-9) Req 8: filters offers the filter values: student types, advisors in the system and the values in use | passed |
| student directory (Req 6-9) Req 9: one student opens a student with every detail | passed |
| student directory (Req 6-9) Req 9: one student answers 404 (not 500) for the id "123" | passed |
| student directory (Req 6-9) Req 9: one student answers 404 (not 500) for the id "not-an-id" | passed |
| student directory (Req 6-9) Req 9: one student answers 404 (not 500) for the id "6af98c0e6838e968c3857e0f" | passed |
| student directory (Req 6-9) Req 9: one student answers 404 for a user who is not a student | passed |
| student directory (Req 6-9) who may use the directory returns 403 to an advisor | passed |
| student directory (Req 6-9) who may use the directory returns 403 to a student | passed |
| student directory (Req 6-9) who may use the directory returns 401 without a token | passed |
| Req59 calculates semester and probation allowances without accepting browser limits | passed |
| Req62/74 creates and reloads an incomplete draft without preferences; no student/admin edit access | passed |
| Req83 accepts only Advisor server-verified courses/hours, rejects forged hours and probation | passed |
| Req87/91 wallet settlement adds courses atomically, then slots, review, processing and reopening use the actual schedule | passed |
| Req92 deferral activates actual draft courses immediately with one outstanding bill charge and no wallet debit | passed |
| Req91 rolls back wallet and entitlement when an offering becomes unpublished before settlement | passed |
| Req76 rejects timetable overlap and reserves the last seat once across two concurrent students | passed |
| Req95/102 retains a real refund history, restores wallet once and revokes the schedule addition | passed |
| Req95/102 cancels a deferred charge without wallet credit and removes it from the next bill | passed |
| Req87 rechecks the current draft instead of approving a stale request snapshot | passed |
| Req70/71 excludes completed, unmet-prerequisite, future-semester and unpublished courses | passed |
| Req63 requires mandatory courses first and Req79 reports missing mandatory courses | passed |
| Req91 verified gateway payment activates the real draft exactly once without wallet movement | passed |
| Req76/78 rejects overlap in different rooms and releases a reserved seat when the slot is removed | passed |
| Req83 grants more than three extra hours only with a verified accepted graduation plan, never above 34 | passed |
| main course-draft API and extra-hours settlement share one schedule and cannot remove a paid addition | passed |
| imports an existing main draft once while retaining its original record and prevents a second independent draft | passed |
| does not silently overwrite two pre-existing draft versions with different selections | passed |
| advising schedule draft requirements 62, 70, 71, 72 and 74 creates a draft even without preferences and can reopen it later | passed |
| advising schedule draft requirements 62, 70, 71, 72 and 74 shows the student preferences, filters eligible offerings, adds/removes a course and persists edits | passed |
| advising schedule draft requirements 62, 70, 71, 72 and 74 permits only advisors and coordinators to manage drafts | passed |
