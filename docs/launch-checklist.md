# Real-World Launch Checklist & External Onboarding Gate (Milestone 19)

Complete every item below before enabling live customer traffic or setting `PAYMENT_DEMO_MODE=false`.

---

## 1. Required External Accounts & Credentials (Stop-Gate for Live Cutover)

Per project requirements, paid and regulated providers are **not** activated without explicit provider approval and real credentials:

| Integration | Why Required | Action Required Before Launch | Required Env Vars |
|---|---|---|---|
| **Payment Gateway (Cashfree Easy Split or Razorpay Route)** | Route Flow A subscriptions to Aashrya Hub and Flow B rent settlements to verified Owner bank/vendor accounts | Submit platform business KYC, declare rental marketplace split-settlement model, get live production keys + webhook signing secrets | `PAYMENT_SUBSCRIPTION_PROVIDER`, `PAYMENT_RENT_PROVIDER`, `PAYMENT_DEMO_MODE=false`, gateway keys & webhook secrets |
| **Private Object Storage (Cloudflare R2 or AWS S3)** | Store Tenant Aadhaar/PAN KYC, rental agreements, and maintenance photos privately via short-lived signed URLs | Create private bucket with zero public policy; restrict CORS to production domain | `STORAGE_PROVIDER`, `STORAGE_BUCKET`, `STORAGE_ENDPOINT`, `STORAGE_ACCESS_KEY_ID`, `STORAGE_SECRET_ACCESS_KEY` |
| **SMS / OTP Provider (e.g. MSG91 / Twilio)** | Deliver real phone verification & password reset OTPs in India | Complete DLT sender ID & OTP template registration | `SMS_PROVIDER` + provider API credentials |
| **Email Provider (e.g. Resend / AWS SES)** | Deliver bill alerts, receipts, and email OTPs | Verify SPF, DKIM, and DMARC records on sending domain | `EMAIL_PROVIDER` + SMTP/API credentials |
| **WhatsApp Business Cloud API** | Send approved rent reminder templates | Complete Meta Business verification & approve utility reminder templates | `WHATSAPP_PROVIDER` + Meta token/phone ID |
| **Firebase Cloud Messaging (FCM / APNs)** | Mobile push notifications on Android & iOS | Upload APNs auth key to Firebase; place `google-services.json` and `GoogleService-Info.plist` locally in `mobile/` | `ENABLE_FCM=true` (mobile build define) |
| **Error Monitoring (Sentry)** | Track backend/web/mobile exceptions in production | Create Sentry projects and verify alerts | `SENTRY_DSN` |

---

## 2. Legal, Tax & Regulatory Review Gate

- Obtain qualified Indian legal, payment aggregator, and tax/GST review covering:
  - Marketplace split-settlement compliance for Owner rent routing (`Flow B`).
  - Digital Personal Data Protection (DPDP) Act consent & retention controls for Aadhaar/PAN identity documents.
  - Platform subscription GST invoicing (`subscription_invoices`).

---

## 3. Technical Pre-Launch Verification Sequence

1. **Run Automated Production Config Guard (`backend/`)**:
   ```bash
   cd backend
   npm run check:prod
   ```
   Confirm exit code `0` and `ok: true`.
2. **Database Readiness**:
   - Confirm production Turso migrations (`npm run migrate` & `npm run health` in `database/`).
   - Verify Turso point-in-time recovery (PITR) is active and `npm run restore:verify` passed cleanly.
3. **Gateway Live Smoke Test (Staging / Live Controlled ₹1–₹10 Check)**:
   - Onboard one verified Owner settlement vendor account in the live gateway dashboard and confirm `onboardingStatus` transitions cleanly via signed webhook.
   - Complete one controlled ₹10 subscription checkout (Flow A) and confirm invoice + plan activation ONLY after verified webhook delivery.
   - Complete one controlled Tenant rent order (Flow B) via Android UPI Intent and Web dynamic QR, confirm webhook signature verification, partial balance math, receipt PDF, and Owner settlement record.
4. **Security & Monitoring Sign-Off**:
   - Confirm `SUPER_ADMIN_ALLOWED_IPS` restricts `/api/v1/admin/auth/login` if using static admin VPN IPs.
   - Confirm TLS certificates active on `aashryahub.in` and `api.aashryahub.in`.
   - Confirm uptime monitor polling `GET https://api.aashryahub.in/api/v1/health/ready` (`200 OK`) and alerting configured for `5xx` spikes or webhook signature failures.
5. **Mobile Store Submissions**:
   - Publish signed Android `.aab` to Google Play Console (with Data Safety & Financial Features declarations).
   - Submit signed iOS `.ipa` to App Store Connect (with Privacy Nutrition Label & KYC camera/photo usage descriptions).
