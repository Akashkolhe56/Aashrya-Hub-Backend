import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const testDbFile = path.resolve(__dirname, '..', `.test-subs-${Date.now()}.db`);

process.env.NODE_ENV = 'test';
process.env.TURSO_DATABASE_URL = `file:${testDbFile}`;
process.env.TURSO_AUTH_TOKEN = '';
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';
process.env.SUBSCRIPTION_REQUIRE_ACTIVE = 'true';

const { runMigrations } = await import('../../database/scripts/migrate.mjs');
const { applyDevSeed } = await import('../../database/seeds/dev_seed.mjs');
const { createDatabaseClient } = await import('../../database/scripts/client.mjs');
const { createApp } = await import('../src/app.js');
const { closeDb, getDb } = await import('../src/config/database.js');
const { hashPassword } = await import('../src/utils/crypto.js');

async function registerOwner(app: ReturnType<typeof createApp>, email: string, fullName: string) {
  const reg = await request(app).post('/api/v1/auth/register').send({
    email,
    password: 'Password123!',
    fullName,
    role: 'OWNER',
    clientType: 'mobile'
  });
  const verify = await request(app).post('/api/v1/auth/otp/verify').send({
    targetType: 'EMAIL',
    targetValue: email,
    purpose: 'REGISTER',
    code: reg.body.data.verification.demoOtp,
    clientType: 'mobile'
  });
  return {
    token: verify.body.data.session.accessToken as string,
    userId: verify.body.data.session.user.id as string
  };
}

describe('Owner Subscriptions, Limits & Super Admin Plan Config (Milestone 8)', () => {
  const app = createApp();
  let owner: { token: string; userId: string };
  let adminToken = '';

  beforeAll(async () => {
    await runMigrations({ overrideUrl: `file:${testDbFile}`, quiet: true });
    const { client } = await createDatabaseClient(`file:${testDbFile}`);
    await applyDevSeed(client);
    client.close();

    // Update seeded Super Admin password to Argon2id for clean test login
    const db = await getDb();
    await db.execute({
      sql: 'UPDATE users SET password_hash = ? WHERE id = ?;',
      args: [await hashPassword('AdminPass123!'), 'usr_admin_1']
    });

    const adminLogin = await request(app).post('/api/v1/admin/auth/login').send({
      email: 'admin.internal@aashryahub.example',
      password: 'AdminPass123!',
      clientType: 'mobile'
    });
    adminToken = adminLogin.body.data.accessToken as string;
    owner = await registerOwner(app, 'sub.owner@aashryahub.example', 'Subscription Owner');
  });

  afterAll(async () => {
    process.env.SUBSCRIPTION_REQUIRE_ACTIVE = 'false';
    await closeDb();
    await fs.rm(testDbFile, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-wal`, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-shm`, { force: true }).catch(() => {});
  });

  it('lists plans, allows Super Admin plan updates, and blocks Owners from Super Admin plan endpoints', async () => {
    const plansRes = await request(app).get('/api/v1/subscriptions/plans');
    expect(plansRes.status).toBe(200);
    expect(plansRes.body.data.plans.length).toBe(3);

    const ownerBlocked = await request(app)
      .patch('/api/v1/admin/subscription-plans/plan_basic')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ monthlyPricePaise: 100 });
    expect(ownerBlocked.status).toBe(403);

    const adminUpdate = await request(app)
      .patch('/api/v1/admin/subscription-plans/plan_basic')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ description: 'Configurable Basic Plan up to 5 rooms' });
    expect(adminUpdate.status).toBe(200);
    expect(adminUpdate.body.data.plan.description).toContain('Configurable Basic Plan');
  });

  it('enforces subscription gating, pending/failed non-activation, unit limits, upgrades, downgrades, and non-destructive expiry', async () => {
    // 1. Without subscription, Owner cannot create a property when SUBSCRIPTION_REQUIRE_ACTIVE=true
    const blockedProp = await request(app)
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        category: 'RESIDENTIAL',
        propertySubtype: 'APARTMENT',
        name: 'Blocked Building',
        addressLine1: 'Baner',
        city: 'Pune',
        state: 'Maharashtra',
        postalCode: '411045'
      });
    expect(blockedProp.status).toBe(403);
    expect(blockedProp.body.error.code).toBe('SUBSCRIPTION_REQUIRED');

    // 2. Checkout BASIC plan (1 month = ₹299 = 29900 paise) -> stays PENDING, still blocked!
    const chk1 = await request(app)
      .post('/api/v1/subscriptions/checkout')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ planId: 'BASIC', durationMonths: 1, actionType: 'NEW' });
    expect(chk1.status).toBe(201);
    expect(chk1.body.data.amountPaise).toBe(29900);
    expect(chk1.body.data.status).toBe('PENDING');

    const stillBlocked = await request(app)
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        category: 'RESIDENTIAL',
        propertySubtype: 'APARTMENT',
        name: 'Still Pending',
        addressLine1: 'Baner',
        city: 'Pune',
        state: 'Maharashtra',
        postalCode: '411045'
      });
    expect(stillBlocked.status).toBe(403);

    // 3. Simulate FAILED payment -> subscription becomes FAILED, never activates
    const failSim = await request(app)
      .post('/api/v1/subscriptions/demo-simulate-webhook')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ orderId: chk1.body.data.orderId, outcome: 'FAILED' });
    expect(failSim.status).toBe(200);
    expect(failSim.body.data.subscription.status).toBe('FAILED');
    expect(failSim.body.data.subscription.currentPeriodEnd).toBeNull();

    // 4. New checkout for BASIC (3 months = 89700 paise) -> simulate PAID -> ACTIVE + Invoice generated
    const chk2 = await request(app)
      .post('/api/v1/subscriptions/checkout')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ planId: 'BASIC', durationMonths: 3, actionType: 'NEW' });
    expect(chk2.status).toBe(201);
    expect(chk2.body.data.amountPaise).toBe(89700);

    const paidSim = await request(app)
      .post('/api/v1/subscriptions/demo-simulate-webhook')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ orderId: chk2.body.data.orderId, outcome: 'PAID' });
    expect(paidSim.status).toBe(200);
    expect(paidSim.body.data.subscription.status).toBe('ACTIVE');
    expect(paidSim.body.data.invoices.length).toBe(1);
    expect(paidSim.body.data.invoices[0].totalPaise).toBe(89700);

    // 5. Create 1 property and 5 units (BASIC limit = 5 units); 6th unit must be blocked!
    const propRes = await request(app)
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({
        category: 'RESIDENTIAL',
        propertySubtype: 'HOSTEL',
        name: 'Aashrya Hostel',
        addressLine1: 'Karve Nagar',
        city: 'Pune',
        state: 'Maharashtra',
        postalCode: '411052'
      });
    expect(propRes.status).toBe(201);
    const propertyId = propRes.body.data.property.id as string;

    for (let i = 1; i <= 5; i += 1) {
      const u = await request(app)
        .post('/api/v1/units')
        .set('Authorization', `Bearer ${owner.token}`)
        .send({ propertyId, unitCode: `Room ${i}`, monthlyRentPaise: 600000 });
      expect(u.status).toBe(201);
    }

    const unit6Blocked = await request(app)
      .post('/api/v1/units')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ propertyId, unitCode: 'Room 6', monthlyRentPaise: 600000 });
    expect(unit6Blocked.status).toBe(403);
    expect(unit6Blocked.body.error.code).toBe('SUBSCRIPTION_UNIT_LIMIT_REACHED');

    // 6. Upgrade to PROFESSIONAL (20 units) -> Room 6 succeeds
    const upChk = await request(app)
      .post('/api/v1/subscriptions/checkout')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ planId: 'PROFESSIONAL', durationMonths: 1, actionType: 'UPGRADE' });
    expect(upChk.status).toBe(201);

    await request(app)
      .post('/api/v1/subscriptions/demo-simulate-webhook')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ orderId: upChk.body.data.orderId, outcome: 'PAID' });

    const unit6Allowed = await request(app)
      .post('/api/v1/units')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ propertyId, unitCode: 'Room 6', monthlyRentPaise: 600000 });
    expect(unit6Allowed.status).toBe(201);

    // 7. Downgrade back to BASIC (limit 5) while holding 6 units is rejected
    const downBlocked = await request(app)
      .post('/api/v1/subscriptions/checkout')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ planId: 'BASIC', durationMonths: 1, actionType: 'DOWNGRADE' });
    expect(downBlocked.status).toBe(409);
    expect(downBlocked.body.error.code).toBe('PLAN_ELIGIBILITY_FAILED');

    // 8. Expiry sweep preserves existing properties & units while blocking new additions
    const db = await getDb();
    await db.execute({
      sql: `UPDATE subscriptions SET current_period_end = '2020-01-01T00:00:00.000Z', grace_ends_at = '2020-01-04T00:00:00.000Z' WHERE owner_id = ?;`,
      args: [owner.userId]
    });

    const sweep = await request(app)
      .post('/api/v1/admin/subscriptions/sweep-expiry')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(sweep.status).toBe(200);
    expect(sweep.body.data.expiredCount).toBeGreaterThanOrEqual(1);

    // Existing property & 6 units are still readable and preserved!
    const existingRead = await request(app)
      .get(`/api/v1/properties/${propertyId}/dashboard`)
      .set('Authorization', `Bearer ${owner.token}`);
    expect(existingRead.status).toBe(200);
    expect(existingRead.body.data.units.length).toBe(6);

    // Creating a 7th unit is blocked due to EXPIRED subscription
    const unit7Blocked = await request(app)
      .post('/api/v1/units')
      .set('Authorization', `Bearer ${owner.token}`)
      .send({ propertyId, unitCode: 'Room 7', monthlyRentPaise: 600000 });
    expect(unit7Blocked.status).toBe(403);
    expect(unit7Blocked.body.error.code).toBe('SUBSCRIPTION_INACTIVE');
  });
});
