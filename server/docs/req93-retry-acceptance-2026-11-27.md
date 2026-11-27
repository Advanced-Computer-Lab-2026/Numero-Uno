# Req 93 retry acceptance - 27 November 2026

## Scope

The owning advising student retries a failed or cancelled sandbox gateway payment. Close the previous checkout before creating a new one, preserve attempt/history evidence, prevent duplicate charges and activate courses only after verified payment.

## Live Stripe sandbox and UI

A separate owned student, Nadim Hassan (name-based email), received a real advisor-submitted and coordinator-approved EGP 3,200 request. No failure or paid state was seeded. Created a real Stripe test checkout, expired it through the provider, then verified it through the application to reach Cancelled with no charge or activation.

In the browser as Nadim, opened the cancelled request and clicked Retry gateway payment. The UI returned to Awaiting Payment, displayed a fresh secure checkout link and retained the cancellation followed by retry in history. The UI communicated the amount and no activation before payment.

Additional live assertions verify distinct old/new provider sessions, expired old checkout, unchanged EGP amount and matching ownership metadata, retained attempt, no wallet debit, no charge or course addition, and duplicate/other-student/staff refusals. The temporary new checkout is expired after inspection; no test payment was made for Nadim.

## Complementary automated evidence

The provider is mocked only in isolated integration tests: Failed and Cancelled retries, closure failure, provider unavailable, late success recovery (including expiry race), retry checkout creation failure, permissions and simultaneous retries. Successful retried payment must settle once; already Paid and deferred-cancelled requests refuse retry.

Added ambiguous timeout wallet-lock coverage, unchanged terminal state on provider-read failure, and increasing retry attempt numbers across successive cancellations. Added UI error recovery coverage. CI now includes the dedicated retry/receipt suite alongside payment/draft and gateway boundary suites, frontend, lint and build.

Actual declined-card and late-success races are simulated provider responses in integration tests, not claimed as live Stripe payments. Live cancellation-to-new-checkout evidence and earlier Req91 actual Stripe success complement those checks.
