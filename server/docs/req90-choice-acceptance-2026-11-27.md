# Req90 — explicit settlement choice

> As an Advising Student, I should be able to choose to pay an approved extra-hours request now or add its amount to my next university installment.
>
> The request remains Awaiting Payment Choice until one option is confirmed.

Manual and independent live checks,27November2026:

- Mazen opened/cancelled installment confirmation: remained None/AwaitingPaymentChoice. Attempting installment confirmation with no future installment failed clearly with zero charge/activation (verified independently).
- Mazen explicitly confirmed PayNow: PayNow/AwaitingPayment, methods displayed and history recorded. Independent database checks: no charge or active entitlement; payment not performed.
- Separate actual approved Dina request: explicit NextInstallment confirmation succeeded after preparing an owned future test installment. Exactly one Outstanding EGP1600 charge linked to MANUAL-DINA-NEXT-2027. Two hours and PHYSp301 activated in the real draft; draft total34. No wallet transactions and no gateway session.
- Duplicate deferral, switching after deferral and another student's confirmation were refused. Request/history unchanged by rejected calls, charge count still one.

No seeded settlement status was treated as proof of confirmation. These were real request transitions through localhost. Raw evidence and owned test-installment manifest remain excluded locally.

Regression adds explicit read-versus-confirmation/locked-choice checks and UI cancellation coverage. Existing suites cover both choices, permissions, unavailable installment, concurrency and no premature payment activation. CI uses disposable MongoDB; its check on the PR is the final validation result. No production code change was necessary for Req90.
