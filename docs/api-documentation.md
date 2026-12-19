# Aashrya Hub — Backend REST API Documentation (`/api/v1`)

## Base URLs & Interactive Docs

- **API Prefix**: `/api/v1`
- **Swagger UI**: `GET /api/docs`
- **OpenAPI 3.0.3 JSON**: `GET /api/docs.json`

## Authentication Modes

- **Web (`clientType: "web"`)**: Sets HTTP-only cookies `ah_access_token` and `ah_refresh_token` plus `ah_csrf_token`. State-changing cookie requests (`POST`, `PUT`, `PATCH`, `DELETE`) require header `X-CSRF-Token` matching `ah_csrf_token`.
- **Mobile (`clientType: "mobile"`)**: Returns `accessToken` (JWT) and `refreshToken` in JSON for platform secure storage; sends `Authorization: Bearer <accessToken>`.

## Standard Response Envelopes

### Success Response
```json
{
  "success": true,
  "data": {}
}
```

### Error Response
```json
{
  "success": false,
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Request validation failed",
    "details": [
      { "location": "body", "path": "amountPaise", "message": "Number must be greater than 0" }
    ],
    "requestId": "uuid"
  }
}
```

## Implemented Endpoints

### System (Milestone 3)
| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/health` | Public | Liveness probe |
| `GET` | `/api/v1/health/ready` | Public | Readiness probe verifying Turso/libSQL connectivity |
| `GET` | `/api/v1/meta` | Public | Non-sensitive API version & active integration provider modes |
| `GET` | `/api/docs` | Public | Interactive Swagger UI |
| `GET` | `/api/docs.json` | Public | OpenAPI 3.0.3 specification JSON |

### Authentication & Sessions (Milestone 4)
| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/v1/auth/register` | Public | Register `OWNER` or `TENANT` account (`PENDING_VERIFICATION`) and send OTP |
| `POST` | `/api/v1/auth/otp/send` | Public | Send/resend 6-digit OTP with 60s cooldown enforcement |
| `POST` | `/api/v1/auth/otp/verify` | Public | Verify OTP, activate account, and issue session on `REGISTER`/`LOGIN` |
| `POST` | `/api/v1/auth/login` | Public | Authenticate Owner or Tenant (rejects `SUPER_ADMIN`) |
| `POST` | `/api/v1/auth/refresh` | Public | Rotate opaque refresh token and issue fresh JWT access token |
| `POST` | `/api/v1/auth/forgot-password` | Public | Initiate `RESET_PASSWORD` OTP without leaking account existence |
| `POST` | `/api/v1/auth/reset-password` | Public | Verify OTP, update Argon2id password, revoke all active sessions |
| `POST` | `/api/v1/auth/logout` | Auth + CSRF | Revoke current session and clear cookies |
| `POST` | `/api/v1/auth/logout-all` | Auth + CSRF | Revoke all active sessions across all devices |
| `GET` | `/api/v1/auth/me` | Auth | Fetch authenticated user and role profile |
| `PATCH` | `/api/v1/auth/me/profile` | Auth (`OWNER`/`TENANT`) + CSRF | Update permitted profile fields |
| `GET` | `/api/v1/auth/sessions` | Auth | List active device sessions |
| `DELETE` | `/api/v1/auth/sessions/:sessionId` | Auth + CSRF | Revoke a specific device session |
| `POST` | `/api/v1/admin/auth/login` | Private Admin | Separate Super Admin login with optional IP allowlist & audit logging |
| `GET` | `/api/v1/admin/auth/me` | Auth (`SUPER_ADMIN`) | Fetch authenticated Super Admin profile |

### Unified Property & Unit Management (Milestone 5)
| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/properties/portfolio/overview` | Auth (`OWNER`) | Consolidated portfolio KPIs, upcoming expiries, and recent payments with filters |
| `GET` | `/api/v1/properties` | Auth (`OWNER`) | List properties (`RESIDENTIAL`, `COMMERCIAL`, `WAREHOUSE`) with pagination & filters |
| `POST` | `/api/v1/properties` | Auth (`OWNER`) + CSRF | Create Residential, Commercial, or Warehouse property with category details |
| `GET` | `/api/v1/properties/:propertyId` | Auth (`OWNER`) | Fetch Owner-scoped property detail |
| `GET` | `/api/v1/properties/:propertyId/dashboard` | Auth (`OWNER`) | Property-specific dashboard with unit cards and financial totals |
| `PATCH` | `/api/v1/properties/:propertyId` | Auth (`OWNER`) + CSRF | Update property or category details |
| `DELETE` | `/api/v1/properties/:propertyId` | Auth (`OWNER`) + CSRF | Archive property (blocked if active tenancies exist) |
| `POST` | `/api/v1/properties/:propertyId/facilities` | Auth (`OWNER`) + CSRF | Add warehouse facility |
| `DELETE` | `/api/v1/properties/:propertyId/facilities/:facilityId` | Auth (`OWNER`) + CSRF | Remove warehouse facility |
| `GET` | `/api/v1/units` | Auth (`OWNER`) | List rooms, commercial units, or warehouse units |
| `POST` | `/api/v1/units` | Auth (`OWNER`) + CSRF | Create unit, enforce warehouse capacity, and auto-generate initial invitation ID |
| `GET` | `/api/v1/units/:unitId` | Auth (`OWNER`) | Get unit detail and tenancy history |
| `PATCH` | `/api/v1/units/:unitId` | Auth (`OWNER`) + CSRF | Update unit details |
| `DELETE` | `/api/v1/units/:unitId` | Auth (`OWNER`) + CSRF | Archive unit (blocked if active tenancy exists) |

### Invitations & Tenancy Lifecycle (Milestone 6)
| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/invitations` | Auth (`OWNER`) | List unit invitations |
| `POST` | `/api/v1/invitations/rotate` | Auth (`OWNER`) + CSRF | Rotate unit invitation code |
| `POST` | `/api/v1/invitations/:invitationId/revoke` | Auth (`OWNER`) + CSRF | Revoke an invitation |
| `GET` | `/api/v1/invitations/preview/:invitationCode` | Auth (`TENANT`) | Preview unit terms & required docs by invitation code |
| `POST` | `/api/v1/invitations/join` | Auth (`TENANT`) + CSRF | Submit joining request (status `PENDING_APPROVAL`) |
| `GET` | `/api/v1/tenancies` | Auth (`OWNER`) | List Owner tenancies (active & historical) |
| `GET` | `/api/v1/tenancies/my` | Auth (`TENANT`) | List Tenant's own active & historical tenancies |
| `POST` | `/api/v1/tenancies/assign` | Auth (`OWNER`) + CSRF | Directly assign verified Tenant to a vacant unit |
| `GET` | `/api/v1/tenancies/:tenancyId` | Auth (`OWNER` or matching `TENANT`) | Get full tenancy detail, agreement, deposit, bills & payments |
| `POST` | `/api/v1/tenancies/:tenancyId/approve` | Auth (`OWNER`) + CSRF | Approve joining request inside transaction |
| `POST` | `/api/v1/tenancies/:tenancyId/reject` | Auth (`OWNER`) + CSRF | Reject joining request and issue fresh invitation code |
| `POST` | `/api/v1/tenancies/:tenancyId/rent-revision` | Auth (`OWNER`) + CSRF | Record rent revision |
| `POST` | `/api/v1/tenancies/:tenancyId/lease-renewal` | Auth (`OWNER`) + CSRF | Renew lease agreement |
| `POST` | `/api/v1/tenancies/:tenancyId/move-out` | Auth (`OWNER`) + CSRF | Finalize move-out settlement, preserve history & rotate invitation |

### Billing, Electricity & Offline/Partial Payments (Milestone 7)
| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/bills/meters` | Auth (`OWNER`) | List electricity meters |
| `POST` | `/api/v1/bills/meters` | Auth (`OWNER`) + CSRF | Create electricity meter for a unit |
| `GET` | `/api/v1/bills/meters/:meterId/readings` | Auth (`OWNER`) | List readings & corrections |
| `POST` | `/api/v1/bills/meters/:meterId/readings` | Auth (`OWNER`) + CSRF | Record reading & calculate charge in paise |
| `POST` | `/api/v1/bills/meters/:meterId/readings/:readingId/correct` | Auth (`OWNER`) + CSRF | Record audited meter correction |
| `GET` | `/api/v1/bills` | Auth (`OWNER`) | List Owner bills |
| `GET` | `/api/v1/bills/my` | Auth (`TENANT`) | List Tenant's published/paid/overdue bills (`DRAFT` hidden) |
| `POST` | `/api/v1/bills` | Auth (`OWNER`) + CSRF | Generate individual bill |
| `POST` | `/api/v1/bills/bulk-generate` | Auth (`OWNER`) + CSRF | Bulk generate monthly bills anchored to joining dates |
| `POST` | `/api/v1/bills/sweep-overdue` | Auth (`OWNER`) + CSRF | Transition past-due bills to `OVERDUE` |
| `GET` | `/api/v1/bills/:billId` | Auth (`OWNER` or matching `TENANT`) | Get itemized bill & payment history |
| `PATCH` | `/api/v1/bills/:billId` | Auth (`OWNER`) + CSRF | Edit `DRAFT` bill |
| `POST` | `/api/v1/bills/:billId/approve-publish` | Auth (`OWNER`) + CSRF | Approve & publish `DRAFT` bill |
| `POST` | `/api/v1/bills/:billId/cancel` | Auth (`OWNER`) + CSRF | Cancel unpaid bill |
| `POST` | `/api/v1/bills/:billId/offline-payments` | Auth (`TENANT`) + CSRF | Report offline payment (`PENDING_VERIFICATION`) |
| `POST` | `/api/v1/bills/:billId/record-offline-payment` | Auth (`OWNER`) + CSRF | Record direct Owner-confirmed offline payment |
| `POST` | `/api/v1/bills/payments/:paymentId/verify` | Auth (`OWNER`) + CSRF | Approve or reject Tenant offline payment report |
| `GET` | `/api/v1/bills/:billId/pdf` | Auth (`OWNER` or matching `TENANT`) | Download bill PDF |
| `GET` | `/api/v1/bills/payments/:paymentId/receipt/pdf` | Auth (`OWNER` or matching `TENANT`) | Download confirmed payment receipt PDF |

### Owner Subscriptions (Flow A — Milestone 8)
| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/subscriptions/plans` | Public | List active visible subscription plans & durations |
| `GET` | `/api/v1/subscriptions/eligibility` | Auth (`OWNER`) | Compare current unit/property usage against plan eligibility |
| `GET` | `/api/v1/subscriptions/me` | Auth (`OWNER`) | Get Owner subscription, usage, orders, and invoices |
| `POST` | `/api/v1/subscriptions/checkout` | Auth (`OWNER`) + CSRF | Create Flow A subscription order (`NEW`, `RENEW`, `UPGRADE`, `DOWNGRADE`) |
| `POST` | `/api/v1/subscriptions/cancel` | Auth (`OWNER`) + CSRF | Cancel subscription without deleting customer data |
| `GET` | `/api/v1/admin/subscription-plans` | Auth (`SUPER_ADMIN`) | List all plans including hidden/inactive |
| `POST` | `/api/v1/admin/subscription-plans` | Auth (`SUPER_ADMIN`) + CSRF | Create configurable subscription plan |
| `PATCH` | `/api/v1/admin/subscription-plans/:planId` | Auth (`SUPER_ADMIN`) + CSRF | Update plan pricing, limits, durations, and features |
| `POST` | `/api/v1/admin/subscriptions/sweep-expiry` | Auth (`SUPER_ADMIN`) + CSRF | Transition overdue subscriptions to `RENEWAL_DUE` / `EXPIRED` |

### Owner Payment Collection & Flow B Rent Payments (Milestone 9)
| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/payment-collection/status` | Auth (`OWNER`) | Get Owner gateway onboarding, settlement status & masked bank info |
| `POST` | `/api/v1/payment-collection/setup` | Auth (`OWNER`) + CSRF | Configure bank/UPI settlement & vendor onboarding |
| `GET` | `/api/v1/payment-collection/settlements` | Auth (`OWNER`) | List Owner settlement ledger records |
| `PATCH` | `/api/v1/admin/gateway-accounts/:accountId/status` | Auth (`SUPER_ADMIN`) + CSRF | Super Admin review/update of Owner gateway status |
| `POST` | `/api/v1/payments/rent/orders` | Auth (`TENANT`) + CSRF | Create Flow B rent order (`UPI_INTENT`, `UPI_QR`, `CHECKOUT`) routed to Owner's approved account |
| `POST` | `/api/v1/payments/webhooks/:provider` | HMAC Signature | Verify signed webhook, enforce idempotency & amount checks, update ledger |
| `GET` | `/api/v1/payments` | Auth (`OWNER`) | List Owner rent payments |
| `GET` | `/api/v1/payments/my` | Auth (`TENANT`) | List Tenant rent payments |
| `POST` | `/api/v1/payments/:paymentId/refunds` | Auth (`OWNER`) + CSRF | Initiate full or partial gateway refund |
| `GET` | `/api/v1/admin/webhooks/events` | Auth (`SUPER_ADMIN`) | Inspect signed/failed webhook event logs |

### Documents & Security Deposits (Milestone 10)
| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/v1/documents/upload` | Auth + CSRF | Upload private document (`multipart/form-data` field `file`) with magic-byte checks |
| `GET` | `/api/v1/documents` | Auth | List documents authorized for the current user |
| `GET` | `/api/v1/documents/:documentId/download-url` | Auth | Issue short-lived signed URL and record access log |
| `GET` | `/api/v1/documents/signed/:token` | Signed Token | Stream private local-dev object before expiry |
| `GET` | `/api/v1/documents/:documentId/access-logs` | Auth (`OWNER` / `SUPER_ADMIN`) | View document access logs |
| `DELETE` | `/api/v1/documents/:documentId` | Auth + CSRF | Soft-delete document metadata and remove stored object |
| `GET` | `/api/v1/deposits` | Auth (`OWNER`) | List security deposit liabilities and aggregate net held liability |
| `GET` | `/api/v1/deposits/my` | Auth (`TENANT`) | View Tenant's security deposits (read-only) |
| `GET` | `/api/v1/deposits/:depositId` | Auth (`OWNER` or matching `TENANT`) | Get deposit details and full transaction history |
| `POST` | `/api/v1/deposits/:depositId/transactions` | Auth (`OWNER`) + CSRF | Record audited `RECEIVED`, `DEDUCTION`, `DAMAGE_CHARGE`, `REFUND`, or `ADJUSTMENT` |
| `GET` | `/api/v1/deposits/:depositId/statement/pdf` | Auth (`OWNER` or matching `TENANT`) | Download Security Deposit Statement PDF |

### Notifications, Maintenance & Messaging (Milestone 11)
| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/v1/notifications` | Auth | List in-app notifications & unread count |
| `PATCH` | `/api/v1/notifications/:notificationId/read` | Auth + CSRF | Mark single notification as read |
| `POST` | `/api/v1/notifications/read-all` | Auth + CSRF | Mark all notifications as read |
| `GET` / `PUT` | `/api/v1/notifications/preferences` | Auth (+ CSRF on PUT) | Configure channels, WhatsApp consent & reminder schedule |
| `POST` | `/api/v1/notifications/device-tokens` | Auth + CSRF | Register Android/iOS/Web FCM push token |
| `POST` | `/api/v1/notifications/reminders/run` | Auth (`OWNER` / `SUPER_ADMIN`) + CSRF | Run deduplicated automated reminder sweep |
| `GET` | `/api/v1/notifications/delivery-logs` | Auth (`OWNER` / `SUPER_ADMIN`) | View multi-channel delivery logs (`DEMO_SIMULATED` / `SKIPPED` / `DELIVERED`) |
| `GET` / `POST` | `/api/v1/maintenance` | Auth | List requests or submit Tenant maintenance request |
| `GET` / `PATCH` | `/api/v1/maintenance/:requestId` | Auth | View request & history or Owner update status/assignee |
| `POST` | `/api/v1/maintenance/:requestId/comments` | Auth (`OWNER` / `TENANT`) + CSRF | Add maintenance comment/attachment |
| `GET` / `POST` | `/api/v1/messages/conversations` | Auth (`OWNER` / `TENANT`) | List or open tenancy-scoped conversations |
| `GET` | `/api/v1/messages/conversations/:conversationId` | Auth (`OWNER` / `TENANT`) | Read messages and mark incoming messages read |
| `POST` | `/api/v1/messages/conversations/:conversationId/messages` | Auth (`OWNER` / `TENANT`) + CSRF | Send message with optional document/bill/maintenance link |

### Expenses & Financial Reports (Milestone 12)
| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` / `POST` | `/api/v1/expenses/categories` | Auth (`OWNER`) | List system + custom expense categories or create custom category |
| `GET` / `POST` | `/api/v1/expenses` | Auth (`OWNER`) | List or record property/portfolio expenses |
| `GET` | `/api/v1/expenses/summary` | Auth (`OWNER`) | Property-wise and category-wise expense totals |
| `GET` / `PATCH` / `DELETE` | `/api/v1/expenses/:expenseId` | Auth (`OWNER`) | Get, update, or delete an expense |
| `GET` | `/api/v1/reports/rent-collection` | Auth (`OWNER`) | Monthly & annual rent collection report |
| `GET` | `/api/v1/reports/property-revenue` | Auth (`OWNER`) | Property-wise revenue vs expenses (excludes deposit liabilities) |
| `GET` | `/api/v1/reports/tenant-payments` | Auth (`OWNER`) | Tenant-wise payment history |
| `GET` | `/api/v1/reports/outstanding` | Auth (`OWNER`) | Outstanding, overdue & partial bills |
| `GET` | `/api/v1/reports/expenses` | Auth (`OWNER`) | Filtered expense report |
| `GET` | `/api/v1/reports/deposit-liabilities` | Auth (`OWNER`) | Deposit liability accounting report |
| `GET` | `/api/v1/reports/occupancy` | Auth (`OWNER`) | Property occupancy & warehouse area utilization |
| `GET` | `/api/v1/reports/lease-expiries` | Auth (`OWNER`) | Lease expiry report |
| `GET` | `/api/v1/reports/move-out-settlements` | Auth (`OWNER`) | Move-out settlement history |
| `GET` | `/api/v1/reports/export` | Auth (`OWNER`) | Export any Owner report as `csv` or `pdf` |
| `GET` | `/api/v1/admin/reports/overview` | Auth (`SUPER_ADMIN`) | Platform-wide Owners, Tenants, properties, subscriptions & gateway stats |
| `GET` | `/api/v1/admin/reports/subscriptions` | Auth (`SUPER_ADMIN`) | Platform subscription revenue by plan |

### AI Assistant, Support & Super Admin Governance (Milestone 13)
| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/api/v1/ai/query` | Auth (`OWNER` / `TENANT`) + CSRF | Query authorized data or draft reminders/messages (blocks SQL & autonomous mutations) |
| `POST` | `/api/v1/ai/interactions/:interactionId/review` | Auth (`OWNER`) + CSRF | Human approval (`APPROVED` / `REJECTED`) for AI-drafted actions |
| `GET` | `/api/v1/ai/logs` | Auth | View AI interaction & approval audit logs |
| `GET` / `POST` | `/api/v1/support/tickets` | Auth (`OWNER` / `TENANT`) | List or submit support tickets |
| `GET` | `/api/v1/admin/owners` | Auth (`SUPER_ADMIN`) | List Owners with property/subscription/gateway summaries |
| `GET` | `/api/v1/admin/tenants` | Auth (`SUPER_ADMIN`) | List Tenants |
| `POST` | `/api/v1/admin/owners/:userId/suspend` | Auth (`SUPER_ADMIN`) + CSRF | Suspend Owner, revoke sessions, and audit |
| `POST` | `/api/v1/admin/owners/:userId/restore` | Auth (`SUPER_ADMIN`) + CSRF | Restore suspended Owner account |
| `GET` | `/api/v1/admin/audit-logs` | Auth (`SUPER_ADMIN`) | View immutable platform audit logs |
| `GET` / `PATCH` | `/api/v1/admin/support/tickets` | Auth (`SUPER_ADMIN`) | Manage and resolve support tickets |
| `GET` / `PUT` | `/api/v1/admin/settings` | Auth (`SUPER_ADMIN`) | Manage platform settings and announcements |
