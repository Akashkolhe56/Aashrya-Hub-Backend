# Aashrya Hub — Backend API & Centralized Database

Authoritative Node.js + Express + TypeScript REST API (`backend/`) and centralized Turso / libSQL schema & migration engine (`database/`) powering both:

- **Aashrya-Hub-Web** (`https://github.com/Akashkolhe56/Aashrya-Hub-Web`)
- **Aashrya-Hub-Mobile** (`https://github.com/Akashkolhe56/Aashrya-Hub-Mobile`)

## Folder Layout

- `backend/` — Express REST API, JWT/Cookie+CSRF auth, property/unit engine, billing & PDF exports, Flow A & B payment adapters, deposits, maintenance, messaging, AI assistant, and Super Admin console APIs
- `database/` — Normalized SQL migrations, schema snapshot, seeds, backup/restore verification, and Turso health tools
- `docs/` — Architecture, API documentation, payment flows, security, testing, deployment, and launch checklists
- `render.yaml` — Node hosting blueprint (`rootDir: backend`)

## Local Verification Commands

```bash
cd database
cp .env.example .env
npm ci
npm run verify

cd ../backend
cp .env.example .env
npm ci
npm run typecheck
npm run build
npm test
npm run test:load
```

See `docs/deployment.md` and `docs/launch-checklist.md` before deploying to staging or production.
