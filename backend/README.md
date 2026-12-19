# Aashrya Hub — Backend API (`backend/`)

Authoritative Node.js + Express + TypeScript REST API server powering both `web/` and `mobile/`.

## Responsibilities

- Authentication (email/phone registration, OTP verification, Argon2id password hashing, sessions/refresh tokens, device revocation)
- Role-based authorization (`OWNER`, `TENANT`, private `SUPER_ADMIN`) and strict multi-tenant data isolation
- Unified property, room, commercial unit, and non-overlapping warehouse area management
- Tenancy lifecycle, invitations, move-in/move-out settlements, and immutable history
- Integer-paise billing engine, electricity meter calculation, partial payments, and deposit accounting
- Owner subscription lifecycle and limit enforcement
- Gateway-abstracted payment orchestration (Subscription Flow A vs. Owner Rent Settlement Flow B) and signed webhook verification
- Private document presigned URL orchestration
- Scheduled reminder jobs, notifications, maintenance, expenses, reports (PDF/CSV), and permission-scoped AI assistant tools
- OpenAPI / Swagger documentation at `/api/docs`

## Folder Layout

- `src/config/` — Validated environment configuration (`zod`)
- `src/middleware/` — Auth, RBAC, rate-limiting, request logging, error handler
- `src/modules/` — Domain modules (controllers, services, repositories)
- `src/routes/` — Versioned `/api/v1/*` route registration
- `src/services/` — Cross-cutting domain services (billing math, PDF generation, audit logs)
- `src/integrations/` — Provider adapters (Turso, R2/S3 storage, Payment Gateways, SMS/OTP, Email, WhatsApp, FCM, AI)
- `src/jobs/` — Background cron/scheduled workers (reminders, overdue sweeps, subscription expiry)
- `src/validators/` — Zod schemas for request/response validation
- `src/utils/` — Money (paise), date/cycle helpers, crypto helpers
- `src/types/` — Domain and Express request type augmentations
- `tests/` — Unit, integration, and security isolation tests

## Environment Variables

Copy `.env.example` to `.env` before starting the backend (setup in Milestone 3).
