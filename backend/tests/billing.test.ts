import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const testDbFile = path.resolve(__dirname, '..', `.test-billing-${Date.now()}.db`);

process.env.NODE_ENV = 'test';
process.env.TURSO_DATABASE_URL = `file:${testDbFile}`;
process.env.TURSO_AUTH_TOKEN = '';
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';

const { runMigrations } = await import('../../database/scripts/migrate.mjs');
const { createApp } = await import('../src/app.js');
const { closeDb } = await import('../src/config/database.js');
const { calculateBillTotals, calculateElectricityCharge } = await import('../src/modules/bills/billingMath.js');
const { sweepDueRecurringBills } = await import('../src/modules/bills/bills.service.js');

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

describe('Billing Engine, Electricity, Partial Payments & PDFs (Milestone 7)', () => {
  const app = createApp();
  let ownerA: { token: string; userId: string };
  let ownerB: { token: string; userId: string };
  let tenant1: { token: string; userId: string };
  let tenant2: { token: string; userId: string };

  beforeAll(async () => {
    await runMigrations({ overrideUrl: `file:${testDbFile}`, quiet: true });
    ownerA = await registerUser(app, 'ownera.bill@aashryahub.example', 'OWNER', 'Owner Billing');
    ownerB = await registerUser(app, 'ownerb.bill@aashryahub.example', 'OWNER', 'Owner Other');
    tenant1 = await registerUser(app, 'tenant1.bill@aashryahub.example', 'TENANT', 'Tenant Billing');
    tenant2 = await registerUser(app, 'tenant2.bill@aashryahub.example', 'TENANT', 'Tenant Other');
  });

  afterAll(async () => {
    await closeDb();
    await fs.rm(testDbFile, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-wal`, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-shm`, { force: true }).catch(() => {});
  });

  it('computes electricity charges and Part 9.2 bill totals accurately in integer paise', () => {
    const elec = calculateElectricityCharge(1000, 1100, 800);
    expect(elec).toEqual({ unitsConsumed: 100, chargePaise: 80000 });

    expect(() => calculateElectricityCharge(1100, 1000, 800)).toThrow();

    // Part 9.2: Rent 8000 + Elec 800 + Maint 500 + Water 200 + Prev 500 = 10,000 INR (1,000,000 paise)
    const totals = calculateBillTotals({
      items: [
        { itemType: 'BASE_RENT', description: 'Rent', quantity: 1, unitRatePaise: 800000 },
        { itemType: 'ELECTRICITY', description: 'Electricity', quantity: 100, unitRatePaise: 800 },
        { itemType: 'MAINTENANCE', description: 'Maintenance', quantity: 1, unitRatePaise: 50000 },
        { itemType: 'WATER', description: 'Water', quantity: 1, unitRatePaise: 20000 }
      ],
      previousOutstandingPaise: 50000
    });
    expect(totals.subtotalPaise).toBe(950000);
    expect(totals.totalAmountPaise).toBe(1000000);
  });

  it('runs meters, draft/edit/publish bills, bulk generation, partial & offline payments, overpayment protection, and PDF exports', async () => {
    // Setup property, unit, and active tenancy
    const prop = await request(app)
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        category: 'RESIDENTIAL',
        propertySubtype: 'APARTMENT',
        name: 'Surya Residency',
        addressLine1: 'Bavdhan',
        city: 'Pune',
        state: 'Maharashtra',
        postalCode: '411021'
      });
    const propertyId = prop.body.data.property.id as string;

    const unit = await request(app)
      .post('/api/v1/units')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        propertyId,
        unitCode: 'Flat 101',
        monthlyRentPaise: 1100000,
        maintenanceChargePaise: 100000,
        electricityRatePaise: 800
      });
    const unitId = unit.body.data.unit.id as string;

    const tenRes = await request(app)
      .post('/api/v1/tenancies/assign')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        unitId,
        tenantId: tenant1.userId,
        joiningDate: '2026-04-15'
      });
    const tenancyId = tenRes.body.data.tenancy.id as string;

    // 1. Meter & reading + correction
    const meterRes = await request(app)
      .post('/api/v1/bills/meters')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ unitId, meterNumber: 'MTR-101', ratePerUnitPaise: 800 });
    expect(meterRes.status).toBe(201);
    const meterId = meterRes.body.data.meter.id as string;

    const badReading = await request(app)
      .post(`/api/v1/bills/meters/${meterId}/readings`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ readingDate: '2026-05-10', previousReading: 500, currentReading: 450 });
    expect(badReading.status).toBe(400);

    const reading1 = await request(app)
      .post(`/api/v1/bills/meters/${meterId}/readings`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ readingDate: '2026-05-10', previousReading: 500, currentReading: 600, tenancyId });
    expect(reading1.status).toBe(201);
    expect(reading1.body.data.reading.unitsConsumed).toBe(100);
    expect(reading1.body.data.reading.chargePaise).toBe(80000);

    const correction = await request(app)
      .post(`/api/v1/bills/meters/${meterId}/readings/${reading1.body.data.reading.id}/correct`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ currentReading: 610, correctionReason: 'Re-verified digit on meter' });
    expect(correction.status).toBe(201);
    expect(correction.body.data.reading.isCorrection).toBe(true);
    expect(correction.body.data.reading.unitsConsumed).toBe(110);

    // 2. Create DRAFT bill = ₹12,000 (1,200,000 paise: 11,000 rent + 1,000 maint)
    const draftBill = await request(app)
      .post('/api/v1/bills')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        tenancyId,
        billingPeriodStart: '2026-04-15',
        billingPeriodEnd: '2026-05-14',
        dueDate: '2026-05-15',
        includeBaseRent: true,
        includeMaintenance: true
      });
    expect(draftBill.status).toBe(201);
    expect(draftBill.body.data.bill.status).toBe('DRAFT');
    expect(draftBill.body.data.bill.totalAmountPaise).toBe(1200000);
    const billId = draftBill.body.data.bill.id as string;

    // Tenant cannot view DRAFT bill
    const hiddenDraft = await request(app)
      .get(`/api/v1/bills/${billId}`)
      .set('Authorization', `Bearer ${tenant1.token}`);
    expect(hiddenDraft.status).toBe(404);

    // Publish bill
    const pub = await request(app)
      .post(`/api/v1/bills/${billId}/approve-publish`)
      .set('Authorization', `Bearer ${ownerA.token}`);
    expect(pub.status).toBe(200);
    expect(pub.body.data.bill.status).toBe('PUBLISHED');

    // Editing a PUBLISHED bill is rejected
    const editPublished = await request(app)
      .patch(`/api/v1/bills/${billId}`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ taxPaise: 1000 });
    expect(editPublished.status).toBe(409);

    // Tenant views published bill & downloads PDF
    const tenantBills = await request(app)
      .get('/api/v1/bills/my')
      .set('Authorization', `Bearer ${tenant1.token}`);
    expect(tenantBills.status).toBe(200);
    expect(tenantBills.body.data.bills.length).toBe(1);

    const billPdf = await request(app)
      .get(`/api/v1/bills/${billId}/pdf`)
      .set('Authorization', `Bearer ${tenant1.token}`);
    expect(billPdf.status).toBe(200);
    expect(billPdf.headers['content-type']).toContain('application/pdf');
    expect(Buffer.from(billPdf.body).subarray(0, 4).toString()).toBe('%PDF');

    // Cross-tenant isolation on bill & PDF
    const otherTenantPdf = await request(app)
      .get(`/api/v1/bills/${billId}/pdf`)
      .set('Authorization', `Bearer ${tenant2.token}`);
    expect(otherTenantPdf.status).toBe(403);

    // 3. Partial payments matching Part 6.5 (12,000 = 5,000 + 4,000 + 3,000)
    // Payment 1: Tenant reports ₹5,000 (500,000 paise) offline payment -> balance stays 1,200,000 until Owner approves!
    const rep1 = await request(app)
      .post(`/api/v1/bills/${billId}/offline-payments`)
      .set('Authorization', `Bearer ${tenant1.token}`)
      .send({
        amountPaise: 500000,
        paymentMethod: 'DIRECT_UPI',
        transactionId: 'UTR-PARTIAL-001'
      });
    expect(rep1.status).toBe(201);
    expect(rep1.body.data.status).toBe('PENDING_VERIFICATION');
    const pay1Id = rep1.body.data.paymentId as string;

    const beforeVerify = await request(app)
      .get(`/api/v1/bills/${billId}`)
      .set('Authorization', `Bearer ${tenant1.token}`);
    expect(beforeVerify.body.data.bill.balancePaise).toBe(1200000);

    // Owner B cannot verify Owner A's payment
    const crossVerify = await request(app)
      .post(`/api/v1/bills/payments/${pay1Id}/verify`)
      .set('Authorization', `Bearer ${ownerB.token}`)
      .send({ action: 'APPROVED' });
    expect(crossVerify.status).toBe(404);

    // Owner A approves Payment 1 -> balance becomes 700,000 (PARTIALLY_PAID)
    const verify1 = await request(app)
      .post(`/api/v1/bills/payments/${pay1Id}/verify`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ action: 'APPROVED' });
    expect(verify1.status).toBe(200);
    expect(verify1.body.data.bill.status).toBe('PARTIALLY_PAID');
    expect(verify1.body.data.bill.paidAmountPaise).toBe(500000);
    expect(verify1.body.data.bill.balancePaise).toBe(700000);

    // Receipt PDF becomes available for confirmed Payment 1
    const rcptPdf = await request(app)
      .get(`/api/v1/bills/payments/${pay1Id}/receipt/pdf`)
      .set('Authorization', `Bearer ${tenant1.token}`);
    expect(rcptPdf.status).toBe(200);
    expect(Buffer.from(rcptPdf.body).subarray(0, 4).toString()).toBe('%PDF');

    // Overpayment protection: trying to pay 800,000 when balance is 700,000 fails
    const overpay = await request(app)
      .post(`/api/v1/bills/${billId}/record-offline-payment`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ amountPaise: 800000, paymentMethod: 'CASH' });
    expect(overpay.status).toBe(409);
    expect(overpay.body.error.code).toBe('OVERPAYMENT_NOT_ALLOWED');

    // Payment 2: ₹4,000 (400,000 paise) -> balance becomes 300,000
    const pay2 = await request(app)
      .post(`/api/v1/bills/${billId}/record-offline-payment`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ amountPaise: 400000, paymentMethod: 'CASH' });
    expect(pay2.status).toBe(201);
    expect(pay2.body.data.bill.status).toBe('PARTIALLY_PAID');
    expect(pay2.body.data.bill.balancePaise).toBe(300000);

    // Payment 3 (Final): ₹3,000 (300,000 paise) -> status becomes PAID
    const pay3 = await request(app)
      .post(`/api/v1/bills/${billId}/record-offline-payment`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ amountPaise: 300000, paymentMethod: 'BANK_TRANSFER', referenceNumber: 'NEFT-FINAL' });
    expect(pay3.status).toBe(201);
    expect(pay3.body.data.bill.status).toBe('PAID');
    expect(pay3.body.data.bill.balancePaise).toBe(0);

    // 4. Bulk generate June 2026 bills anchored to 15th joining day (and skip duplicate run)
    const bulk1 = await request(app)
      .post('/api/v1/bills/bulk-generate')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ propertyId, billingYear: 2026, billingMonth: 6, publishImmediately: false });
    expect(bulk1.status).toBe(201);
    expect(bulk1.body.data.generatedCount).toBe(1);

    const bulk2 = await request(app)
      .post('/api/v1/bills/bulk-generate')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ propertyId, billingYear: 2026, billingMonth: 6, publishImmediately: false });
    expect(bulk2.status).toBe(201);
    expect(bulk2.body.data.generatedCount).toBe(0);
    expect(bulk2.body.data.skippedCount).toBe(1);

    // 5. Scheduled due-date sweep skips before July 15 and generates a single DRAFT on July 15
    const beforeDue = await sweepDueRecurringBills('2026-07-14');
    expect(beforeDue.generatedCount).toBe(0);
    const onDue = await sweepDueRecurringBills('2026-07-15');
    expect(onDue.generatedCount).toBe(1);
    const repeatOnDue = await sweepDueRecurringBills('2026-07-16');
    expect(repeatOnDue.generatedCount).toBe(0);
  });
});
