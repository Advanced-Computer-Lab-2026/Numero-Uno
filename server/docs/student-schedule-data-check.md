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
