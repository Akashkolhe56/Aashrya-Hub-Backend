# Testing Strategy & Verification Results

## 1. Automated Backend Suites (`backend/tests/`)

Run with `npm test` inside `backend/`:

- `unitCalculations.test.ts`: Integer paise conversions, electricity meter math & reverse-reading guards, itemized bill calculations & discount bounds, joining-date billing cycles & Feb 28/29 clamping.
- `foundation.test.ts`: Health checks, OpenAPI specification, pagination metadata, error formatting.
- `auth.test.ts`: Email/phone registration, OTP cooldown & attempt limits, Argon2id hashing, web HTTP-only cookies + CSRF, mobile Bearer JWT refresh rotation, brute-force lockout, private Super Admin isolation.
- `properties.test.ts`: Residential, Commercial, and Divisible Warehouse properties + units, warehouse area cap enforcement, cross-owner isolation.
- `tenancy.test.ts`: Invitation preview/join, Owner approval & invitation rotation, rent revisions, lease renewals, move-out settlement, historical tenancy preservation, warehouse non-overlapping date/area constraints.
- `billing.test.ts`: Electricity meters, reading corrections & audit trail, draft/edit/publish bills, bulk monthly generation, partial & offline payments, overpayment blocking, PDF generation.
- `subscriptions.test.ts`: Plans, eligibility, pending/failed non-activation, BASIC 5-unit limit enforcement, upgrades/downgrades, non-destructive expiry sweeps.
- `payments.test.ts`: Cashfree Easy Split & Razorpay Route HMAC webhook verification, Flow B settlement setup, masked bank details, UPI Intent/QR checkout, webhook idempotency & amount tampering checks, refunds.
- `documentsDeposits.test.ts`: Magic-byte validation, private signed URLs & access logs, security deposit liability separation, statement PDFs.
- `notificationsMaintenance.test.ts`: Deduplicated reminder sweeps respecting partial payments & full payment stop rules, maintenance tickets, scoped Owner–Tenant messaging.
- `expensesReports.test.ts`: Expense tracking, financial reports excluding deposits from revenue, CSV & PDF exports, Super Admin platform reports.
- `aiAndAdmin.test.ts`: Permission-scoped AI queries, draft human approval workflow, Super Admin owner suspension/restoration, settings, support queue, audit logs.
- `synchronization.test.ts`: Concurrent Web (cookies + CSRF) + Mobile (Bearer) sessions sharing state and user-scoped SSE `/api/v1/sync/stream` isolation.
- `securityAudit.test.ts`: Cross-Owner/Cross-Tenant resource matrix, JWT tampering, CSRF enforcement, signed document link tampering, SQL injection defense.

## 2. Web & Mobile Verification

- **Web (`web/`)**: `npm run typecheck`, `npm test` (`tests/frontend.test.mjs`), `npm run build` (`next build`).
- **Mobile (`mobile/`)**: `flutter analyze` and `flutter test` (`mobile/test/app_models_and_theme_test.dart`) once Flutter SDK >= 3.24 is installed locally; static Dart import graph verified across 21 Dart files.

## 3. Measured 50-Concurrent-User Load Benchmark (`backend/scripts/loadTest50.mjs`)

Executed via `npm run test:load` against an isolated Express HTTP server and local file libSQL database (25 concurrent Owners + 25 concurrent Tenants = 50 concurrent virtual users):

- **Total Requests Executed**: `400`
- **Failed Requests**: `0` (`0%` failure rate)
- **Total Duration**: `3,847 ms`
- **Measured Throughput**: `104 req/s`
- **Latency Distribution**: `p50 = 243.3 ms`, `p95 = 434.3 ms`, `max = 546.8 ms`

> Note: These benchmarks reflect local single-instance Express + local SQLite/libSQL execution. Re-run staging load tests against remote Turso Cloud and cloud hosting before production scaling toward 1,000+ users.
