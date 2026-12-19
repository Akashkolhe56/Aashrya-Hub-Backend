import crypto from 'node:crypto';

function devPasswordHash(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

/**
 * Seeds baseline platform configuration + non-production development dataset.
 * Idempotent via INSERT OR IGNORE / UPSERT patterns.
 * @param {import('@libsql/client').Client} client
 */
export async function applyDevSeed(client) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to run development seed when NODE_ENV=production.');
  }

  const defaultPass = process.env.SEED_DEFAULT_PASSWORD || 'ChangeMeDev123!';
  const ownerAEmail = process.env.SEED_OWNER_EMAIL || 'owner.demo@aashryahub.example';
  const tenantAEmail = process.env.SEED_TENANT_EMAIL || 'tenant.demo@aashryahub.example';
  const adminEmail = process.env.SEED_SUPER_ADMIN_EMAIL || 'admin.internal@aashryahub.example';

  const tx = await client.transaction('write');
  try {
    // 1. Subscription Plans (Configurable initial values from Part 5.1)
    const plans = [
      {
        id: 'plan_basic',
        code: 'BASIC',
        name: 'Basic',
        description: 'Up to 5 residential rooms or units for individual owners.',
        monthly_price_paise: 29900,
        max_properties: 2,
        max_units: 5,
        allowed_durations_json: '[1,3,6,12]',
        duration_pricing_json: JSON.stringify({ '1': 29900, '3': 89700, '6': 179400, '12': 358800 }),
        features_json: JSON.stringify({
          ai_assistant: true,
          rent_collection_gateway: true,
          whatsapp_reminders: false,
          csv_pdf_exports: true
        }),
        eligibility_rules_json: JSON.stringify({ max_rooms: 5, recommended_for: 'Up to 5 rooms' }),
        sort_order: 1
      },
      {
        id: 'plan_professional',
        code: 'PROFESSIONAL',
        name: 'Professional',
        description: 'More than 5 and up to 20 residential, commercial, or warehouse units.',
        monthly_price_paise: 69900,
        max_properties: 10,
        max_units: 20,
        allowed_durations_json: '[1,3,6,12]',
        duration_pricing_json: JSON.stringify({ '1': 69900, '3': 209700, '6': 419400, '12': 838800 }),
        features_json: JSON.stringify({
          ai_assistant: true,
          rent_collection_gateway: true,
          whatsapp_reminders: true,
          csv_pdf_exports: true
        }),
        eligibility_rules_json: JSON.stringify({ min_units: 1, max_units: 20, recommended_for: '6 to 20 units' }),
        sort_order: 2
      },
      {
        id: 'plan_business',
        code: 'BUSINESS',
        name: 'Business',
        description: 'Up to 50 units across multiple residential, commercial, and warehouse properties.',
        monthly_price_paise: 149900,
        max_properties: 25,
        max_units: 50,
        allowed_durations_json: '[1,3,6,12]',
        duration_pricing_json: JSON.stringify({ '1': 149900, '3': 449700, '6': 899400, '12': 1798800 }),
        features_json: JSON.stringify({
          ai_assistant: true,
          rent_collection_gateway: true,
          whatsapp_reminders: true,
          csv_pdf_exports: true,
          priority_support: true
        }),
        eligibility_rules_json: JSON.stringify({ max_units: 50, multi_property: true }),
        sort_order: 3
      }
    ];

    for (const p of plans) {
      await tx.execute({
        sql: `INSERT OR IGNORE INTO subscription_plans
          (id, code, name, description, monthly_price_paise, currency, max_properties, max_units, allowed_durations_json, duration_pricing_json, features_json, eligibility_rules_json, is_visible, is_active, sort_order)
          VALUES (?, ?, ?, ?, ?, 'INR', ?, ?, ?, ?, ?, ?, 1, 1, ?);`,
        args: [
          p.id,
          p.code,
          p.name,
          p.description,
          p.monthly_price_paise,
          p.max_properties,
          p.max_units,
          p.allowed_durations_json,
          p.duration_pricing_json,
          p.features_json,
          p.eligibility_rules_json,
          p.sort_order
        ]
      });
    }

    // 2. System Expense Categories
    const categories = [
      ['expcat_repairs', 'REPAIRS', 'Repairs'],
      ['expcat_maintenance', 'MAINTENANCE', 'Maintenance'],
      ['expcat_electricity', 'ELECTRICITY', 'Electricity'],
      ['expcat_water', 'WATER', 'Water'],
      ['expcat_tax', 'PROPERTY_TAX', 'Property Tax'],
      ['expcat_insurance', 'INSURANCE', 'Insurance'],
      ['expcat_cleaning', 'CLEANING', 'Cleaning'],
      ['expcat_staff', 'STAFF', 'Staff Expenses'],
      ['expcat_other', 'OTHER', 'Other Costs']
    ];
    for (const [id, code, name] of categories) {
      await tx.execute({
        sql: `INSERT OR IGNORE INTO expense_categories (id, owner_id, code, name, is_system) VALUES (?, NULL, ?, ?, 1);`,
        args: [id, code, name]
      });
    }

    // 3. Platform Settings
    const settings = [
      ['default_grace_period_days', JSON.stringify({ days: 3 })],
      ['currency', JSON.stringify({ code: 'INR', minor_unit: 'paise' })],
      ['unit_counting_rule', JSON.stringify({ residential: 'per_room', commercial: 'per_shop_or_unit', warehouse: 'per_rentable_unit_or_active_lease_area' })],
      ['payment_demo_mode', JSON.stringify({ enabled: true })]
    ];
    for (const [key, val] of settings) {
      await tx.execute({
        sql: `INSERT OR IGNORE INTO platform_settings (key, value_json) VALUES (?, ?);`,
        args: [key, val]
      });
    }

    // 4. Demo Users (Super Admin, Owner A, Owner B, Tenant A, Tenant B, Historical Tenant)
    const users = [
      ['usr_admin_1', adminEmail, '+919000000001', 'SUPER_ADMIN'],
      ['usr_owner_a', ownerAEmail, '+919000000002', 'OWNER'],
      ['usr_owner_b', 'owner.b@aashryahub.example', '+919000000003', 'OWNER'],
      ['usr_tenant_a', tenantAEmail, '+919000000004', 'TENANT'],
      ['usr_tenant_b', 'tenant.b@aashryahub.example', '+919000000005', 'TENANT'],
      ['usr_tenant_hist', 'tenant.past@aashryahub.example', '+919000000006', 'TENANT']
    ];

    for (const [id, email, phone, role] of users) {
      await tx.execute({
        sql: `INSERT OR IGNORE INTO users (id, email, phone, password_hash, role, status, email_verified_at, phone_verified_at)
              VALUES (?, ?, ?, ?, ?, 'ACTIVE', '2026-04-01T09:00:00.000Z', '2026-04-01T09:00:00.000Z');`,
        args: [id, email, phone, devPasswordHash(defaultPass), role]
      });
      await tx.execute({
        sql: `INSERT OR IGNORE INTO notification_preferences (user_id) VALUES (?);`,
        args: [id]
      });
    }

    await tx.execute({
      sql: `INSERT OR IGNORE INTO owner_profiles (user_id, full_name, business_name, city, state, postal_code, onboarding_completed)
            VALUES ('usr_owner_a', 'Rajesh Deshmukh', 'Deshmukh Estates', 'Pune', 'Maharashtra', '411001', 1);`
    });
    await tx.execute({
      sql: `INSERT OR IGNORE INTO owner_profiles (user_id, full_name, business_name, city, state, postal_code, onboarding_completed)
            VALUES ('usr_owner_b', 'Meera Kulkarni', 'Kulkarni Homes', 'Nashik', 'Maharashtra', '422001', 1);`
    });
    await tx.execute({
      sql: `INSERT OR IGNORE INTO tenant_profiles (user_id, full_name, occupation, permanent_address)
            VALUES ('usr_tenant_a', 'Aarav Sharma', 'Software Engineer', 'Kothrud, Pune');`
    });
    await tx.execute({
      sql: `INSERT OR IGNORE INTO tenant_profiles (user_id, full_name, occupation, permanent_address)
            VALUES ('usr_tenant_b', 'Vikram Logistics Pvt Ltd', 'Warehousing & Distribution', 'Chakan MIDC, Pune');`
    });
    await tx.execute({
      sql: `INSERT OR IGNORE INTO tenant_profiles (user_id, full_name, occupation, permanent_address)
            VALUES ('usr_tenant_hist', 'Sneha Joshi', 'Designer', 'Satara');`
    });

    // 5. Owner Subscriptions & Gateway Demo Account
    await tx.execute({
      sql: `INSERT OR IGNORE INTO subscriptions (id, owner_id, plan_id, status, duration_months, current_period_start, current_period_end, grace_period_days)
            VALUES ('sub_owner_a', 'usr_owner_a', 'plan_professional', 'ACTIVE', 3, '2026-04-01T00:00:00.000Z', '2026-07-01T00:00:00.000Z', 3);`
    });
    await tx.execute({
      sql: `INSERT OR IGNORE INTO subscriptions (id, owner_id, plan_id, status, duration_months, current_period_start, current_period_end, grace_period_days)
            VALUES ('sub_owner_b', 'usr_owner_b', 'plan_basic', 'ACTIVE', 1, '2026-04-01T00:00:00.000Z', '2026-05-01T00:00:00.000Z', 3);`
    });
    await tx.execute({
      sql: `INSERT OR IGNORE INTO gateway_accounts (id, owner_id, provider, vendor_account_id, account_holder_name, bank_account_last4, bank_ifsc, bank_name, upi_id, onboarding_status, settlement_status, approved_at)
            VALUES ('gw_owner_a', 'usr_owner_a', 'DEMO', 'demo_vendor_owner_a', 'Rajesh Deshmukh', '4821', 'HDFC0000104', 'HDFC Bank', 'deshmukh.estates@okhdfcbank', 'APPROVED', 'ACTIVE', '2026-04-02T10:00:00.000Z');`
    });

    // 6. Unified Properties (Residential, Commercial, Warehouse for Owner A + 1 Residential for Owner B)
    await tx.execute({
      sql: `INSERT OR IGNORE INTO properties (id, owner_id, category, property_subtype, name, description, address_line1, city, state, postal_code, total_area_value, total_area_unit)
            VALUES ('prop_res_a', 'usr_owner_a', 'RESIDENTIAL', 'APARTMENT', 'Shanti Residency', '12-unit residential apartment block', 'Baner Road', 'Pune', 'Maharashtra', '411045', 4500, 'SQFT');`
    });
    await tx.execute({
      sql: `INSERT OR IGNORE INTO residential_details (property_id, building_type, total_floors, default_electricity_rate_paise, default_maintenance_paise, house_rules)
            VALUES ('prop_res_a', 'Apartment', 3, 800, 50000, 'No loud music after 10 PM');`
    });

    await tx.execute({
      sql: `INSERT OR IGNORE INTO properties (id, owner_id, category, property_subtype, name, description, address_line1, city, state, postal_code, total_area_value, total_area_unit)
            VALUES ('prop_com_a', 'usr_owner_a', 'COMMERCIAL', 'RETAIL_SHOP', 'Aashrya Arcade', 'Ground floor commercial retail complex', 'FC Road', 'Pune', 'Maharashtra', '411004', 2400, 'SQFT');`
    });
    await tx.execute({
      sql: `INSERT OR IGNORE INTO commercial_details (property_id, building_grade, default_electricity_rate_paise, default_maintenance_paise, commercial_rules)
            VALUES ('prop_com_a', 'Grade A', 1100, 150000, 'Standard retail hours 8 AM - 10 PM');`
    });

    await tx.execute({
      sql: `INSERT OR IGNORE INTO properties (id, owner_id, category, property_subtype, name, description, address_line1, city, state, postal_code, total_area_value, total_area_unit)
            VALUES ('prop_wh_a', 'usr_owner_a', 'WAREHOUSE', 'DIVISIBLE_WAREHOUSE', 'Chakan Logistics Hub 1', 'Divisible industrial storage warehouse with 3-phase power and 2 loading docks', 'MIDC Phase 2, Chakan', 'Pune', 'Maharashtra', '410501', 10000, 'SQFT');`
    });
    await tx.execute({
      sql: `INSERT OR IGNORE INTO warehouse_details (property_id, total_area, measurement_unit, available_area, leased_area, default_rent_rate_paise, default_security_deposit_paise, power_availability, loading_unloading_facilities, access_details, lease_conditions)
            VALUES ('prop_wh_a', 10000, 'SQFT', 6000, 4000, 2800, 20000000, '250 kVA 3-Phase + DG Backup', '2 Hydraulic Dock Levelers', '24x7 Heavy Truck Access', 'Minimum 11-month lock-in');`
    });
    await tx.execute({
      sql: `INSERT OR IGNORE INTO warehouse_facilities (id, property_id, facility_type, label, details)
            VALUES ('whf_1', 'prop_wh_a', 'LOADING_DOCK', 'Bay 1 & 2 Dock Levelers', '40-ft container accessible');`
    });

    await tx.execute({
      sql: `INSERT OR IGNORE INTO properties (id, owner_id, category, property_subtype, name, description, address_line1, city, state, postal_code)
            VALUES ('prop_res_b', 'usr_owner_b', 'RESIDENTIAL', 'INDEPENDENT_HOUSE', 'Kulkarni Villa', 'Independent rental house', 'College Road', 'Nashik', 'Maharashtra', '422005');`
    });
    await tx.execute({
      sql: `INSERT OR IGNORE INTO residential_details (property_id, building_type, total_floors, default_electricity_rate_paise, default_maintenance_paise)
            VALUES ('prop_res_b', 'Independent House', 2, 800, 30000);`
    });

    // 7. Rental Units
    await tx.execute({
      sql: `INSERT OR IGNORE INTO rental_units (id, property_id, owner_id, unit_category, unit_code, floor_label, area_value, area_unit, monthly_rent_paise, security_deposit_paise, electricity_rate_paise, maintenance_charge_paise, occupancy_capacity, occupancy_status)
            VALUES ('unit_res_101', 'prop_res_a', 'usr_owner_a', 'RESIDENTIAL_ROOM', 'Room 101', '1st Floor', 420, 'SQFT', 800000, 1600000, 800, 50000, 2, 'OCCUPIED');`
    });
    await tx.execute({
      sql: `INSERT OR IGNORE INTO rental_units (id, property_id, owner_id, unit_category, unit_code, floor_label, area_value, area_unit, monthly_rent_paise, security_deposit_paise, electricity_rate_paise, maintenance_charge_paise, occupancy_capacity, occupancy_status)
            VALUES ('unit_res_102', 'prop_res_a', 'usr_owner_a', 'RESIDENTIAL_ROOM', 'Room 102', '1st Floor', 400, 'SQFT', 750000, 1500000, 800, 50000, 2, 'VACANT');`
    });
    await tx.execute({
      sql: `INSERT OR IGNORE INTO rental_units (id, property_id, owner_id, unit_category, unit_code, floor_label, area_value, area_unit, monthly_rent_paise, security_deposit_paise, electricity_rate_paise, maintenance_charge_paise, commercial_usage_category, occupancy_status)
            VALUES ('unit_com_s1', 'prop_com_a', 'usr_owner_a', 'COMMERCIAL_UNIT', 'Shop G-01', 'Ground', 600, 'SQFT', 2500000, 10000000, 1100, 150000, 'Pharmacy / Retail', 'VACANT');`
    });
    await tx.execute({
      sql: `INSERT OR IGNORE INTO rental_units (id, property_id, owner_id, unit_category, unit_code, floor_label, area_value, area_unit, monthly_rent_paise, security_deposit_paise, electricity_rate_paise, maintenance_charge_paise, is_divisible, occupancy_status)
            VALUES ('unit_wh_a', 'prop_wh_a', 'usr_owner_a', 'WAREHOUSE_UNIT', 'Zone A (4000 sqft)', 'Ground', 4000, 'SQFT', 11200000, 33600000, 1000, 250000, 1, 'OCCUPIED');`
    });
    await tx.execute({
      sql: `INSERT OR IGNORE INTO rental_units (id, property_id, owner_id, unit_category, unit_code, floor_label, area_value, area_unit, monthly_rent_paise, security_deposit_paise, electricity_rate_paise, maintenance_charge_paise, is_divisible, occupancy_status)
            VALUES ('unit_wh_b', 'prop_wh_a', 'usr_owner_a', 'WAREHOUSE_UNIT', 'Zone B (6000 sqft)', 'Ground', 6000, 'SQFT', 16800000, 50400000, 1000, 350000, 1, 'VACANT');`
    });
    await tx.execute({
      sql: `INSERT OR IGNORE INTO rental_units (id, property_id, owner_id, unit_category, unit_code, floor_label, area_value, area_unit, monthly_rent_paise, security_deposit_paise, electricity_rate_paise, maintenance_charge_paise, occupancy_status)
            VALUES ('unit_res_b1', 'prop_res_b', 'usr_owner_b', 'RESIDENTIAL_ROOM', 'Suite 1', 'Ground', 500, 'SQFT', 950000, 1900000, 800, 30000, 'VACANT');`
    });

    // 8. Invitations
    await tx.execute({
      sql: `INSERT OR IGNORE INTO invitations (id, owner_id, property_id, unit_id, invitation_code, status)
            VALUES ('inv_res_102', 'usr_owner_a', 'prop_res_a', 'unit_res_102', 'ASH-RES-102-DEMO', 'ACTIVE');`
    });
    await tx.execute({
      sql: `INSERT OR IGNORE INTO invitations (id, owner_id, property_id, unit_id, invitation_code, status)
            VALUES ('inv_wh_b', 'usr_owner_a', 'prop_wh_a', 'unit_wh_b', 'ASH-WH-B-DEMO', 'ACTIVE');`
    });

    // 9. Historical CLOSED Tenancy + Active Tenancies
    await tx.execute({
      sql: `INSERT OR IGNORE INTO tenancy_records
        (id, owner_id, tenant_id, property_id, unit_id, status, joining_date, lease_start_date, lease_end_date, billing_cycle, billing_day_of_month, monthly_rent_paise, maintenance_charge_paise, electricity_rate_paise, security_deposit_paise, occupants_count, approved_at, move_out_date, closed_at)
        VALUES
        ('ten_hist_101', 'usr_owner_a', 'usr_tenant_hist', 'prop_res_a', 'unit_res_101', 'CLOSED', '2025-03-01', '2025-03-01', '2026-03-31', 'MONTHLY', 1, 750000, 50000, 800, 1500000, 1, '2025-03-01T10:00:00.000Z', '2026-03-31', '2026-04-01T12:00:00.000Z');`
    });
    await tx.execute({
      sql: `INSERT OR IGNORE INTO tenancy_records
        (id, owner_id, tenant_id, property_id, unit_id, status, joining_date, lease_start_date, lease_end_date, billing_cycle, billing_day_of_month, monthly_rent_paise, maintenance_charge_paise, electricity_rate_paise, security_deposit_paise, occupants_count, approved_at)
        VALUES
        ('ten_active_101', 'usr_owner_a', 'usr_tenant_a', 'prop_res_a', 'unit_res_101', 'ACTIVE', '2026-04-15', '2026-04-15', '2027-04-14', 'MONTHLY', 15, 800000, 50000, 800, 1600000, 1, '2026-04-15T09:30:00.000Z');`
    });
    await tx.execute({
      sql: `INSERT OR IGNORE INTO tenancy_records
        (id, owner_id, tenant_id, property_id, unit_id, status, joining_date, lease_start_date, lease_end_date, billing_cycle, billing_day_of_month, monthly_rent_paise, maintenance_charge_paise, electricity_rate_paise, security_deposit_paise, leased_area_value, area_unit, occupants_count, approved_at)
        VALUES
        ('ten_active_wha', 'usr_owner_a', 'usr_tenant_b', 'prop_wh_a', 'unit_wh_a', 'ACTIVE', '2026-04-01', '2026-04-01', '2027-03-31', 'MONTHLY', 1, 11200000, 250000, 1000, 33600000, 4000, 'SQFT', 1, '2026-04-01T10:00:00.000Z');`
    });

    // 10. Subscription Usage Snapshot for Owner A & Owner B
    await tx.execute({
      sql: `INSERT OR IGNORE INTO subscription_usage (owner_id, active_properties_count, active_units_count) VALUES ('usr_owner_a', 3, 5);`
    });
    await tx.execute({
      sql: `INSERT OR IGNORE INTO subscription_usage (owner_id, active_properties_count, active_units_count) VALUES ('usr_owner_b', 1, 1);`
    });

    // 11. Security Deposit (Liability) for Active Room 101 Tenancy
    await tx.execute({
      sql: `INSERT OR IGNORE INTO security_deposits (id, owner_id, tenant_id, tenancy_id, expected_amount_paise, held_amount_paise, status, received_at)
            VALUES ('dep_101', 'usr_owner_a', 'usr_tenant_a', 'ten_active_101', 1600000, 1600000, 'HELD', '2026-04-15T10:00:00.000Z');`
    });
    await tx.execute({
      sql: `INSERT OR IGNORE INTO deposit_transactions (id, deposit_id, owner_id, tenancy_id, transaction_type, amount_paise, description, payment_method, reference_number, approved_by_user_id, approved_at)
            VALUES ('deptx_101_init', 'dep_101', 'usr_owner_a', 'ten_active_101', 'RECEIVED', 1600000, 'Initial security deposit received at move-in', 'BANK_TRANSFER', 'IMPS-DEV-101', 'usr_owner_a', '2026-04-15T10:00:00.000Z');`
    });

    // 12. Sample Bill matching Part 9.2 (Total ₹10,000 = 1,000,000 paise) + Partial Payment (₹5,000 = 500,000 paise)
    await tx.execute({
      sql: `INSERT OR IGNORE INTO electricity_meters (id, owner_id, property_id, unit_id, meter_number, rate_per_unit_paise)
            VALUES ('mtr_101', 'usr_owner_a', 'prop_res_a', 'unit_res_101', 'MTR-SR-101', 800);`
    });
    await tx.execute({
      sql: `INSERT OR IGNORE INTO bills
        (id, owner_id, tenant_id, tenancy_id, property_id, unit_id, bill_number, billing_period_start, billing_period_end, due_date, subtotal_paise, tax_paise, discount_paise, previous_outstanding_paise, total_amount_paise, paid_amount_paise, balance_paise, status, calculation_snapshot_json, approved_at, published_at)
        VALUES
        ('bill_101_may', 'usr_owner_a', 'usr_tenant_a', 'ten_active_101', 'prop_res_a', 'unit_res_101', 'ASH-2026-05-0001', '2026-04-15', '2026-05-14', '2026-05-15', 950000, 0, 0, 50000, 1000000, 500000, 500000, 'PARTIALLY_PAID', '{"rent":800000,"electricity":80000,"maintenance":50000,"water":20000,"previous_outstanding":50000}', '2026-05-10T10:00:00.000Z', '2026-05-10T10:05:00.000Z');`
    });

    const billItems = [
      ['bi_1', 'BASE_RENT', 'Monthly Room Rent (Room 101)', 1, 800000, 800000, 1],
      ['bi_2', 'ELECTRICITY', 'Electricity (100 units x ₹8/unit)', 100, 800, 80000, 2],
      ['bi_3', 'MAINTENANCE', 'Monthly Maintenance Charge', 1, 50000, 50000, 3],
      ['bi_4', 'WATER', 'Water Charge', 1, 20000, 20000, 4],
      ['bi_5', 'PREVIOUS_OUTSTANDING', 'Previous Outstanding Balance', 1, 50000, 50000, 5]
    ];
    for (const [id, type, desc, qty, rate, amt, sort] of billItems) {
      await tx.execute({
        sql: `INSERT OR IGNORE INTO bill_items (id, bill_id, item_type, description, quantity, unit_rate_paise, amount_paise, sort_order)
              VALUES (?, 'bill_101_may', ?, ?, ?, ?, ?, ?);`,
        args: [id, type, desc, qty, rate, amt, sort]
      });
    }

    await tx.execute({
      sql: `INSERT OR IGNORE INTO payments
        (id, owner_id, tenant_id, tenancy_id, bill_id, gateway_account_id, payment_source, payment_method, provider, provider_payment_id, amount_paise, status, paid_at, verified_by_user_id, verified_at, receipt_number)
        VALUES
        ('pay_101_partial1', 'usr_owner_a', 'usr_tenant_a', 'ten_active_101', 'bill_101_may', 'gw_owner_a', 'GATEWAY', 'UPI_INTENT', 'DEMO', 'demo_pay_101_1', 500000, 'CONFIRMED', '2026-05-12T14:20:00.000Z', 'usr_owner_a', '2026-05-12T14:20:01.000Z', 'RCPT-2026-0001');`
    });

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }
}
