# Req 92 deferred settlement acceptance - 27 November 2026

## Requirement and notes

The advising student confirms adding the approved extra-hours amount to the next university installment. Confirmation creates an outstanding charge linked to that installment and immediately activates approved hours and courses. It must not also charge the wallet or gateway.

## Manual workflow evidence

Dina completed an actual approved-request confirmation: EGP 1,600, Next Installment, Deferred to Next Installment. The owned future installment is MANUAL-DINA-NEXT-2027. Previous independent verification found one Outstanding charge, one active two-hour entitlement and Physics III practical added once to the actual 34-hour draft. No wallet transaction or gateway checkout was created. This was not a seeded deferred status.

The user also observed a missing-installment refusal with the confirmation retained. Existing cancellation regression proves Cancel sends no settlement action.

## Additional automated checks

New regression cases reject paid, overdue and another student's installments; inject failures at charge, entitlement, draft activation and final request save; verify atomic rollback, unchanged history and no wallet debit; race two confirmations and require one winner; refuse staff confirmation and recheck probation after approval. The UI regression retains the missing-installment error inside the confirmation without displaying a successful confirmation document.

Existing tests cover earliest upcoming installment selection, combined allowance, concurrent separate requests, outstanding charge totals in the bill and no duplicate billing of wallet-paid requests. GitHub CI uses a disposable database. Exact final test counts are on the pull request.

## UI review

The supplied deferred result clearly labels Outstanding and explicitly says it is not a paid receipt. Confirmation communicates immediate activation and the deferred financial obligation before submission. No further layout change was necessary for this requirement.
