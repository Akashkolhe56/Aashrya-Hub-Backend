import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const testDbFile = path.resolve(__dirname, '..', `.test-exprep-${Date.now()}.db`);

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
const { rowsToCsv } = await import('../src/modules/reports/reportExporters.js');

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

describe('Expenses, Financial Reports (CSV/PDF) & Admin Analytics (Milestone 12)', () => {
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

    ownerA = await registerUser(app, 'ownera.er@aashryahub.example', 'OWNER', 'Owner ER A');
    ownerB = await registerUser(app, 'ownerb.er@aashryahub.example', 'OWNER', 'Owner ER B');
    tenant1 = await registerUser(app, 'tenant1.er@aashryahub.example', 'TENANT', 'Tenant ER 1');
  });

  afterAll(async () => {
    await closeDb();
    await fs.rm(testDbFile, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-wal`, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-shm`, { force: true }).catch(() => {});
  });

  it('neutralizes CSV spreadsheet formula injection characters', () => {
    const csv = rowsToCsv(['Name', 'Note'], [['=CMD()', '+100']]);
    expect(csv).toContain("'=CMD()");
    expect(csv).toContain("'+100");
  });

  it('records expenses, computes financial reports without mixing deposits into revenue, exports CSV/PDF, and serves Admin analytics', async () => {
    // 1. Setup Property, Unit, Tenancy, Deposit (₹20,000), Bill (₹10,000 PAID), and Expense (₹2,500)
    const prop = await request(app)
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        category: 'COMMERCIAL',
        propertySubtype: 'OFFICE',
        name: 'Emerald Business Center',
        addressLine1: 'SB Road',
        city: 'Pune',
        state: 'Maharashtra',
        postalCode: '411016'
      });
    const propertyId = prop.body.data.property.id as string;

    const unit = await request(app)
      .post('/api/v1/units')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ propertyId, unitCode: 'Office 501', monthlyRentPaise: 1000000, securityDepositPaise: 2000000 });
    const ten = await request(app)
      .post('/api/v1/tenancies/assign')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ unitId: unit.body.data.unit.id, tenantId: tenant1.userId, joiningDate: '2026-05-01' });

    const depositId = ten.body.data.tenancy.deposit.id as string;
    await request(app)
      .post(`/api/v1/deposits/${depositId}/transactions`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ transactionType: 'RECEIVED', amountPaise: 2000000, description: 'Security deposit received' });

    const bill = await request(app)
      .post('/api/v1/bills')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        tenancyId: ten.body.data.tenancy.id,
        billingPeriodStart: '2026-05-01',
        billingPeriodEnd: '2026-05-31',
        dueDate: '2026-05-15',
        includeBaseRent: true,
        includeMaintenance: false,
        publishImmediately: true
      });
    await request(app)
      .post(`/api/v1/bills/${bill.body.data.bill.id}/record-offline-payment`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ amountPaise: 1000000, paymentMethod: 'BANK_TRANSFER' });

    // Record ₹2,500 (250,000 paise) repair expense
    const exp = await request(app)
      .post('/api/v1/expenses')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        propertyId,
        categoryId: 'expcat_repairs',
        amountPaise: 250000,
        expenseDate: '2026-05-18',
        description: 'AC compressor service',
        paymentMethod: 'UPI'
      });
    expect(exp.status).toBe(201);

    // 2. Verify Property Revenue report excludes ₹20,000 deposit and shows ₹10,000 collected - ₹2,500 expense = ₹7,500 net
    const propRev = await request(app)
      .get('/api/v1/reports/property-revenue')
      .set('Authorization', `Bearer ${ownerA.token}`);
    expect(propRev.status).toBe(200);
    expect(propRev.body.data.properties[0].collectedPaise).toBe(1000000);
    expect(propRev.body.data.properties[0].expensesPaise).toBe(250000);
    expect(propRev.body.data.properties[0].netOperatingPaise).toBe(750000);

    // Deposit Liabilities report tracks the ₹20,000 separately
    const depReport = await request(app)
      .get('/api/v1/reports/deposit-liabilities')
      .set('Authorization', `Bearer ${ownerA.token}`);
    expect(depReport.status).toBe(200);
    expect(depReport.body.data.accountingClassification).toBe('LIABILITY');
    expect(depReport.body.data.totalNetLiabilityPaise).toBe(2000000);

    // Cross-Owner isolation on reports
    const ownerBRev = await request(app)
      .get('/api/v1/reports/property-revenue')
      .set('Authorization', `Bearer ${ownerB.token}`);
    expect(ownerBRev.status).toBe(200);
    expect(ownerBRev.body.data.properties.length).toBe(0);

    // 3. CSV & PDF Exports
    const csvRes = await request(app)
      .get('/api/v1/reports/export?reportType=property_revenue&format=csv')
      .set('Authorization', `Bearer ${ownerA.token}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('Emerald Business Center');

    const pdfRes = await request(app)
      .get('/api/v1/reports/export?reportType=property_revenue&format=pdf')
      .set('Authorization', `Bearer ${ownerA.token}`);
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(pdfRes.body).subarray(0, 4).toString()).toBe('%PDF');

    // 4. Super Admin Platform Analytics (blocked for Owners, allowed for Super Admin)
    const ownerBlocked = await request(app)
      .get('/api/v1/admin/reports/overview')
      .set('Authorization', `Bearer ${ownerA.token}`);
    expect(ownerBlocked.status).toBe(403);

    const adminOverview = await request(app)
      .get('/api/v1/admin/reports/overview')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminOverview.status).toBe(200);
    expect(adminOverview.body.data.totalProperties).toBeGreaterThanOrEqual(4);
    expect(adminOverview.body.data.activeSubscriptions).toBeGreaterThanOrEqual(2);
  });
});
