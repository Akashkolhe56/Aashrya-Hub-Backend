import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const testDbFile = path.resolve(__dirname, '..', `.test-sec-${Date.now()}.db`);

process.env.NODE_ENV = 'test';
process.env.TURSO_DATABASE_URL = `file:${testDbFile}`;
process.env.TURSO_AUTH_TOKEN = '';
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';
process.env.PAYMENT_DEMO_MODE = 'true';

const { runMigrations } = await import('../../database/scripts/migrate.mjs');
const { createApp } = await import('../src/app.js');
const { closeDb } = await import('../src/config/database.js');

async function verifyMobileUser(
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
  const ver = await request(app).post('/api/v1/auth/otp/verify').send({
    targetType: 'EMAIL',
    targetValue: email,
    purpose: 'REGISTER',
    code: reg.body.data.verification.demoOtp,
    clientType: 'mobile'
  });
  return {
    token: ver.body.data.session.accessToken as string,
    userId: ver.body.data.session.user.id as string
  };
}

describe('Comprehensive Security & Multi-Tenant Isolation Audit (Milestone 17)', () => {
  const app = createApp();
  let ownerA: { token: string; userId: string };
  let ownerB: { token: string; userId: string };
  let tenantA: { token: string; userId: string };
  let tenantB: { token: string; userId: string };

  let propAId = '';
  let billAId = '';

  beforeAll(async () => {
    await runMigrations({ overrideUrl: `file:${testDbFile}`, quiet: true });
    ownerA = await verifyMobileUser(app, 'ownera.sec@aashryahub.example', 'OWNER', 'Sec Owner A');
    ownerB = await verifyMobileUser(app, 'ownerb.sec@aashryahub.example', 'OWNER', 'Sec Owner B');
    tenantA = await verifyMobileUser(app, 'tenanta.sec@aashryahub.example', 'TENANT', 'Sec Tenant A');
    tenantB = await verifyMobileUser(app, 'tenantb.sec@aashryahub.example', 'TENANT', 'Sec Tenant B');

    const propRes = await request(app)
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        category: 'RESIDENTIAL',
        propertySubtype: 'APARTMENT',
        name: 'Vault Apartments',
        addressLine1: 'Koramangala 4th Block',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560034'
      });
    propAId = propRes.body.data.property.id;

    const unitRes = await request(app)
      .post('/api/v1/units')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        propertyId: propAId,
        unitCode: 'A-101',
        monthlyRentPaise: 1500000,
        securityDepositPaise: 3000000
      });

    const tenRes = await request(app)
      .post('/api/v1/tenancies/assign')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        unitId: unitRes.body.data.unit.id,
        tenantId: tenantA.userId,
        joiningDate: '2026-05-01'
      });

    const billRes = await request(app)
      .post('/api/v1/bills')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        tenancyId: tenRes.body.data.tenancy.id,
        billingPeriodStart: '2026-05-01',
        billingPeriodEnd: '2026-05-31',
        dueDate: '2026-06-01',
        includeBaseRent: true,
        includeMaintenance: false,
        publishImmediately: true
      });
    billAId = billRes.body.data.bill.id;
  });

  afterAll(async () => {
    await closeDb();
    await fs.rm(testDbFile, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-wal`, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-shm`, { force: true }).catch(() => {});
  });

  it('rejects unauthenticated, forged JWT, and privilege-escalation public signup attempts', async () => {
    const noAuth = await request(app).get('/api/v1/properties');
    expect(noAuth.status).toBe(401);

    const forgedJwt = await request(app)
      .get('/api/v1/properties')
      .set('Authorization', 'Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJhdHRhY2tlciJ9.invalidsig');
    expect(forgedJwt.status).toBe(401);

    const escal = await request(app).post('/api/v1/auth/register').send({
      email: 'hacker@aashryahub.example',
      password: 'Password123!',
      fullName: 'Privilege Hacker',
      role: 'SUPER_ADMIN'
    });
    expect(escal.status).toBe(400);
  });

  it('enforces strict double-submit CSRF protection on cookie-based web mutations', async () => {
    const webAgent = request.agent(app);
    const loginRes = await webAgent.post('/api/v1/auth/login').send({
      identifier: 'ownera.sec@aashryahub.example',
      password: 'Password123!',
      clientType: 'web'
    });
    expect(loginRes.status).toBe(200);

    // Missing CSRF header must be blocked (403)
    const missingCsrf = await webAgent.post('/api/v1/properties').send({
      category: 'COMMERCIAL',
      propertySubtype: 'RETAIL_SHOP',
      name: 'CSRF Blocked Plaza',
      addressLine1: '1st Ave',
      city: 'Pune',
      state: 'Maharashtra',
      postalCode: '411001'
    });
    expect(missingCsrf.status).toBe(403);

    // Mismatched CSRF header must be blocked (403)
    const badCsrf = await webAgent
      .post('/api/v1/properties')
      .set('X-CSRF-Token', 'forged_csrf_value')
      .send({
        category: 'COMMERCIAL',
        propertySubtype: 'RETAIL_SHOP',
        name: 'CSRF Blocked Plaza',
        addressLine1: '1st Ave',
        city: 'Pune',
        state: 'Maharashtra',
        postalCode: '411001'
      });
    expect(badCsrf.status).toBe(403);
  });

  it('blocks cross-Owner and cross-Tenant access across properties, bills, payments, and SQL injection payloads', async () => {
    // Owner B cannot inspect or modify Owner A's property, dashboard, or bill
    expect(
      (await request(app).get(`/api/v1/properties/${propAId}`).set('Authorization', `Bearer ${ownerB.token}`)).status
    ).toBe(404);
    expect([403, 404]).toContain(
      (await request(app).get(`/api/v1/bills/${billAId}`).set('Authorization', `Bearer ${ownerB.token}`)).status
    );
    expect([403, 404]).toContain(
      (await request(app).get(`/api/v1/bills/${billAId}/pdf`).set('Authorization', `Bearer ${ownerB.token}`)).status
    );

    // Tenant B cannot view Tenant A's bill, PDF, or create a payment order for it
    expect([403, 404]).toContain(
      (await request(app).get(`/api/v1/bills/${billAId}`).set('Authorization', `Bearer ${tenantB.token}`)).status
    );
    expect([403, 404]).toContain(
      (await request(app).get(`/api/v1/bills/${billAId}/pdf`).set('Authorization', `Bearer ${tenantB.token}`)).status
    );
    expect([403, 404]).toContain(
      (
        await request(app)
          .post('/api/v1/payments/rent/orders')
          .set('Authorization', `Bearer ${tenantB.token}`)
          .send({ billId: billAId, amountPaise: 100000, paymentChannel: 'UPI_INTENT' })
      ).status
    );

    // SQL injection payload in query filter never returns Owner A's properties to Owner B
    const sqliRes = await request(app)
      .get('/api/v1/properties')
      .query({ city: "' OR '1'='1" })
      .set('Authorization', `Bearer ${ownerB.token}`);
    expect(sqliRes.status).toBe(200);
    expect(sqliRes.body.data.items).toEqual([]);
  });

  it('rejects tampered or unauthenticated signed document downloads', async () => {
    const forgedDoc = await request(app).get('/api/v1/documents/files/doc_fake?expires=9999999999&sig=bad');
    expect([401, 403, 404]).toContain(forgedDoc.status);
  });
});
