# Req 96 withdrawal acceptance - 27 November 2026

Requirement: the requesting Advisor can withdraw an extra-hours request before Coordinator approval. Approved, rejected, paid and deferred requests cannot be withdrawn; approved requests use cancellation/refund instead.

## Live workflow

Prepared Sami Hassan with a name-based email, owned draft and actual advisor-submitted Pending request. Did not seed Withdrawn. Signed in as Dr Heba Samir in the browser and clicked Withdraw request. UI showed Withdrawn and success feedback, removed the action and retained Submitted followed by exactly one Withdrawn history event.

Independent live checks: repeated owner withdrawal 409; unrelated Advisor 404; Student and Coordinator 403; attempted approval after withdrawal 409. Stored request unchanged by all refusals, no charge or entitlement. Tried withdrawal against Mazen's actual Paid and Dina's actual Deferred request as their requesting Advisors: both 409 with unchanged payment/history. Existing completed payments remain intact.

## Additional regressions

Race two withdrawals (one winner, one event); race approval against withdrawal (one final transition); verify permitted roles see Withdrawn; refuse settlement after withdrawal; exercise actual Paid/Deferred workflow refusal; reject forged ownership/status fields and unauthenticated access. Existing cases cover Approved and Rejected refusals. UI tests verify Advisor action and success/history update, hiding it for Student/Coordinator and after a decision.

CI includes the full payment/draft/gateway/retry/finance suites, frontend, lint and build. Live evidence is separate from isolated test fixtures. Final counts and merge are recorded in the PR.
