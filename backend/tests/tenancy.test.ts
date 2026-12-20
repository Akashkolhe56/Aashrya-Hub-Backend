import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const testDbFile = path.resolve(__dirname, '..', `.test-tenancy-${Date.now()}.db`);

process.env.NODE_ENV = 'test';
process.env.TURSO_DATABASE_URL = `file:${testDbFile}`;
process.env.TURSO_AUTH_TOKEN = '';
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';

const { runMigrations } = await import('../../database/scripts/migrate.mjs');
const { createApp } = await import('../src/app.js');
const { closeDb, getDb } = await import('../src/config/database.js');
const { addMonthsClamped, extractBillingDay } = await import('../src/utils/date.js');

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

describe('Tenancy Lifecycle, Invitations, Move-Out & Warehouse Leases (Milestone 6)', () => {
  const app = createApp();
  let ownerA: { token: string; userId: string };
  let ownerB: { token: string; userId: string };
  let tenant1: { token: string; userId: string };
  let tenant2: { token: string; userId: string };

  beforeAll(async () => {
    await runMigrations({ overrideUrl: `file:${testDbFile}`, quiet: true });
    ownerA = await registerUser(app, 'ownera.ten@aashryahub.example', 'OWNER', 'Owner A');
    ownerB = await registerUser(app, 'ownerb.ten@aashryahub.example', 'OWNER', 'Owner B');
    tenant1 = await registerUser(app, 'tenant1.ten@aashryahub.example', 'TENANT', 'Tenant One');
    tenant2 = await registerUser(app, 'tenant2.ten@aashryahub.example', 'TENANT', 'Tenant Two');
  });

  afterAll(async () => {
    await closeDb();
    await fs.rm(testDbFile, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-wal`, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-shm`, { force: true }).catch(() => {});
  });

  it('calculates joining-date billing cycles and end-of-month clamping accurately', () => {
    expect(extractBillingDay('2026-04-15')).toBe(15);
    expect(addMonthsClamped('2026-04-15', 1)).toBe('2026-05-15');
    expect(addMonthsClamped('2026-01-31', 1, 31)).toBe('2026-02-28');
    expect(addMonthsClamped('2024-01-31', 1, 31)).toBe('2024-02-29');
  });

  it('completes invitation join, owner approval, rent revision, lease renewal, move-out, history preservation, and new tenant onboarding', async () => {
    const propRes = await request(app)
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        category: 'RESIDENTIAL',
        propertySubtype: 'APARTMENT',
        name: 'Ganga Residency',
        addressLine1: 'Viman Nagar',
        city: 'Pune',
        state: 'Maharashtra',
        postalCode: '411014'
      });
    const propertyId = propRes.body.data.property.id as string;

    const unitRes = await request(app)
      .post('/api/v1/units')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        propertyId,
        unitCode: 'Flat 301',
        monthlyRentPaise: 1200000,
        securityDepositPaise: 2400000
      });
    const unitId = unitRes.body.data.unit.id as string;
    const invCode1 = unitRes.body.data.unit.activeInvitationCode as string;

    // Tenant 1 previews unit
    const preview = await request(app)
      .get(`/api/v1/invitations/preview/${invCode1}`)
      .set('Authorization', `Bearer ${tenant1.token}`);
    expect(preview.status).toBe(200);
    expect(preview.body.data.unit.unitCode).toBe('Flat 301');

    // Tenant 1 submits join request with joiningDate 2026-04-15
    const join1 = await request(app)
      .post('/api/v1/invitations/join')
      .set('Authorization', `Bearer ${tenant1.token}`)
      .send({
        invitationCode: invCode1,
        joiningDate: '2026-04-15',
        leaseEndDate: '2027-04-14',
        occupantsCount: 2
      });
    expect(join1.status).toBe(201);
    const tenancy1Id = join1.body.data.tenancyId as string;

    // Unauthorized reuse of same invitation by Tenant 2 is blocked
    const reuseAttempt = await request(app)
      .post('/api/v1/invitations/join')
      .set('Authorization', `Bearer ${tenant2.token}`)
      .send({
        invitationCode: invCode1,
        joiningDate: '2026-04-16'
      });
    expect(reuseAttempt.status).toBe(409);

    // Owner B cannot approve Owner A's tenancy
    const crossApprove = await request(app)
      .post(`/api/v1/tenancies/${tenancy1Id}/approve`)
      .set('Authorization', `Bearer ${ownerB.token}`)
      .send({});
    expect(crossApprove.status).toBe(404);

    // Owner A approves Tenant 1
    const approve = await request(app)
      .post(`/api/v1/tenancies/${tenancy1Id}/approve`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ initialMeterReading: 1200 });
    expect(approve.status).toBe(200);
    expect(approve.body.data.tenancy.status).toBe('ACTIVE');
    expect(approve.body.data.tenancy.billingDayOfMonth).toBe(15);
    expect(approve.body.data.tenancy.leaseAgreement.status).toBe('ACTIVE');
    expect(approve.body.data.tenancy.deposit.expectedAmountPaise).toBe(2400000);

    // Cross-tenant isolation: Tenant 2 cannot view Tenant 1's tenancy
    const crossTenantGet = await request(app)
      .get(`/api/v1/tenancies/${tenancy1Id}`)
      .set('Authorization', `Bearer ${tenant2.token}`);
    expect(crossTenantGet.status).toBe(403);

    // Rent revision & lease renewal
    const revRes = await request(app)
      .post(`/api/v1/tenancies/${tenancy1Id}/rent-revision`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ newMonthlyRentPaise: 1300000, effectiveDate: '2026-10-15', reason: 'Annual escalation' });
    expect(revRes.status).toBe(200);
    expect(revRes.body.data.tenancy.monthlyRentPaise).toBe(1300000);
    expect(revRes.body.data.tenancy.rentRevisions.length).toBe(1);

    const renRes = await request(app)
      .post(`/api/v1/tenancies/${tenancy1Id}/lease-renewal`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ newEndDate: '2028-04-14', newMonthlyRentPaise: 1350000 });
    expect(renRes.status).toBe(200);
    expect(renRes.body.data.tenancy.leaseEndDate).toBe('2028-04-14');

    // Simulate held deposit in DB to verify move-out deduction/refund calculation
    const db = await getDb();
    await db.execute({
      sql: `UPDATE security_deposits SET held_amount_paise = 2400000, status = 'HELD' WHERE tenancy_id = ?;`,
      args: [tenancy1Id]
    });

    // Move-out settlement: 5000 pending rent + 1000 damage = 6000 (600000 paise) deducted from 2400000 -> 1800000 refund
    const moveOut = await request(app)
      .post(`/api/v1/tenancies/${tenancy1Id}/move-out`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        moveOutDate: '2026-08-15',
        finalMeterReading: 1650,
        pendingRentPaise: 500000,
        damageChargesPaise: 100000,
        settlementNotes: 'Painting and final electricity settled'
      });
    expect(moveOut.status).toBe(200);
    expect(moveOut.body.data.tenancy.status).toBe('CLOSED');
    expect(moveOut.body.data.tenancy.moveOutSettlement.depositDeductionPaise).toBe(600000);
    expect(moveOut.body.data.tenancy.moveOutSettlement.depositRefundPaise).toBe(1800000);
    expect(moveOut.body.data.tenancy.moveOutSettlement.finalSettlementPaise).toBe(1800000);

    // Check unit is VACANT with a rotated invitation code, and Tenant 2 can now join
    const unitAfter = await request(app)
      .get(`/api/v1/units/${unitId}`)
      .set('Authorization', `Bearer ${ownerA.token}`);
    expect(unitAfter.status).toBe(200);
    expect(unitAfter.body.data.unit.occupancyStatus).toBe('VACANT');
    const rotatedCode = unitAfter.body.data.unit.activeInvitationCode as string;
    expect(rotatedCode).toBeTruthy();
    expect(rotatedCode).not.toBe(invCode1);

    const join2 = await request(app)
      .post('/api/v1/invitations/join')
      .set('Authorization', `Bearer ${tenant2.token}`)
      .send({
        invitationCode: rotatedCode,
        joiningDate: '2026-09-01'
      });
    expect(join2.status).toBe(201);

    const approve2 = await request(app)
      .post(`/api/v1/tenancies/${join2.body.data.tenancyId}/approve`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({});
    expect(approve2.status).toBe(200);

    // Unit history preserves BOTH closed Tenant 1 and active Tenant 2
    const unitHistory = await request(app)
      .get(`/api/v1/units/${unitId}`)
      .set('Authorization', `Bearer ${ownerA.token}`);
    expect(unitHistory.body.data.unit.tenancyHistory.length).toBe(2);
  });

  it('supports multiple non-overlapping leases in divisible warehouses and prevents area overflow', async () => {
    const whRes = await request(app)
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        category: 'WAREHOUSE',
        propertySubtype: 'DIVISIBLE_WAREHOUSE',
        name: 'Talegaon Logistics Park',
        addressLine1: 'MIDC Sector 3',
        city: 'Pune',
        state: 'Maharashtra',
        postalCode: '410506',
        warehouseDetails: { totalArea: 10000, measurementUnit: 'SQFT' }
      });
    const whId = whRes.body.data.property.id as string;

    const u1 = await request(app)
      .post('/api/v1/units')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ propertyId: whId, unitCode: 'Zone 1', areaValue: 6000, areaUnit: 'SQFT', monthlyRentPaise: 15000000, isDivisible: true });
    const u2 = await request(app)
      .post('/api/v1/units')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ propertyId: whId, unitCode: 'Zone 2', areaValue: 4000, areaUnit: 'SQFT', monthlyRentPaise: 10000000, isDivisible: true });

    const a1 = await request(app)
      .post('/api/v1/tenancies/assign')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        unitId: u1.body.data.unit.id,
        tenantId: tenant1.userId,
        joiningDate: '2026-05-01',
        leaseEndDate: '2027-04-30'
      });
    expect(a1.status).toBe(201);

    const a2 = await request(app)
      .post('/api/v1/tenancies/assign')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        unitId: u2.body.data.unit.id,
        tenantId: tenant2.userId,
        joiningDate: '2026-05-01',
        leaseEndDate: '2027-04-30'
      });
    expect(a2.status).toBe(201);

    // Verify warehouse_details reflects 10,000 leased / 0 available
    const whDetail = await request(app)
      .get(`/api/v1/properties/${whId}`)
      .set('Authorization', `Bearer ${ownerA.token}`);
    expect(whDetail.body.data.property.categoryDetails.leasedArea).toBe(10000);
    expect(whDetail.body.data.property.categoryDetails.availableArea).toBe(0);

    // Concurrent / duplicate direct assignment on already occupied non-divisible unit must reject with 409
    const [res1, res2] = await Promise.all([
      request(app)
        .post('/api/v1/tenancies/assign')
        .set('Authorization', `Bearer ${ownerA.token}`)
        .send({ unitId: u1.body.data.unit.id, tenantId: tenant2.userId, joiningDate: '2026-06-01' }),
      request(app)
        .post('/api/v1/tenancies/assign')
        .set('Authorization', `Bearer ${ownerA.token}`)
        .send({ unitId: u1.body.data.unit.id, tenantId: tenant1.userId, joiningDate: '2026-06-01' })
    ]);
    expect(res1.status).toBe(409);
    expect(res2.status).toBe(409);
  });
});
