# Aashrya Hub

**Aashrya Hub** is a production-oriented property rental and portfolio management platform built for property Owners managing **Residential**, **Commercial**, and **Warehouse / Industrial** spaces from a single account, paired with a dedicated **Tenant portal**, **Owner-specific rent collection**, **Owner platform subscriptions**, **private Super Admin console**, and an **AI property assistant**.

## Architecture Overview

Aashrya Hub uses a monorepo with four independent technical domains and shared documentation:

| Folder | Stack | Role |
|---|---|---|
| [`web/`](./web/README.md) | Next.js (App Router), React, TypeScript, Tailwind CSS, shadcn/ui, Motion, React Bits, TanStack Query, React Hook Form, Zod, Recharts | Responsive SaaS web application (Marketing, Owner Dashboard, Tenant Portal, Private Super Admin) |
| [`mobile/`](./mobile/README.md) | Flutter, Dart, Material 3, Riverpod, GoRouter, Dio, Freezed, Secure Storage, FCM | Native Android & iOS application (Owner & Tenant experiences) |
| [`backend/`](./backend/README.md) | Node.js LTS, Express.js, TypeScript, Zod, OpenAPI | Single authoritative REST API, billing/financial engine, RBAC, webhooks, background jobs, AI tools |
| [`database/`](./database/README.md) | Turso / libSQL (SQLite dialect) | Normalized relational schema, SQL migrations, indexes, seeds, query helpers |
| [`docs/`](./docs/architecture.md) | Markdown | System architecture, DB design, API docs, payment flows, security, deployment, testing, user guide |

### Core Architectural Rules

1. **Separate Frontends, Shared Backend**: `web/` and `mobile/` are independent applications communicating exclusively over the versioned REST API (`/api/v1/...`) exposed by `backend/`.
2. **Single Source of Truth**: Neither `web/` nor `mobile/` connects directly to Turso. All financial calculations (integer paise), tenancy validations, subscription limits, and authorization checks run on `backend/`.
3. **Strict Payment Isolation**:
   - **Flow A (Owner Subscriptions)**: Owner -> Gateway -> Aashrya Hub merchant account.
   - **Flow B (Tenant Rent)**: Tenant -> Gateway -> Specific Owner's verified merchant/vendor settlement account.
4. **Private Storage & Zero Public Secrets**: Identity documents (Aadhaar/PAN), agreements, and receipts live in private S3-compatible object storage accessed via short-lived backend-authorized signed URLs.

## Prerequisites & Local Environment

| Tool | Required Version | Purpose |
|---|---|---|
| Node.js | 22+ LTS (verified: `v24.13.0`) | `backend/`, `web/`, and Taste Skill verification scripts |
| npm | 10+ (verified: `11.6.2`) | Package management for `backend/` and `web/` |
| Git | 2.40+ (verified: `2.52.0`) | Version control |
| Flutter SDK | 3.24+ (Stable) | `mobile/` native Android & iOS builds *(install before Milestone 15)* |
| Android Studio / Xcode | Latest stable | Android emulator/signing & iOS builds *(install before Milestone 15)* |
| Turso CLI | Latest | Provisioning/managing Turso databases *(install before Milestone 2; local `file:` libSQL works without cloud CLI)* |
| Chrome / Edge | Installed | Headless browser verification for Taste Skill checks |

## Quick Start (Environment Templates)

1. Copy `.env.example` to `.env` inside `backend/`, `web/`, `database/`, and `mobile/` as you progress through milestones.
2. Never commit `.env` files, keystores, or service credentials.
3. Follow [docs/architecture.md](./docs/architecture.md) for the full design and milestone roadmap.

## Development Milestones

- [x] **Milestone 1**: Architecture, environment inspection, frontend resource inspection, monorepo layout, Git, READMEs, and `.env.example` templates
- [ ] **Milestone 2**: Database schema, Turso/libSQL connection, migrations, indexes, seeds
- [ ] **Milestone 3**: Backend foundation (Express, TypeScript, logging, error handling, OpenAPI)
- [ ] **Milestone 4–13**: Auth/RBAC, Properties, Tenancy, Billing, Subscriptions, Payment Gateway, Documents/Deposits, Notifications/Maintenance, Expenses/Reports, AI Assistant
- [ ] **Milestone 14–16**: Web Frontend, Flutter Mobile App, Cross-Platform Synchronization
- [ ] **Milestone 17–19**: Testing/Security, Staging/Production Deployment, Live Launch
