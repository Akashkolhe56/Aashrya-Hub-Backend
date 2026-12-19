import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabaseClient } from './client.mjs';
import { runMigrations } from './migrate.mjs';
import { applyDevSeed } from '../seeds/dev_seed.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const databaseRoot = path.resolve(__dirname, '..');

async function runVerification() {
  const tempDbPath = path.join(databaseRoot, `.verify-temp-${Date.now()}.db`);
  const overrideUrl = `file:${tempDbPath}`;

  console.log(`1. Testing migrations on isolated DB: ${overrideUrl}`);
  const firstRun = await runMigrations({ overrideUrl, quiet: true });
  assert.ok(firstRun.appliedCount >= 1, 'Expected at least 1 migration to be applied');

  // Verify migration idempotency
  const secondRun = await runMigrations({ overrideUrl, quiet: true });
  assert.equal(secondRun.appliedCount, 0, 'Expected re-running migrations to apply 0 changes');
  console.log('   PASS: Migrations applied and idempotent.');

  const { client } = await createDatabaseClient(overrideUrl);

  try {
    // 2. Verify foreign_keys pragma & core tables
    const fk = await client.execute('PRAGMA foreign_keys;');
    assert.equal(Number(fk.rows[0].foreign_keys), 1, 'PRAGMA foreign_keys must be enabled');

    const tablesRes = await client.execute(
      "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name;"
    );
    const tableNames = new Set(tablesRes.rows.map((r) => String(r.name)));
    const expectedTables = [
      'users', 'owner_profiles', 'tenant_profiles', 'sessions', 'otp_verifications',
      'properties', 'residential_details', 'commercial_details', 'warehouse_details',
      'warehouse_facilities', 'rental_units', 'property_media', 'invitations',
      'tenancy_records', 'lease_agreements', 'lease_renewals', 'rent_revisions',
      'move_in_inspections', 'move_out_inspections', 'bills', 'bill_items',
      'electricity_meters', 'electricity_readings', 'billing_rate_history',
      'gateway_accounts', 'payment_orders', 'payments', 'payment_verifications',
      'payment_webhook_events', 'payment_refunds', 'settlement_records',
      'security_deposits', 'deposit_transactions', 'subscription_plans',
      'subscriptions', 'subscription_orders', 'subscription_payments',
      'subscription_invoices', 'subscription_usage', 'documents',
      'document_access_logs', 'notifications', 'notification_delivery_logs',
      'notification_preferences', 'device_push_tokens', 'maintenance_requests',
      'maintenance_comments', 'expense_categories', 'expenses', 'conversations',
      'messages', 'support_tickets', 'audit_logs', 'platform_settings',
      'ai_interaction_logs'
    ];
    for (const t of expectedTables) {
      assert.ok(tableNames.has(t), `Missing expected table: ${t}`);
    }
    console.log(`   PASS: All ${expectedTables.length} normalized domain tables present.`);

    // 3. Apply dev seed twice to ensure idempotency
    await applyDevSeed(client);
    await applyDevSeed(client);

    const plansRes = await client.execute('SELECT code, monthly_price_paise FROM subscription_plans ORDER BY sort_order;');
    assert.equal(plansRes.rows.length, 3, 'Expected 3 seeded subscription plans');
    assert.equal(Number(plansRes.rows[0].monthly_price_paise), 29900);
    assert.equal(Number(plansRes.rows[1].monthly_price_paise), 69900);
    assert.equal(Number(plansRes.rows[2].monthly_price_paise), 149900);
    console.log('   PASS: Subscription plans & dev seed idempotent.');

    // 4. Verify partial unique index blocks a second ACTIVE tenancy on Room 101
    let secondActiveBlocked = false;
    try {
      await client.execute({
        sql: `INSERT INTO tenancy_records
          (id, owner_id, tenant_id, property_id, unit_id, status, joining_date, lease_start_date, billing_day_of_month, monthly_rent_paise)
          VALUES ('ten_conflict_101', 'usr_owner_a', 'usr_tenant_b', 'prop_res_a', 'unit_res_101', 'ACTIVE', '2026-05-01', '2026-05-01', 1, 800000);`
      });
    } catch {
      secondActiveBlocked = true;
    }
    assert.ok(secondActiveBlocked, 'Expected uq_tenancy_active_unit to block two active tenancies on one unit');
    console.log('   PASS: Single active tenancy per non-divisible unit enforced at DB level.');

    // 5. Verify warehouse trigger blocks an overlapping lease exceeding 10,000 sqft total_area
    // Zone A already leases 4,000 sqft. Adding a 7,000 sqft active lease on a warehouse unit must abort!
    await client.execute({
      sql: `INSERT INTO rental_units (id, property_id, owner_id, unit_category, unit_code, area_value, area_unit, monthly_rent_paise, is_divisible)
            VALUES ('unit_wh_oversize', 'prop_wh_a', 'usr_owner_a', 'WAREHOUSE_UNIT', 'Zone Over', 7000, 'SQFT', 19600000, 1);`
    });
    let overAreaBlocked = false;
    try {
      await client.execute({
        sql: `INSERT INTO tenancy_records
          (id, owner_id, tenant_id, property_id, unit_id, status, joining_date, lease_start_date, lease_end_date, billing_day_of_month, monthly_rent_paise, leased_area_value, area_unit)
          VALUES ('ten_wh_over', 'usr_owner_a', 'usr_tenant_a', 'prop_wh_a', 'unit_wh_oversize', 'ACTIVE', '2026-05-01', '2026-05-01', '2027-01-01', 1, 19600000, 7000, 'SQFT');`
      });
    } catch {
      overAreaBlocked = true;
    }
    assert.ok(overAreaBlocked, 'Expected warehouse area trigger to block leased area > total_area');

    // Non-overlapping in time (2027-04-01 onwards, after Zone A's 2027-03-31 end date) SHOULD succeed!
    await client.execute({
      sql: `INSERT INTO tenancy_records
        (id, owner_id, tenant_id, property_id, unit_id, status, joining_date, lease_start_date, lease_end_date, billing_day_of_month, monthly_rent_paise, leased_area_value, area_unit)
        VALUES ('ten_wh_future', 'usr_owner_a', 'usr_tenant_a', 'prop_wh_a', 'unit_wh_oversize', 'ACTIVE', '2027-04-01', '2027-04-01', '2028-03-31', 1, 19600000, 7000, 'SQFT');`
    });
    console.log('   PASS: Warehouse overlapping area cap enforced; non-overlapping future lease permitted.');

    // 6. Verify owner-scoped isolation query returns only Owner A's properties
    const ownerAProps = await client.execute({
      sql: 'SELECT id FROM properties WHERE owner_id = ?;',
      args: ['usr_owner_a']
    });
    assert.equal(ownerAProps.rows.length, 3);
    console.log('   PASS: Owner-scoped property isolation query verified.');

    console.log('\nALL MILESTONE 2 DATABASE CHECKS PASSED.');
  } finally {
    client.close();
    await fs.rm(tempDbPath, { force: true }).catch(() => {});
    await fs.rm(`${tempDbPath}-wal`, { force: true }).catch(() => {});
    await fs.rm(`${tempDbPath}-shm`, { force: true }).catch(() => {});
  }
}

runVerification().catch((err) => {
  console.error('Database verification failed:', err);
  process.exit(1);
});
