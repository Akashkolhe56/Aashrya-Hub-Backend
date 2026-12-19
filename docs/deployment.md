# Deployment & Operations Runbook

Covers staging and production deployment for **Aashrya Hub** across `database/`, `backend/`, `web/`, and `mobile/`.

---

## 1. Environments Overview

| Component | Staging | Production | Hosting / Provider |
|---|---|---|---|
| Web (`web/`) | `https://staging.aashryahub.in` | `https://aashryahub.in` | Vercel (Next.js App Router, [`web/vercel.json`](../web/vercel.json)) |
| Backend (`backend/`) | `https://staging-api.aashryahub.in` | `https://api.aashryahub.in` | Render / Docker Node 22 LTS ([`render.yaml`](../render.yaml), [`backend/Dockerfile`](../backend/Dockerfile)) |
| Database (`database/`) | Turso Staging DB | Turso Production DB | Turso Cloud (`aws-ap-south-1` Mumbai recommended) |
| Object Storage | Private Bucket (`staging`) | Private Bucket (`production`) | Cloudflare R2 or AWS S3 (`ap-south-1`) |
| Mobile (`mobile/`) | Firebase App Distribution / TestFlight | Google Play Store & Apple App Store | Native Flutter Android & iOS |

---

## 2. Database (`database/`) — Turso Production & Backups

1. Provision staging and production databases in Turso Cloud:
   ```bash
   turso db create aashrya-hub-prod --location bom
   turso db tokens create aashrya-hub-prod
   ```
2. Set `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` in `database/.env` or CI secrets, then run migrations:
   ```bash
   cd database
   npm ci
   npm run migrate
   npm run health
   ```
3. **Backup & Restoration Strategy**:
   - **Platform Snapshots**: Enable Turso point-in-time recovery (PITR) on production Turso organizations.
   - **Logical Verification Backups**: Run `npm run backup` inside `database/` to export a table-verified snapshot to `database/.backups/` (gitignored), and run `npm run restore:verify` to validate clean schema re-hydration, foreign-key integrity (`PRAGMA foreign_key_check`), and row count parity.

---

## 3. Private Cloud Object Storage (Cloudflare R2 / AWS S3)

- Create a **private** bucket (zero public ACLs or public bucket policies).
- Configure `STORAGE_PROVIDER=r2` (or `s3`), `STORAGE_BUCKET`, `STORAGE_REGION`, `STORAGE_ENDPOINT`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY`, `STORAGE_SIGNED_URL_TTL_SECONDS=300`, and `MAX_UPLOAD_BYTES=10485760`.
- Restrict bucket CORS strictly to `https://aashryahub.in` / `https://staging.aashryahub.in` and verify short-lived signed URLs from `/api/v1/documents/:id/download-url`.

---

## 4. Backend API (`backend/`)

### Option A: Render Blueprint (`render.yaml`)
- Connect the Git repository to Render using [`render.yaml`](../render.yaml).
- Health check endpoint: `GET /api/v1/health/ready` (returns `200` when Turso ping succeeds, `503` otherwise).
- Background jobs (`startBackgroundJobs` in [`server.ts`](../backend/src/server.ts)) run automatically in `production` / `staging` for overdue bill sweeps, subscription expiry sweeps, and automated reminder evaluation.

### Option B: Docker Container (`backend/Dockerfile`)
```bash
docker build -f backend/Dockerfile -t aashrya-hub-api:latest .
docker run -p 4000:4000 --env-file backend/.env.production aashrya-hub-api:latest
```

### Required Production Backend Secrets
- Strong unique `>= 32`-char secrets for `ACCESS_TOKEN_SECRET`, `REFRESH_TOKEN_SECRET`, `CSRF_SECRET`, `OTP_SECRET`.
- `NODE_ENV=production`, `TRUST_PROXY=true` (behind TLS proxy), `COOKIE_SECURE=true`, `COOKIE_SAME_SITE=lax`, `COOKIE_DOMAIN=.aashryahub.in`.
- `ALLOWED_ORIGINS=https://aashryahub.in` and `WEB_APP_URL=https://aashryahub.in`.
- Optional admin hardening: `SUPER_ADMIN_ALLOWED_IPS` (comma-separated office/VPN CIDR/IPs).
- Monitoring: `SENTRY_DSN` + structured Pino JSON logs (`LOG_LEVEL=info`).

---

## 5. Web Application (`web/`) on Vercel

1. Connect `web/` as the Vercel project root directory (using [`web/vercel.json`](../web/vercel.json)).
2. Configure environment variables in Vercel Project Settings:
   - Staging: `NEXT_PUBLIC_API_BASE_URL=https://staging-api.aashryahub.in/api/v1`
   - Production: `NEXT_PUBLIC_API_BASE_URL=https://api.aashryahub.in/api/v1`
3. Attach custom apex domain `aashryahub.in` (`web/`) and API subdomain `api.aashryahub.in` (`backend/`) over HTTPS so HTTP-only cookies and `X-CSRF-Token` double-submit validation operate on the same apex domain.

---

## 6. Mobile Application (`mobile/`) — Play Store & App Store

1. **Android (`mobile/android/`)**:
   - Configure release keystore (`*.jks` + `mobile/android/key.properties`, both gitignored).
   - Add Firebase `google-services.json` when activating FCM (`ENABLE_FCM=true`).
   - Build signed App Bundle:
     ```bash
     cd mobile
     flutter build appbundle --release --dart-define-from-file=env.prod.json
     ```
2. **iOS (`mobile/ios/`)**:
   - Set real `PRODUCT_BUNDLE_IDENTIFIER` (e.g. `in.aashryahub.app`) and Apple Team signing in Xcode.
   - Add `GoogleService-Info.plist` when activating APNs/FCM.
   - Build release archive:
     ```bash
     flutter build ipa --release --dart-define-from-file=env.prod.json
     ```

---

## 7. CI/CD Automation

[`ci.yml`](../.github/workflows/ci.yml) validates database migrations, backend typecheck/build/tests/load-test, Next.js build/tests, and Flutter analysis/tests on every push and pull request.
