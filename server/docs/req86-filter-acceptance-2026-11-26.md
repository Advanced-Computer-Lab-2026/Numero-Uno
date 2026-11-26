# Req86 — filter acceptance and UI review

Verified 26 November 2026.

> As a Coordinator, I should be able to filter extra-hours requests by requesting Advisor, Coordinator decision, settlement option and settlement status.

Extra notes: none.

## Live API verification

Read-only authenticated HTTP requests against the running localhost API, compared by exact request IDs with an independently read database baseline of13requests (three existing requests and ten labelled synthetic Req86 fixtures). Invalid values and forbidden roles were tested as well. No request records changed. Synthetic historical settlement fixtures do not prove actual payment/refund workflows.

| Case | Result | Matching count / HTTP status |
| --- | --- | --- |
| advisor: Dr. Nadia Farouk | PASS | 4 |
| advisor: Dr. Meriam | PASS | 0 |
| advisor: Dr. Salma Adel | PASS | 4 |
| advisor: Dr. Omar Hegazy | PASS | 0 |
| advisor: Dr. Heba Samir | PASS | 5 |
| decision: Pending | PASS | 4 |
| decision: Approved | PASS | 7 |
| decision: Rejected | PASS | 1 |
| decision: Withdrawn | PASS | 1 |
| settlementOption: None | PASS | 7 |
| settlementOption: Pay Now | PASS | 5 |
| settlementOption: Next Installment | PASS | 1 |
| settlementStatus: Not Applicable | PASS | 6 |
| settlementStatus: Awaiting Payment Choice | PASS | 1 |
| settlementStatus: Awaiting Payment | PASS | 1 |
| settlementStatus: Paid | PASS | 1 |
| settlementStatus: Deferred to Next Installment | PASS | 1 |
| settlementStatus: Failed | PASS | 1 |
| settlementStatus: Cancelled | PASS | 1 |
| settlementStatus: Refunded | PASS | 1 |
| Combined/reset 1 | PASS | 1 |
| Combined/reset 2 | PASS | 0 |
| Combined/reset 3 | PASS | 0 |
| Combined/reset 4 | PASS | 1 |
| Combined/reset 5 | PASS | 0 |
| Combined/reset 6 | PASS | 1 |
| Combined/reset 7 | PASS | 13 |
| Reject invalid {"decision":"Other"} | PASS | 400 |
| Reject invalid {"settlementOption":"Other"} | PASS | 400 |
| Reject invalid {"settlementStatus":"Other"} | PASS | 400 |
| Reject invalid {"advisor":"invalid-id"} | PASS | 400 |
| Forbidden role administrator | PASS | 403 |
| Forbidden role normal_student | PASS | 403 |
| Advisor remains scoped despite Coordinator filters | PASS | 5 |
| Student remains scoped despite Coordinator filters | PASS | 1 |

Result: **35/35 live API cases passed**. Each requesting Advisor, all four decisions, all three settlement options and all eight settlement statuses covered. Combined filters include a positive four-way intersection, no-match intersections, exact student-ID intersection and full reset. Advisor/Student ownership scope remains enforced; Administrator and Normal Student are forbidden.

## UI and interaction evidence

- User previously confirmed Advisor Heba, Pending/Approved/Rejected, None/Pay Now/Next Installment, and Paid/Failed status combinations against varied fixtures.
- Live browser confirmed Refunded alone returns fixture08 with PayNow/Approved. Staging Failed then Escape preserves Refunded and its row.
- Escape initially lost keyboard focus. Fixed opener restoration and verified that focus returns to More filters; regression assertion added.
- Effective389px phone layout: drawer fits horizontally, body scrolls and footer actions remain visible; decision choices use two columns. Viewport override restored after testing.
- Existing extra-hours UI suite extended to cover staged-filter cancellation, removing a single chip without clearing other filters and resetting all filters. **29/29passed**.
- The existing combined-query test now operates the real decision/Advisor/option/status radio controls.
- ESLint and production build pass. Existing bundle-size advisory and non-failing jsdom scrollTo notices remain.

## Presentation changes

Grouped selectable filter choices, scrollable drawer with stable action footer, removable applied-filter chips and accessible filter labels. Frequent decision choices remain visible. Settlement option/status are grouped in each row; long status badges wrap, IDs remain on one line and numeric/date/action columns align. Search remains one primary action. UI assessed against the TA workshop and Campus design tokens.

Req86 complete. No settlement, charge, academic-history or role-permission changes are part of this PR. Raw runtime evidence and test-fixture ownership manifests remain excluded local acceptance files. Req87 starts with fresh real decision transitions, not assumed success from these seeded status snapshots.
