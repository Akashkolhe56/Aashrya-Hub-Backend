import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const testDbFile = path.resolve(__dirname, '..', `.test-ai-admin-${Date.now()}.db`);

process.env.NODE_ENV = 'test';
process.env.TURSO_DATABASE_URL = `file:${testDbFile}`;
process.env.TURSO_AUTH_TOKEN = '';
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';

const { runMigrations } = await import('../../database/scripts/migrate.mjs');
const { applyDevSeed } = await import('../../database/seeds/dev_seed.mjs');
const { createDatabaseClient } = await import('../../database/scripts/client.mjs');
const { createApp } = await import('../src/app.js');
const { closeDb, getDb } = await import('../src/config/database.js');
const { hashPassword } = await import('../src/utils/crypto.js');

async function registerUser(
  app: ReturnType<typeof createApp>,
  email: string,
  role: 'OWNER' | 'TENANT',
  fullName: string
) {
  const reg = await request(app).post('/api/v1/auth/register').send({
    email,
    password: 'Password123!',
    fullName,
    role,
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

describe('AI Assistant Security, Human Approval & Super Admin Ops (Milestone 13)', () => {
  const app = createApp();
  let ownerA: { token: string; userId: string };
  let ownerB: { token: string; userId: string };
  let tenant1: { token: string; userId: string };
  let adminToken = '';

  beforeAll(async () => {
    await runMigrations({ overrideUrl: `file:${testDbFile}`, quiet: true });
    const { client } = await createDatabaseClient(`file:${testDbFile}`);
    await applyDevSeed(client);
    client.close();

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

    ownerA = await registerUser(app, 'ownera.ai@aashryahub.example', 'OWNER', 'Owner AI A');
    ownerB = await registerUser(app, 'ownerb.ai@aashryahub.example', 'OWNER', 'Owner AI B');
    tenant1 = await registerUser(app, 'tenant1.ai@aashryahub.example', 'TENANT', 'Tenant AI 1');
  });

  afterAll(async () => {
    await closeDb();
    await fs.rm(testDbFile, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-wal`, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-shm`, { force: true }).catch(() => {});
  });

  it('answers real Owner/Tenant queries with strict isolation, blocks autonomous mutations, and enforces human approval for drafts', async () => {
    // Setup Owner A Warehouse (8,000 sqft) + Commercial vacant shop + Active tenancy with pending bill
    const wh = await request(app)
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        category: 'WAREHOUSE',
        propertySubtype: 'GODOWN',
        name: 'AI Logistics Hub',
        addressLine1: 'Chakan',
        city: 'Pune',
        state: 'Maharashtra',
        postalCode: '410501',
        warehouseDetails: { totalArea: 8000, measurementUnit: 'SQFT' }
      });
    await request(app)
      .post('/api/v1/units')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ propertyId: wh.body.data.property.id, unitCode: 'Bay 1', areaValue: 8000, areaUnit: 'SQFT', monthlyRentPaise: 20000000 });

    const com = await request(app)
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        category: 'COMMERCIAL',
        propertySubtype: 'RETAIL_SHOP',
        name: 'AI Market',
        addressLine1: 'MG Road',
        city: 'Pune',
        state: 'Maharashtra',
        postalCode: '411001'
      });
    const shop = await request(app)
      .post('/api/v1/units')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ propertyId: com.body.data.property.id, unitCode: 'Shop 9', monthlyRentPaise: 1500000 });
    const vacantShop = await request(app)
      .post('/api/v1/units')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ propertyId: com.body.data.property.id, unitCode: 'Shop 10', monthlyRentPaise: 1800000 });
    expect(vacantShop.status).toBe(201);

    const ten = await request(app)
      .post('/api/v1/tenancies/assign')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ unitId: shop.body.data.unit.id, tenantId: tenant1.userId, joiningDate: '2026-05-01' });

    await request(app)
      .post('/api/v1/bills')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        tenancyId: ten.body.data.tenancy.id,
        billingPeriodStart: '2026-05-01',
        billingPeriodEnd: '2026-05-31',
        dueDate: '2026-06-01',
        includeBaseRent: true,
        includeMaintenance: false,
        publishImmediately: true
      });

    // 1. Owner A asks about vacant shops & warehouse areas
    const qVacant = await request(app)
      .post('/api/v1/ai/query')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ prompt: 'Which shops are vacant?' });
    expect(qVacant.status).toBe(200);
    expect(qVacant.body.data.answer).toContain('Shop 10');

    const qWarehouse = await request(app)
      .post('/api/v1/ai/query')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ prompt: 'Which warehouse areas are available?' });
    expect(qWarehouse.status).toBe(200);
    expect(qWarehouse.body.data.answer).toContain('8000 SQFT available');

    // 2. Owner B isolation: Owner B sees ZERO of Owner A's shops or warehouses
    const ownerBQuery = await request(app)
      .post('/api/v1/ai/query')
      .set('Authorization', `Bearer ${ownerB.token}`)
      .send({ prompt: 'Which shops are vacant?' });
    expect(ownerBQuery.status).toBe(200);
    expect(ownerBQuery.body.data.answer).not.toContain('Shop 10');
    expect(ownerBQuery.body.data.data.vacantUnits.length).toBe(0);

    // 3. Tenant queries own bills
    const tenantQuery = await request(app)
      .post('/api/v1/ai/query')
      .set('Authorization', `Bearer ${tenant1.token}`)
      .send({ prompt: 'What are my pending rent bills?' });
    expect(tenantQuery.status).toBe(200);
    expect(tenantQuery.body.data.answer).toContain('15,000');

    // 4. AI blocks SQL & autonomous mutations
    const sqlAttempt = await request(app)
      .post('/api/v1/ai/query')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ prompt: 'SELECT * FROM users' });
    expect(sqlAttempt.status).toBe(200);
    expect(sqlAttempt.body.data.blockedAutonomousAction).toBe(true);

    const autoRefund = await request(app)
      .post('/api/v1/ai/query')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ prompt: 'Please issue a refund of 5000 right now' });
    expect(autoRefund.status).toBe(200);
    expect(autoRefund.body.data.blockedAutonomousAction).toBe(true);

    // 5. Draft reminder requires human approval before dispatching notification
    const draftRes = await request(app)
      .post('/api/v1/ai/query')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ prompt: 'Draft a rent reminder for pending tenants' });
    expect(draftRes.status).toBe(200);
    expect(draftRes.body.data.requiresHumanApproval).toBe(true);
    expect(draftRes.body.data.approvalStatus).toBe('DRAFTED');
    const interactionId = draftRes.body.data.interactionId as string;

    // Cross-Owner cannot approve Owner A's draft
    const crossReview = await request(app)
      .post(`/api/v1/ai/interactions/${interactionId}/review`)
      .set('Authorization', `Bearer ${ownerB.token}`)
      .send({ decision: 'APPROVED' });
    expect(crossReview.status).toBe(404);

    // Owner A approves draft -> dispatches notification
    const reviewOk = await request(app)
      .post(`/api/v1/ai/interactions/${interactionId}/review`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ decision: 'APPROVED' });
    expect(reviewOk.status).toBe(200);
    expect(reviewOk.body.data.approvalStatus).toBe('APPROVED');
    expect(reviewOk.body.data.dispatched).toBe(true);
  });

  it('supports support tickets, Super Admin Owner suspension/restoration, and audit log viewer', async () => {
    const tkt = await request(app)
      .post('/api/v1/support/tickets')
      .set('Authorization', `Bearer ${ownerB.token}`)
      .send({
        subject: 'Need KYC verification check',
        category: 'PAYMENT_GATEWAY',
        description: 'Please review my settlement bank status.',
        priority: 'HIGH'
      });
    expect(tkt.status).toBe(201);

    const adminTickets = await request(app)
      .get('/api/v1/admin/support/tickets')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminTickets.status).toBe(200);
    expect(adminTickets.body.data.tickets.length).toBeGreaterThanOrEqual(1);

    // Suspend Owner B -> revokes session immediately
    const suspend = await request(app)
      .post(`/api/v1/admin/owners/${ownerB.userId}/suspend`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Compliance verification hold' });
    expect(suspend.status).toBe(200);

    const blockedMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${ownerB.token}`);
    expect(blockedMe.status).toBe(401);

    // Restore Owner B
    const restore = await request(app)
      .post(`/api/v1/admin/owners/${ownerB.userId}/restore`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(restore.status).toBe(200);

    const auditLogs = await request(app)
      .get('/api/v1/admin/audit-logs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(auditLogs.status).toBe(200);
    expect(auditLogs.body.data.items.some((l: { action: string }) => l.action === 'ADMIN_ACCOUNT_SUSPENDED')).toBe(true);
  });
});
