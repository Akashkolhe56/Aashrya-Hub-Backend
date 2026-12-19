# Aashrya Hub — Database (`database/`)

Normalized relational database schema, SQL migrations, seed datasets, query helpers, and verification scripts for **Turso / libSQL**.

## Rules

- Relational normalized tables with foreign keys, unique constraints, and owner-scoped indexes
- All monetary columns stored as **integer paise** alongside explicit `currency` (`INR`)
- All timestamps stored in **UTC ISO-8601**
- Immutable financial & tenancy history (never delete records on subscription expiry or tenant move-out)
- Every schema change goes through numbered SQL migrations in `migrations/`

## Folder Layout

- `schema/` — Canonical reference SQL schema definitions
- `migrations/` — Ordered forward SQL migration files
- `seeds/` — Safe development/demo seed scripts (clearly separated from production)
- `queries/` — Reusable prepared-statement SQL query definitions
- `scripts/` — Migration runner, seed runner, and connection verification scripts

## Environment Variables

Copy `.env.example` to `.env` before running migrations (setup in Milestone 2).
