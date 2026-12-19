# Aashrya Hub — Database Design (Turso / libSQL)

## 1. Design Principles

- **Engine**: Turso / libSQL (SQLite dialect) accessed exclusively by `backend/` (and `database/scripts/`) via `@libsql/client`.
- **Money Representation**: All monetary fields use **integer paise** (`100 paise = ₹1`) alongside an explicit `currency` column (`'INR'`). Floating-point arithmetic is never used for money.
- **Timestamps**: UTC ISO-8601 `TEXT` (`YYYY-MM-DDTHH:MM:SS.sssZ`).
- **Foreign Keys & Integrity**: `PRAGMA foreign_keys = ON` is enabled on every client connection.
- **Immutability**: Financial records (`bills`, `payments`, `deposit_transactions`, `subscription_payments`, `audit_logs`) and historical `tenancy_records` are preserved permanently; move-outs and subscription expirations transition statuses rather than deleting history.

## 2. Entity Groups (`0001_initial_schema.sql`)

| Domain | Tables | Key Constraints & Indexes |
|---|---|---|
| **Authentication & Profiles** | `users`, `owner_profiles`, `tenant_profiles`, `sessions`, `otp_verifications` | `users.email` & `users.phone` unique; `role IN ('OWNER','TENANT','SUPER_ADMIN')`; `sessions.refresh_token_hash` unique |
| **Documents** | `documents`, `document_access_logs` | `storage_key` unique; `is_sensitive` flag for Aadhaar/PAN/KYC; full read/download audit trail |
| **Unified Property Engine** | `properties`, `residential_details`, `commercial_details`, `warehouse_details`, `warehouse_facilities`, `rental_units`, `property_media` | `owner_id` scoped indexes; `UNIQUE(property_id, unit_code)`; `leased_area <= total_area` checks |
| **Tenancy & Leases** | `invitations`, `tenancy_records`, `lease_agreements`, `lease_renewals`, `rent_revisions`, `move_in_inspections`, `move_out_inspections` | Partial unique index `uq_tenancy_active_unit` (`WHERE status IN ('ACTIVE','MOVING_OUT')`); warehouse area triggers `trg_warehouse_area_before_insert` / `trg_warehouse_area_before_update` |
| **Billing & Utilities** | `bills`, `bill_items`, `electricity_meters`, `electricity_readings`, `billing_rate_history` | `balance_paise = total_amount_paise - paid_amount_paise` CHECK; `current_reading >= previous_reading` CHECK |
| **Rent Payments (Flow B)** | `gateway_accounts`, `payment_orders`, `payments`, `payment_verifications`, `payment_webhook_events`, `payment_refunds`, `settlement_records` | `payment_webhook_events.idempotency_key` unique; `receipt_number` unique; `OFFLINE_REPORTED` kept distinct from `GATEWAY` |
| **Security Deposits** | `security_deposits`, `deposit_transactions` | Deposits tracked strictly as liabilities (`HELD`, `DEDUCTION`, `DAMAGE_CHARGE`, `REFUND`), never rental income |
| **Owner Subscriptions (Flow A)** | `subscription_plans`, `subscriptions`, `subscription_orders`, `subscription_payments`, `subscription_invoices`, `subscription_usage` | Configurable plan pricing/limits; `duration_months IN (1,3,6,12)` |
| **Operations & Comms** | `notifications`, `notification_delivery_logs`, `notification_preferences`, `device_push_tokens`, `maintenance_requests`, `maintenance_comments`, `expense_categories`, `expenses`, `conversations`, `messages` | `notification_delivery_logs.idempotency_key` unique; WhatsApp consent timestamp; owner-scoped expense indexes |
| **Admin & AI** | `support_tickets`, `audit_logs`, `platform_settings`, `ai_interaction_logs` | Audited Super Admin operations and AI drafted-action approval tracking |

## 3. Warehouse Overlapping Lease Prevention

Divisible warehouse areas are modeled as individual `rental_units` (`unit_category = 'WAREHOUSE_UNIT'`) linked to a parent `properties` row (`category = 'WAREHOUSE'`) and `warehouse_details`.

Two layers prevent conflicts:
1. **Database Constraints & Triggers**:
   - `uq_tenancy_active_unit` prevents two active/moving-out tenancies on the same `rental_unit`.
   - `trg_warehouse_area_before_insert` and `trg_warehouse_area_before_update` sum active/overlapping leased areas for the warehouse across `[lease_start_date, lease_end_date]` and `RAISE(ABORT, ...)` if `total_area` would be exceeded.
2. **Backend Serialized Transaction (`BEGIN IMMEDIATE`)**: Performed by the Tenancy service before approving or creating a lease.

## 4. Migration & Verification Workflow

- `database/scripts/migrate.mjs` tracks applied files and SHA-256 checksums in `_migrations` inside write transactions.
- `database/scripts/seed.mjs` populates initial configurable plans (`Basic` ₹299, `Professional` ₹699, `Business` ₹1,499), system expense categories, and non-production demo records (blocked when `NODE_ENV=production`).
- `database/scripts/verify.mjs` validates schema creation, migration idempotency, foreign key enforcement, single-active-unit uniqueness, warehouse area overlap rejection, and owner-scoped queries against an isolated temporary SQLite database.
