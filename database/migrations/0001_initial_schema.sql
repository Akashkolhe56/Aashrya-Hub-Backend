-- ============================================================================
-- Aashrya Hub — Migration 0001: Initial Normalized Relational Schema
-- Dialect: Turso / libSQL (SQLite)
-- Rules:
--   - All monetary amounts stored as INTEGER paise (100 paise = 1 INR)
--   - All timestamps stored as UTC ISO-8601 TEXT
--   - Foreign keys enforced via PRAGMA foreign_keys = ON
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. AUTHENTICATION & PROFILES
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  email TEXT UNIQUE,
  phone TEXT UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('OWNER', 'TENANT', 'SUPER_ADMIN')),
  status TEXT NOT NULL DEFAULT 'PENDING_VERIFICATION' CHECK (status IN ('PENDING_VERIFICATION', 'ACTIVE', 'SUSPENDED')),
  email_verified_at TEXT,
  phone_verified_at TEXT,
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (email IS NOT NULL OR phone IS NOT NULL)
);

CREATE TABLE IF NOT EXISTS owner_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
  full_name TEXT NOT NULL,
  business_name TEXT,
  pan_masked TEXT,
  gst_number TEXT,
  address TEXT,
  city TEXT,
  state TEXT,
  postal_code TEXT,
  country TEXT NOT NULL DEFAULT 'IN',
  onboarding_completed INTEGER NOT NULL DEFAULT 0 CHECK (onboarding_completed IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS tenant_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
  full_name TEXT NOT NULL,
  emergency_contact_name TEXT,
  emergency_contact_phone TEXT,
  occupation TEXT,
  permanent_address TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  refresh_token_hash TEXT NOT NULL UNIQUE,
  device_name TEXT,
  device_platform TEXT CHECK (device_platform IN ('WEB', 'ANDROID', 'IOS', 'API')),
  ip_address TEXT,
  user_agent TEXT,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  last_active_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS otp_verifications (
  id TEXT PRIMARY KEY,
  user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK (target_type IN ('EMAIL', 'PHONE')),
  target_value TEXT NOT NULL,
  purpose TEXT NOT NULL CHECK (purpose IN ('REGISTER', 'LOGIN', 'RESET_PASSWORD', 'VERIFY_CONTACT')),
  code_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  expires_at TEXT NOT NULL,
  resend_available_at TEXT NOT NULL,
  consumed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ----------------------------------------------------------------------------
-- 2. DOCUMENTS & ACCESS LOGS (Referenced by properties, payments, agreements)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS documents (
  id TEXT PRIMARY KEY,
  owner_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  uploaded_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  tenant_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  property_id TEXT,
  unit_id TEXT,
  tenancy_id TEXT,
  category TEXT NOT NULL CHECK (category IN (
    'RENTAL_AGREEMENT', 'TENANT_KYC', 'PROPERTY_DOC', 'BILL_PDF', 'RECEIPT_PDF',
    'MOVE_IN_INSPECTION', 'MOVE_OUT_INSPECTION', 'MAINTENANCE_INVOICE',
    'EXPENSE_RECEIPT', 'PAYMENT_PROOF', 'UPI_QR_IMAGE', 'OTHER'
  )),
  is_sensitive INTEGER NOT NULL DEFAULT 0 CHECK (is_sensitive IN (0, 1)),
  original_filename TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0),
  storage_provider TEXT NOT NULL,
  storage_key TEXT NOT NULL UNIQUE,
  checksum_sha256 TEXT,
  scan_status TEXT NOT NULL DEFAULT 'PENDING' CHECK (scan_status IN ('PENDING', 'CLEAN', 'FLAGGED', 'SKIPPED')),
  retention_until TEXT,
  deleted_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS document_access_logs (
  id TEXT PRIMARY KEY,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  accessed_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  access_type TEXT NOT NULL CHECK (access_type IN ('UPLOAD', 'SIGNED_URL_READ', 'DOWNLOAD', 'DELETE')),
  ip_address TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ----------------------------------------------------------------------------
-- 3. UNIFIED PROPERTY ENGINE (Residential, Commercial, Warehouse)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS properties (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  category TEXT NOT NULL CHECK (category IN ('RESIDENTIAL', 'COMMERCIAL', 'WAREHOUSE')),
  property_subtype TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT,
  address_line1 TEXT NOT NULL,
  address_line2 TEXT,
  city TEXT NOT NULL,
  state TEXT NOT NULL,
  postal_code TEXT NOT NULL,
  country TEXT NOT NULL DEFAULT 'IN',
  total_area_value REAL CHECK (total_area_value IS NULL OR total_area_value > 0),
  total_area_unit TEXT CHECK (total_area_unit IS NULL OR total_area_unit IN ('SQFT', 'SQM')),
  ownership_info TEXT,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'ARCHIVED')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS residential_details (
  property_id TEXT PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
  building_type TEXT,
  total_floors INTEGER CHECK (total_floors IS NULL OR total_floors >= 0),
  default_electricity_rate_paise INTEGER NOT NULL DEFAULT 0 CHECK (default_electricity_rate_paise >= 0),
  default_maintenance_paise INTEGER NOT NULL DEFAULT 0 CHECK (default_maintenance_paise >= 0),
  house_rules TEXT,
  required_documents_json TEXT NOT NULL DEFAULT '["AADHAAR","PAN"]'
);

CREATE TABLE IF NOT EXISTS commercial_details (
  property_id TEXT PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
  building_grade TEXT,
  default_electricity_rate_paise INTEGER NOT NULL DEFAULT 0 CHECK (default_electricity_rate_paise >= 0),
  default_maintenance_paise INTEGER NOT NULL DEFAULT 0 CHECK (default_maintenance_paise >= 0),
  commercial_rules TEXT,
  required_documents_json TEXT NOT NULL DEFAULT '["PAN","GST_CERTIFICATE","IDENTITY_PROOF"]'
);

CREATE TABLE IF NOT EXISTS warehouse_details (
  property_id TEXT PRIMARY KEY REFERENCES properties(id) ON DELETE CASCADE,
  total_area REAL NOT NULL CHECK (total_area > 0),
  measurement_unit TEXT NOT NULL DEFAULT 'SQFT' CHECK (measurement_unit IN ('SQFT', 'SQM')),
  available_area REAL NOT NULL CHECK (available_area >= 0),
  leased_area REAL NOT NULL DEFAULT 0 CHECK (leased_area >= 0),
  default_rent_rate_paise INTEGER NOT NULL DEFAULT 0 CHECK (default_rent_rate_paise >= 0),
  default_security_deposit_paise INTEGER NOT NULL DEFAULT 0 CHECK (default_security_deposit_paise >= 0),
  power_availability TEXT,
  loading_unloading_facilities TEXT,
  access_details TEXT,
  lease_conditions TEXT,
  required_documents_json TEXT NOT NULL DEFAULT '["PAN","GST_CERTIFICATE","COMPANY_REGISTRATION"]',
  CHECK (leased_area <= total_area),
  CHECK (available_area <= total_area)
);

CREATE TABLE IF NOT EXISTS warehouse_facilities (
  id TEXT PRIMARY KEY,
  property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  facility_type TEXT NOT NULL,
  label TEXT NOT NULL,
  details TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS rental_units (
  id TEXT PRIMARY KEY,
  property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  unit_category TEXT NOT NULL CHECK (unit_category IN ('RESIDENTIAL_ROOM', 'COMMERCIAL_UNIT', 'WAREHOUSE_UNIT')),
  unit_code TEXT NOT NULL,
  floor_label TEXT,
  area_value REAL CHECK (area_value IS NULL OR area_value > 0),
  area_unit TEXT CHECK (area_unit IS NULL OR area_unit IN ('SQFT', 'SQM')),
  monthly_rent_paise INTEGER NOT NULL CHECK (monthly_rent_paise >= 0),
  security_deposit_paise INTEGER NOT NULL DEFAULT 0 CHECK (security_deposit_paise >= 0),
  electricity_rate_paise INTEGER NOT NULL DEFAULT 0 CHECK (electricity_rate_paise >= 0),
  maintenance_charge_paise INTEGER NOT NULL DEFAULT 0 CHECK (maintenance_charge_paise >= 0),
  occupancy_capacity INTEGER NOT NULL DEFAULT 1 CHECK (occupancy_capacity >= 1),
  commercial_usage_category TEXT,
  amenities_json TEXT NOT NULL DEFAULT '[]',
  description TEXT,
  is_divisible INTEGER NOT NULL DEFAULT 0 CHECK (is_divisible IN (0, 1)),
  parent_unit_id TEXT REFERENCES rental_units(id) ON DELETE RESTRICT,
  occupancy_status TEXT NOT NULL DEFAULT 'VACANT' CHECK (occupancy_status IN ('VACANT', 'OCCUPIED', 'PARTIALLY_LEASED', 'MAINTENANCE', 'ARCHIVED')),
  currency TEXT NOT NULL DEFAULT 'INR',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (property_id, unit_code)
);

CREATE TABLE IF NOT EXISTS property_media (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE CASCADE,
  unit_id TEXT REFERENCES rental_units(id) ON DELETE CASCADE,
  document_id TEXT NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  media_type TEXT NOT NULL CHECK (media_type IN ('IMAGE', 'DOCUMENT')),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ----------------------------------------------------------------------------
-- 4. INVITATIONS, TENANCIES & LEASE MANAGEMENT
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS invitations (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE RESTRICT,
  unit_id TEXT NOT NULL REFERENCES rental_units(id) ON DELETE RESTRICT,
  invitation_code TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'PENDING_APPROVAL', 'ACCEPTED', 'REVOKED', 'EXPIRED')),
  proposed_tenant_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  custom_rent_paise INTEGER CHECK (custom_rent_paise IS NULL OR custom_rent_paise >= 0),
  custom_deposit_paise INTEGER CHECK (custom_deposit_paise IS NULL OR custom_deposit_paise >= 0),
  joining_date TEXT,
  notes TEXT,
  expires_at TEXT,
  rotated_from_id TEXT REFERENCES invitations(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS tenancy_records (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  tenant_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE RESTRICT,
  unit_id TEXT NOT NULL REFERENCES rental_units(id) ON DELETE RESTRICT,
  invitation_id TEXT REFERENCES invitations(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'PENDING_APPROVAL' CHECK (status IN ('PENDING_APPROVAL', 'ACTIVE', 'MOVING_OUT', 'CLOSED', 'REJECTED')),
  joining_date TEXT NOT NULL,
  lease_start_date TEXT NOT NULL,
  lease_end_date TEXT,
  billing_cycle TEXT NOT NULL DEFAULT 'MONTHLY' CHECK (billing_cycle IN ('MONTHLY', 'CUSTOM')),
  billing_day_of_month INTEGER NOT NULL CHECK (billing_day_of_month BETWEEN 1 AND 31),
  custom_cycle_days INTEGER CHECK (custom_cycle_days IS NULL OR custom_cycle_days > 0),
  monthly_rent_paise INTEGER NOT NULL CHECK (monthly_rent_paise >= 0),
  maintenance_charge_paise INTEGER NOT NULL DEFAULT 0 CHECK (maintenance_charge_paise >= 0),
  electricity_rate_paise INTEGER NOT NULL DEFAULT 0 CHECK (electricity_rate_paise >= 0),
  security_deposit_paise INTEGER NOT NULL DEFAULT 0 CHECK (security_deposit_paise >= 0),
  leased_area_value REAL CHECK (leased_area_value IS NULL OR leased_area_value > 0),
  area_unit TEXT CHECK (area_unit IS NULL OR area_unit IN ('SQFT', 'SQM')),
  occupants_count INTEGER NOT NULL DEFAULT 1 CHECK (occupants_count >= 1),
  proration_enabled INTEGER NOT NULL DEFAULT 0 CHECK (proration_enabled IN (0, 1)),
  currency TEXT NOT NULL DEFAULT 'INR',
  approved_at TEXT,
  move_out_date TEXT,
  closed_at TEXT,
  rejection_reason TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (lease_end_date IS NULL OR lease_end_date >= lease_start_date)
);

-- Enforce single active tenancy per rental_unit (divisible warehouse zones each have their own rental_unit)
CREATE UNIQUE INDEX IF NOT EXISTS uq_tenancy_active_unit
  ON tenancy_records(unit_id)
  WHERE status IN ('ACTIVE', 'MOVING_OUT');

-- Prevent warehouse active/moving-out leased area from exceeding warehouse total_area
CREATE TRIGGER IF NOT EXISTS trg_warehouse_area_before_insert
BEFORE INSERT ON tenancy_records
WHEN NEW.status IN ('ACTIVE', 'MOVING_OUT')
  AND EXISTS (SELECT 1 FROM properties WHERE id = NEW.property_id AND category = 'WAREHOUSE')
BEGIN
  SELECT RAISE(ABORT, 'Warehouse leased area exceeds total warehouse capacity')
  WHERE (
    COALESCE((
      SELECT SUM(COALESCE(tr.leased_area_value, ru.area_value, 0))
      FROM tenancy_records tr
      JOIN rental_units ru ON ru.id = tr.unit_id
      WHERE tr.property_id = NEW.property_id
        AND tr.status IN ('ACTIVE', 'MOVING_OUT')
        AND (
          NEW.lease_end_date IS NULL
          OR tr.lease_end_date IS NULL
          OR (tr.lease_start_date <= NEW.lease_end_date AND tr.lease_end_date >= NEW.lease_start_date)
        )
    ), 0)
    + COALESCE(NEW.leased_area_value, (SELECT area_value FROM rental_units WHERE id = NEW.unit_id), 0)
  ) > (SELECT total_area FROM warehouse_details WHERE property_id = NEW.property_id);
END;

CREATE TRIGGER IF NOT EXISTS trg_warehouse_area_before_update
BEFORE UPDATE OF status, leased_area_value, lease_start_date, lease_end_date ON tenancy_records
WHEN NEW.status IN ('ACTIVE', 'MOVING_OUT')
  AND EXISTS (SELECT 1 FROM properties WHERE id = NEW.property_id AND category = 'WAREHOUSE')
BEGIN
  SELECT RAISE(ABORT, 'Warehouse leased area exceeds total warehouse capacity')
  WHERE (
    COALESCE((
      SELECT SUM(COALESCE(tr.leased_area_value, ru.area_value, 0))
      FROM tenancy_records tr
      JOIN rental_units ru ON ru.id = tr.unit_id
      WHERE tr.property_id = NEW.property_id
        AND tr.id != NEW.id
        AND tr.status IN ('ACTIVE', 'MOVING_OUT')
        AND (
          NEW.lease_end_date IS NULL
          OR tr.lease_end_date IS NULL
          OR (tr.lease_start_date <= NEW.lease_end_date AND tr.lease_end_date >= NEW.lease_start_date)
        )
    ), 0)
    + COALESCE(NEW.leased_area_value, (SELECT area_value FROM rental_units WHERE id = NEW.unit_id), 0)
  ) > (SELECT total_area FROM warehouse_details WHERE property_id = NEW.property_id);
END;

CREATE TABLE IF NOT EXISTS lease_agreements (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  tenant_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  tenancy_id TEXT NOT NULL REFERENCES tenancy_records(id) ON DELETE RESTRICT,
  document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
  agreement_number TEXT NOT NULL UNIQUE,
  start_date TEXT NOT NULL,
  end_date TEXT,
  monthly_rent_paise INTEGER NOT NULL CHECK (monthly_rent_paise >= 0),
  security_deposit_paise INTEGER NOT NULL DEFAULT 0 CHECK (security_deposit_paise >= 0),
  terms_summary TEXT,
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'ACTIVE', 'EXPIRED', 'TERMINATED', 'RENEWED')),
  signed_by_owner_at TEXT,
  signed_by_tenant_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS lease_renewals (
  id TEXT PRIMARY KEY,
  lease_agreement_id TEXT NOT NULL REFERENCES lease_agreements(id) ON DELETE RESTRICT,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  previous_end_date TEXT,
  new_end_date TEXT NOT NULL,
  new_monthly_rent_paise INTEGER NOT NULL CHECK (new_monthly_rent_paise >= 0),
  renewal_notes TEXT,
  approved_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS rent_revisions (
  id TEXT PRIMARY KEY,
  tenancy_id TEXT NOT NULL REFERENCES tenancy_records(id) ON DELETE RESTRICT,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  previous_rent_paise INTEGER NOT NULL CHECK (previous_rent_paise >= 0),
  new_rent_paise INTEGER NOT NULL CHECK (new_rent_paise >= 0),
  effective_date TEXT NOT NULL,
  reason TEXT,
  created_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS move_in_inspections (
  id TEXT PRIMARY KEY,
  tenancy_id TEXT NOT NULL UNIQUE REFERENCES tenancy_records(id) ON DELETE RESTRICT,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  inspection_date TEXT NOT NULL,
  initial_meter_reading REAL CHECK (initial_meter_reading IS NULL OR initial_meter_reading >= 0),
  checklist_json TEXT NOT NULL DEFAULT '[]',
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS move_out_inspections (
  id TEXT PRIMARY KEY,
  tenancy_id TEXT NOT NULL UNIQUE REFERENCES tenancy_records(id) ON DELETE RESTRICT,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  move_out_date TEXT NOT NULL,
  final_meter_reading REAL CHECK (final_meter_reading IS NULL OR final_meter_reading >= 0),
  pending_rent_paise INTEGER NOT NULL DEFAULT 0 CHECK (pending_rent_paise >= 0),
  extra_charges_paise INTEGER NOT NULL DEFAULT 0 CHECK (extra_charges_paise >= 0),
  damage_charges_paise INTEGER NOT NULL DEFAULT 0 CHECK (damage_charges_paise >= 0),
  deposit_deduction_paise INTEGER NOT NULL DEFAULT 0 CHECK (deposit_deduction_paise >= 0),
  deposit_refund_paise INTEGER NOT NULL DEFAULT 0 CHECK (deposit_refund_paise >= 0),
  final_settlement_paise INTEGER NOT NULL DEFAULT 0,
  settlement_notes TEXT,
  finalized_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ----------------------------------------------------------------------------
-- 5. BILLING & ELECTRICITY METERS
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS bills (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  tenant_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  tenancy_id TEXT NOT NULL REFERENCES tenancy_records(id) ON DELETE RESTRICT,
  property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE RESTRICT,
  unit_id TEXT NOT NULL REFERENCES rental_units(id) ON DELETE RESTRICT,
  bill_number TEXT NOT NULL UNIQUE,
  billing_period_start TEXT NOT NULL,
  billing_period_end TEXT NOT NULL,
  due_date TEXT NOT NULL,
  subtotal_paise INTEGER NOT NULL CHECK (subtotal_paise >= 0),
  tax_paise INTEGER NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
  discount_paise INTEGER NOT NULL DEFAULT 0 CHECK (discount_paise >= 0),
  previous_outstanding_paise INTEGER NOT NULL DEFAULT 0 CHECK (previous_outstanding_paise >= 0),
  total_amount_paise INTEGER NOT NULL CHECK (total_amount_paise >= 0),
  paid_amount_paise INTEGER NOT NULL DEFAULT 0 CHECK (paid_amount_paise >= 0),
  balance_paise INTEGER NOT NULL CHECK (balance_paise >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED')),
  calculation_snapshot_json TEXT NOT NULL,
  approved_at TEXT,
  published_at TEXT,
  paid_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  CHECK (paid_amount_paise <= total_amount_paise),
  CHECK (balance_paise = total_amount_paise - paid_amount_paise)
);

CREATE TABLE IF NOT EXISTS bill_items (
  id TEXT PRIMARY KEY,
  bill_id TEXT NOT NULL REFERENCES bills(id) ON DELETE CASCADE,
  item_type TEXT NOT NULL CHECK (item_type IN (
    'BASE_RENT', 'ELECTRICITY', 'WATER', 'MAINTENANCE', 'PARKING',
    'OTHER_UTILITY', 'EXTRA_CHARGE', 'PREVIOUS_OUTSTANDING', 'DISCOUNT', 'TAX'
  )),
  description TEXT NOT NULL,
  quantity REAL NOT NULL DEFAULT 1,
  unit_rate_paise INTEGER NOT NULL,
  amount_paise INTEGER NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS electricity_meters (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE RESTRICT,
  unit_id TEXT NOT NULL REFERENCES rental_units(id) ON DELETE RESTRICT,
  meter_number TEXT NOT NULL,
  label TEXT NOT NULL DEFAULT 'Main Meter',
  rate_per_unit_paise INTEGER NOT NULL CHECK (rate_per_unit_paise >= 0),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (property_id, meter_number)
);

CREATE TABLE IF NOT EXISTS electricity_readings (
  id TEXT PRIMARY KEY,
  meter_id TEXT NOT NULL REFERENCES electricity_meters(id) ON DELETE RESTRICT,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  unit_id TEXT NOT NULL REFERENCES rental_units(id) ON DELETE RESTRICT,
  tenancy_id TEXT REFERENCES tenancy_records(id) ON DELETE RESTRICT,
  bill_id TEXT REFERENCES bills(id) ON DELETE SET NULL,
  reading_date TEXT NOT NULL,
  previous_reading REAL NOT NULL CHECK (previous_reading >= 0),
  current_reading REAL NOT NULL CHECK (current_reading >= previous_reading),
  units_consumed REAL NOT NULL CHECK (units_consumed >= 0),
  rate_per_unit_paise INTEGER NOT NULL CHECK (rate_per_unit_paise >= 0),
  charge_paise INTEGER NOT NULL CHECK (charge_paise >= 0),
  is_correction INTEGER NOT NULL DEFAULT 0 CHECK (is_correction IN (0, 1)),
  corrected_from_id TEXT REFERENCES electricity_readings(id) ON DELETE RESTRICT,
  correction_reason TEXT,
  recorded_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS billing_rate_history (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  unit_id TEXT NOT NULL REFERENCES rental_units(id) ON DELETE RESTRICT,
  rate_type TEXT NOT NULL CHECK (rate_type IN ('RENT', 'ELECTRICITY', 'MAINTENANCE', 'WATER')),
  old_rate_paise INTEGER NOT NULL CHECK (old_rate_paise >= 0),
  new_rate_paise INTEGER NOT NULL CHECK (new_rate_paise >= 0),
  effective_from TEXT NOT NULL,
  changed_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  reason TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ----------------------------------------------------------------------------
-- 6. OWNER PAYMENT COLLECTION & TENANT RENT PAYMENTS (FLOW B)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS gateway_accounts (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  provider TEXT NOT NULL CHECK (provider IN ('DEMO', 'CASHFREE', 'RAZORPAY')),
  vendor_account_id TEXT,
  account_holder_name TEXT NOT NULL,
  bank_account_last4 TEXT,
  bank_ifsc TEXT,
  bank_name TEXT,
  upi_id TEXT,
  custom_upi_qr_document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
  onboarding_status TEXT NOT NULL DEFAULT 'NOT_STARTED' CHECK (onboarding_status IN (
    'NOT_STARTED', 'PENDING', 'KYC_REQUIRED', 'UNDER_REVIEW', 'APPROVED', 'REJECTED', 'SUSPENDED'
  )),
  settlement_status TEXT NOT NULL DEFAULT 'INACTIVE' CHECK (settlement_status IN ('INACTIVE', 'ACTIVE', 'ON_HOLD')),
  kyc_metadata_json TEXT NOT NULL DEFAULT '{}',
  approved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (owner_id, provider)
);

CREATE TABLE IF NOT EXISTS payment_orders (
  id TEXT PRIMARY KEY,
  order_code TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  tenant_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  bill_id TEXT NOT NULL REFERENCES bills(id) ON DELETE RESTRICT,
  gateway_account_id TEXT REFERENCES gateway_accounts(id) ON DELETE RESTRICT,
  provider TEXT NOT NULL,
  provider_order_id TEXT UNIQUE,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  payment_channel TEXT NOT NULL CHECK (payment_channel IN ('UPI_INTENT', 'UPI_QR', 'CHECKOUT', 'OFFLINE')),
  status TEXT NOT NULL DEFAULT 'CREATED' CHECK (status IN ('CREATED', 'PENDING', 'PAID', 'FAILED', 'EXPIRED', 'CANCELLED')),
  checkout_payload_json TEXT NOT NULL DEFAULT '{}',
  expires_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS payments (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  tenant_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  tenancy_id TEXT NOT NULL REFERENCES tenancy_records(id) ON DELETE RESTRICT,
  bill_id TEXT NOT NULL REFERENCES bills(id) ON DELETE RESTRICT,
  payment_order_id TEXT REFERENCES payment_orders(id) ON DELETE RESTRICT,
  gateway_account_id TEXT REFERENCES gateway_accounts(id) ON DELETE RESTRICT,
  payment_source TEXT NOT NULL CHECK (payment_source IN ('GATEWAY', 'OFFLINE_REPORTED')),
  payment_method TEXT NOT NULL CHECK (payment_method IN (
    'UPI_INTENT', 'UPI_QR', 'CARD', 'NETBANKING', 'CASH', 'DIRECT_UPI', 'BANK_TRANSFER', 'OTHER'
  )),
  provider TEXT NOT NULL,
  provider_payment_id TEXT,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'PENDING_VERIFICATION' CHECK (status IN (
    'PENDING_VERIFICATION', 'CONFIRMED', 'REJECTED', 'REFUNDED', 'PARTIALLY_REFUNDED'
  )),
  reference_number TEXT,
  transaction_id TEXT,
  proof_document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
  paid_at TEXT NOT NULL,
  verified_by_user_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  verified_at TEXT,
  rejection_reason TEXT,
  receipt_number TEXT UNIQUE,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS payment_verifications (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  action TEXT NOT NULL CHECK (action IN ('SUBMITTED', 'APPROVED', 'REJECTED')),
  acted_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  notes TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS payment_webhook_events (
  id TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  signature_valid INTEGER NOT NULL CHECK (signature_valid IN (0, 1)),
  idempotency_key TEXT NOT NULL UNIQUE,
  payload_json TEXT NOT NULL,
  processing_status TEXT NOT NULL DEFAULT 'RECEIVED' CHECK (processing_status IN ('RECEIVED', 'PROCESSED', 'IGNORED', 'FAILED')),
  error_message TEXT,
  processed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS payment_refunds (
  id TEXT PRIMARY KEY,
  payment_id TEXT NOT NULL REFERENCES payments(id) ON DELETE RESTRICT,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  provider_refund_id TEXT,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'REQUESTED' CHECK (status IN ('REQUESTED', 'PENDING', 'PROCESSED', 'FAILED')),
  initiated_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  processed_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS settlement_records (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  gateway_account_id TEXT NOT NULL REFERENCES gateway_accounts(id) ON DELETE RESTRICT,
  payment_id TEXT REFERENCES payments(id) ON DELETE RESTRICT,
  provider TEXT NOT NULL,
  provider_settlement_id TEXT,
  gross_amount_paise INTEGER NOT NULL CHECK (gross_amount_paise >= 0),
  fee_paise INTEGER NOT NULL DEFAULT 0 CHECK (fee_paise >= 0),
  tax_paise INTEGER NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
  net_amount_paise INTEGER NOT NULL CHECK (net_amount_paise >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'SETTLED', 'FAILED')),
  settled_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ----------------------------------------------------------------------------
-- 7. SECURITY DEPOSITS (LIABILITIES — NEVER RENTAL REVENUE)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS security_deposits (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  tenant_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  tenancy_id TEXT NOT NULL UNIQUE REFERENCES tenancy_records(id) ON DELETE RESTRICT,
  expected_amount_paise INTEGER NOT NULL CHECK (expected_amount_paise >= 0),
  held_amount_paise INTEGER NOT NULL DEFAULT 0 CHECK (held_amount_paise >= 0),
  deducted_amount_paise INTEGER NOT NULL DEFAULT 0 CHECK (deducted_amount_paise >= 0),
  refunded_amount_paise INTEGER NOT NULL DEFAULT 0 CHECK (refunded_amount_paise >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'PARTIALLY_RECEIVED', 'HELD', 'SETTLED', 'REFUNDED')),
  received_at TEXT,
  settled_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS deposit_transactions (
  id TEXT PRIMARY KEY,
  deposit_id TEXT NOT NULL REFERENCES security_deposits(id) ON DELETE RESTRICT,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  tenancy_id TEXT NOT NULL REFERENCES tenancy_records(id) ON DELETE RESTRICT,
  transaction_type TEXT NOT NULL CHECK (transaction_type IN ('RECEIVED', 'DEDUCTION', 'DAMAGE_CHARGE', 'REFUND', 'ADJUSTMENT')),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  description TEXT NOT NULL,
  payment_method TEXT,
  reference_number TEXT,
  approved_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  approved_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ----------------------------------------------------------------------------
-- 8. OWNER SUBSCRIPTIONS (FLOW A — AASHRYA HUB PLATFORM BILLING)
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS subscription_plans (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  description TEXT,
  monthly_price_paise INTEGER NOT NULL CHECK (monthly_price_paise >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  max_properties INTEGER NOT NULL CHECK (max_properties >= 1),
  max_units INTEGER NOT NULL CHECK (max_units >= 1),
  allowed_durations_json TEXT NOT NULL DEFAULT '[1,3,6,12]',
  duration_pricing_json TEXT NOT NULL DEFAULT '{}',
  features_json TEXT NOT NULL DEFAULT '{}',
  eligibility_rules_json TEXT NOT NULL DEFAULT '{}',
  is_visible INTEGER NOT NULL DEFAULT 1 CHECK (is_visible IN (0, 1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS subscriptions (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  plan_id TEXT NOT NULL REFERENCES subscription_plans(id) ON DELETE RESTRICT,
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('ACTIVE', 'PENDING', 'FAILED', 'RENEWAL_DUE', 'EXPIRED', 'CANCELLED')),
  duration_months INTEGER NOT NULL CHECK (duration_months IN (1, 3, 6, 12)),
  current_period_start TEXT,
  current_period_end TEXT,
  grace_period_days INTEGER NOT NULL DEFAULT 3 CHECK (grace_period_days >= 0),
  grace_ends_at TEXT,
  cancelled_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS subscription_orders (
  id TEXT PRIMARY KEY,
  order_code TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  subscription_id TEXT REFERENCES subscriptions(id) ON DELETE RESTRICT,
  plan_id TEXT NOT NULL REFERENCES subscription_plans(id) ON DELETE RESTRICT,
  duration_months INTEGER NOT NULL CHECK (duration_months IN (1, 3, 6, 12)),
  amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  provider TEXT NOT NULL,
  provider_order_id TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'CREATED' CHECK (status IN ('CREATED', 'PENDING', 'PAID', 'FAILED', 'CANCELLED')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS subscription_payments (
  id TEXT PRIMARY KEY,
  subscription_order_id TEXT NOT NULL REFERENCES subscription_orders(id) ON DELETE RESTRICT,
  subscription_id TEXT REFERENCES subscriptions(id) ON DELETE RESTRICT,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  provider TEXT NOT NULL,
  provider_payment_id TEXT,
  amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING', 'CONFIRMED', 'FAILED', 'REFUNDED')),
  paid_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS subscription_invoices (
  id TEXT PRIMARY KEY,
  invoice_number TEXT NOT NULL UNIQUE,
  subscription_payment_id TEXT NOT NULL REFERENCES subscription_payments(id) ON DELETE RESTRICT,
  subscription_id TEXT NOT NULL REFERENCES subscriptions(id) ON DELETE RESTRICT,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  amount_paise INTEGER NOT NULL CHECK (amount_paise >= 0),
  tax_paise INTEGER NOT NULL DEFAULT 0 CHECK (tax_paise >= 0),
  total_paise INTEGER NOT NULL CHECK (total_paise >= 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  issued_at TEXT NOT NULL,
  document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS subscription_usage (
  owner_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE RESTRICT,
  active_properties_count INTEGER NOT NULL DEFAULT 0 CHECK (active_properties_count >= 0),
  active_units_count INTEGER NOT NULL DEFAULT 0 CHECK (active_units_count >= 0),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ----------------------------------------------------------------------------
-- 9. NOTIFICATIONS, MAINTENANCE, EXPENSES, MESSAGING
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  recipient_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  owner_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  entity_type TEXT,
  entity_id TEXT,
  is_read INTEGER NOT NULL DEFAULT 0 CHECK (is_read IN (0, 1)),
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS notification_delivery_logs (
  id TEXT PRIMARY KEY,
  notification_id TEXT REFERENCES notifications(id) ON DELETE SET NULL,
  recipient_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  owner_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  channel TEXT NOT NULL CHECK (channel IN ('IN_APP', 'EMAIL', 'WHATSAPP', 'PUSH', 'SMS')),
  provider TEXT NOT NULL,
  template_key TEXT,
  status TEXT NOT NULL CHECK (status IN ('QUEUED', 'SENT', 'DELIVERED', 'FAILED', 'DEMO_SIMULATED', 'SKIPPED')),
  idempotency_key TEXT UNIQUE,
  error_message TEXT,
  sent_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS notification_preferences (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  in_app_enabled INTEGER NOT NULL DEFAULT 1 CHECK (in_app_enabled IN (0, 1)),
  email_enabled INTEGER NOT NULL DEFAULT 1 CHECK (email_enabled IN (0, 1)),
  whatsapp_enabled INTEGER NOT NULL DEFAULT 0 CHECK (whatsapp_enabled IN (0, 1)),
  whatsapp_consent_at TEXT,
  push_enabled INTEGER NOT NULL DEFAULT 1 CHECK (push_enabled IN (0, 1)),
  sms_enabled INTEGER NOT NULL DEFAULT 1 CHECK (sms_enabled IN (0, 1)),
  reminder_days_before_json TEXT NOT NULL DEFAULT '[5,2,0]',
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS device_push_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  platform TEXT NOT NULL CHECK (platform IN ('ANDROID', 'IOS', 'WEB')),
  fcm_token TEXT NOT NULL UNIQUE,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS maintenance_requests (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  tenant_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  tenancy_id TEXT NOT NULL REFERENCES tenancy_records(id) ON DELETE RESTRICT,
  property_id TEXT NOT NULL REFERENCES properties(id) ON DELETE RESTRICT,
  unit_id TEXT NOT NULL REFERENCES rental_units(id) ON DELETE RESTRICT,
  category TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH', 'URGENT')),
  status TEXT NOT NULL DEFAULT 'NEW' CHECK (status IN ('NEW', 'PENDING', 'IN_PROGRESS', 'RESOLVED', 'REJECTED')),
  assigned_to_name TEXT,
  assigned_to_phone TEXT,
  resolution_notes TEXT,
  resolved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS maintenance_comments (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES maintenance_requests(id) ON DELETE CASCADE,
  author_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  message TEXT NOT NULL,
  attachment_document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
  status_change_to TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS expense_categories (
  id TEXT PRIMARY KEY,
  owner_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  is_system INTEGER NOT NULL DEFAULT 1 CHECK (is_system IN (0, 1)),
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (owner_id, code)
);

CREATE TABLE IF NOT EXISTS expenses (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  property_id TEXT REFERENCES properties(id) ON DELETE RESTRICT,
  unit_id TEXT REFERENCES rental_units(id) ON DELETE RESTRICT,
  maintenance_request_id TEXT REFERENCES maintenance_requests(id) ON DELETE SET NULL,
  category_id TEXT NOT NULL REFERENCES expense_categories(id) ON DELETE RESTRICT,
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  currency TEXT NOT NULL DEFAULT 'INR',
  expense_date TEXT NOT NULL,
  description TEXT NOT NULL,
  payment_method TEXT NOT NULL,
  receipt_document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
  created_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  tenant_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  tenancy_id TEXT REFERENCES tenancy_records(id) ON DELETE RESTRICT,
  subject TEXT,
  last_message_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (owner_id, tenant_id, tenancy_id)
);

CREATE TABLE IF NOT EXISTS messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  sender_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  body TEXT NOT NULL,
  attachment_document_id TEXT REFERENCES documents(id) ON DELETE SET NULL,
  related_bill_id TEXT REFERENCES bills(id) ON DELETE SET NULL,
  related_maintenance_id TEXT REFERENCES maintenance_requests(id) ON DELETE SET NULL,
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ----------------------------------------------------------------------------
-- 10. ADMINISTRATION, AUDIT LOGS, SUPPORT & AI ASSISTANT
-- ----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS support_tickets (
  id TEXT PRIMARY KEY,
  created_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  owner_id TEXT REFERENCES users(id) ON DELETE RESTRICT,
  subject TEXT NOT NULL,
  category TEXT NOT NULL,
  description TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT 'MEDIUM' CHECK (priority IN ('LOW', 'MEDIUM', 'HIGH')),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED')),
  assigned_admin_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  resolved_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  actor_role TEXT,
  owner_scope_id TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  metadata_json TEXT NOT NULL DEFAULT '{}',
  ip_address TEXT,
  user_agent TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS platform_settings (
  key TEXT PRIMARY KEY,
  value_json TEXT NOT NULL,
  updated_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE IF NOT EXISTS ai_interaction_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  role TEXT NOT NULL,
  owner_scope_id TEXT,
  prompt_summary TEXT NOT NULL,
  tools_called_json TEXT NOT NULL DEFAULT '[]',
  drafted_action_type TEXT,
  approval_status TEXT NOT NULL DEFAULT 'NONE' CHECK (approval_status IN ('NONE', 'DRAFTED', 'APPROVED', 'REJECTED')),
  approved_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- ----------------------------------------------------------------------------
-- 11. OWNER-SCOPED & OPERATIONAL INDEXES
-- ----------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_sessions_user_id ON sessions(user_id, revoked_at);
CREATE INDEX IF NOT EXISTS idx_otp_target ON otp_verifications(target_type, target_value, purpose, created_at);
CREATE INDEX IF NOT EXISTS idx_documents_owner_cat ON documents(owner_id, category, created_at);
CREATE INDEX IF NOT EXISTS idx_documents_tenant ON documents(tenant_id, category);
CREATE INDEX IF NOT EXISTS idx_doc_access_doc ON document_access_logs(document_id, created_at);

CREATE INDEX IF NOT EXISTS idx_properties_owner_cat ON properties(owner_id, category, status);
CREATE INDEX IF NOT EXISTS idx_rental_units_owner_prop ON rental_units(owner_id, property_id, occupancy_status);
CREATE INDEX IF NOT EXISTS idx_invitations_owner_unit ON invitations(owner_id, unit_id, status);

CREATE INDEX IF NOT EXISTS idx_tenancy_owner_status ON tenancy_records(owner_id, status, unit_id);
CREATE INDEX IF NOT EXISTS idx_tenancy_tenant_status ON tenancy_records(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_lease_owner_end ON lease_agreements(owner_id, status, end_date);

CREATE INDEX IF NOT EXISTS idx_bills_owner_status_due ON bills(owner_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_bills_tenant_status ON bills(tenant_id, status, due_date);
CREATE INDEX IF NOT EXISTS idx_bills_tenancy ON bills(tenancy_id, billing_period_start);
CREATE INDEX IF NOT EXISTS idx_electricity_unit_date ON electricity_readings(owner_id, unit_id, reading_date);

CREATE INDEX IF NOT EXISTS idx_payment_orders_owner_status ON payment_orders(owner_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_payments_owner_bill ON payments(owner_id, bill_id, status);
CREATE INDEX IF NOT EXISTS idx_payments_tenant ON payments(tenant_id, paid_at);
CREATE INDEX IF NOT EXISTS idx_settlements_owner_status ON settlement_records(owner_id, status, settled_at);

CREATE INDEX IF NOT EXISTS idx_deposits_owner_status ON security_deposits(owner_id, status);
CREATE INDEX IF NOT EXISTS idx_deposit_tx_deposit ON deposit_transactions(deposit_id, created_at);

CREATE INDEX IF NOT EXISTS idx_subscriptions_owner_status ON subscriptions(owner_id, status, current_period_end);
CREATE INDEX IF NOT EXISTS idx_sub_orders_owner ON subscription_orders(owner_id, status, created_at);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_user_id, is_read, created_at);
CREATE INDEX IF NOT EXISTS idx_notif_delivery_status ON notification_delivery_logs(status, channel, created_at);

CREATE INDEX IF NOT EXISTS idx_maintenance_owner_status ON maintenance_requests(owner_id, status, created_at);
CREATE INDEX IF NOT EXISTS idx_maintenance_tenant ON maintenance_requests(tenant_id, status);
CREATE INDEX IF NOT EXISTS idx_expenses_owner_prop_date ON expenses(owner_id, property_id, expense_date);

CREATE INDEX IF NOT EXISTS idx_messages_conv_created ON messages(conversation_id, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_scope_created ON audit_logs(owner_scope_id, created_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_created ON audit_logs(actor_user_id, created_at);
