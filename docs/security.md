# Aashrya Hub — Security & Privacy Architecture

## 1. Password & Token Security (Milestone 4)

- **Password Hashing**: Argon2id (`memoryCost: 19456`, `timeCost: 2`, `parallelism: 1`) via `argon2`. Development seed `scrypt$` hashes are transparently upgraded to Argon2id upon successful login.
- **Access Tokens**: Short-lived HMAC-SHA256 JWT (`900s` default) signed via `jose`, validated against both signature/expiry AND the `sessions` table (`revoked_at IS NULL` and `users.status = 'ACTIVE'`) on every authenticated request so revocation takes effect immediately.
- **Refresh Tokens**: 48-byte cryptographically random opaque tokens stored only as SHA-256 digests in `sessions.refresh_token_hash`, with mandatory token rotation on `/api/v1/auth/refresh`.
- **Web vs. Mobile**:
  - **Web**: `ah_access_token` and `ah_refresh_token` stored in `httpOnly`, `SameSite`, `Secure` (prod) cookies, protected by double-submit `X-CSRF-Token` validation on state-changing routes.
  - **Mobile (Flutter)**: Bearer JWT + opaque refresh token returned for `flutter_secure_storage`.

## 2. OTP, Brute-Force & Account Recovery

- 6-digit numeric OTPs generated via `crypto.randomInt`, stored only as HMAC-SHA256 digests (`OTP_SECRET`).
- Enforces `60s` resend cooldown, `600s` expiry, and `5`-attempt cap per OTP.
- Account login brute-force lockout triggered after `5` failed password attempts within `15` minutes (persisted via `audit_logs`).
- Password reset revokes all active sessions across every device.

## 3. Role Separation & Private Super Admin

- Public registration strictly accepts `'OWNER'` or `'TENANT'` and rejects `'SUPER_ADMIN'`.
- Public `/api/v1/auth/login` denies `SUPER_ADMIN` accounts (`403 USE_ADMIN_PORTAL`).
- Super Admin authentication lives on `/api/v1/admin/auth/login` with optional `SUPER_ADMIN_ALLOWED_IPS` allowlisting and mandatory audit logging on success and failure.

## 4. Data Isolation, Webhooks & Private Storage (Milestone 17 Audit)

- **Multi-Tenant Isolation**: Every query scopes properties, units, tenancies, bills, payments, deposits, maintenance, messages, expenses, reports, and SSE sync streams to `req.auth.userId` and tenancy ownership (`403`/`404` on cross-Owner or cross-Tenant requests).
- **Parameterized Queries**: All libSQL operations use bound parameter arrays (`?`), neutralizing SQL injection attempts verified by automated tests.
- **Private Document Vault**: Sensitive Tenant KYC and legal files reject spoofed MIME signatures via magic-byte inspection (`fileMagic.ts`), never use public buckets, and issue HMAC-signed expiring download links with audit trail logging (`document_access_logs`).
- **Webhook & Ledger Integrity**: Payment webhooks enforce raw-body HMAC signature verification, `payment_webhook_events` deduplication, integer-paise amount equality checks, and transactional bill reconciliation.
