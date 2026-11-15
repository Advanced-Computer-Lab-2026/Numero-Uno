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
