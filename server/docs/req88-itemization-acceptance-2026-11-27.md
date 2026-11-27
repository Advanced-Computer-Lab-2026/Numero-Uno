# Req88 — approved student itemization

> As an Advising Student, I should be able to view a Coordinator-approved extra-hours request with its courses, credit hours, price per hour, subtotals and total cost.

Extra notes: none.

Live read-only checks use Mazen's actual approved request: CSEN703,4hours,new-course rate EGP800,subtotal/total EGP3200. Repeat reads preserve values; other students are denied, unapproved request prices remain hidden, and Normal Student/Administrator access is forbidden. Raw local results are preserved in the excluded acceptance evidence folder.

Dedicated backend regression verifies owner-only approved itemization with repeated/new lines (1x1000 +2x800 =2600), no settlement side effects and cross-student denial. Dedicated UI regression verifies every required column, course, rate/subtotal/total, and absence of Coordinator decision controls. Existing tests cover Pending/Rejected/Withdrawn price hiding and status/history access.

GitHub's extra-hours regression workflow validates this branch against a disposable test database, focused frontend suites, lint and build. Consult the PR check for the final CI result. No production behavior change was necessary for this requirement; tests document and guard existing behavior.
