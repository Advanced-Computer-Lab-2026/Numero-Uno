# Req 91 payment acceptance - 27 November 2026

Wallet requires sufficient balance; sandbox gateway must not collect card credentials in the app. Activate hours and courses only after verified payment.

## Actual workflows and independent verification

Mazen: insufficient wallet balance refused, then actual EGP 3,200 wallet payment. Verified one debit, zero balance, one paid charge, one active four-hour entitlement and 31-hour draft.

Yassin: fresh advisor submission, coordinator approval and Pay Now choice, followed by user-completed Stripe hosted checkout. Independent provider read confirmed sandbox mode, paid status, EGP currency, 320000 minor units and matching request/student metadata. Verified one Gateway charge, no wallet debit, one active four-hour entitlement and one course addition in the 31-hour draft.

Repeated wallet payment and gateway confirmation returned 409; another student received 404. Rejected calls left the request unchanged. Stored request, charge and entitlement inspection found no card number, CVC or gateway-password fields or test-card value. This is a scoped inspection, not a claim about unrelated storage. An initial local fetch failure was followed by a successful complete verification rerun.

## Regression checks

Gateway regression injects forbidden credential fields and verifies they are not forwarded. UI checks hosted handoff with no credential inputs. Checkout link adopts the primary button; app explains Stripe handles card details and removes the public card example.

CI includes payment/draft integration, gateway boundary, frontend tests, lint and build with a disposable database. Final results are recorded in the PR. No paid status was seeded for these live payment workflows.
