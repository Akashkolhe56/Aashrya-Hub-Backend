import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const testDbFile = path.resolve(__dirname, '..', `.test-mobile-compat-${Date.now()}.db`);

process.env.NODE_ENV = 'test';
process.env.TURSO_DATABASE_URL = `file:${testDbFile}`;
process.env.TURSO_AUTH_TOKEN = '';
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';
process.env.PAYMENT_DEMO_MODE = 'true';
process.env.STORAGE_PROVIDER = 'demo';

const { runMigrations } = await import('../../database/scripts/migrate.mjs');
const { createApp } = await import('../src/app.js');
const { closeDb } = await import('../src/config/database.js');

describe('Phase 2: Complete Flutter Mobile App <-> Backend API Compatibility (Isolated Test DB)', () => {
  const app = createApp();
  let ownerToken = '';
  let ownerRefresh = '';
  let tenantToken = '';

  beforeAll(async () => {
    await runMigrations({ overrideUrl: `file:${testDbFile}`, quiet: true });

    // 1. Mobile Owner Registration + OTP Verification + Login + Refresh
    const oReg = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Mobile Owner',
      role: 'OWNER',
      email: 'mobile.owner@aashryahub.example',
      password: 'Password123!',
      verificationChannel: 'EMAIL',
      clientType: 'mobile'
    });
    expect(oReg.status).toBe(201);

    const oVer = await request(app).post('/api/v1/auth/otp/verify').send({
      targetType: 'EMAIL',
      targetValue: 'mobile.owner@aashryahub.example',
      purpose: 'REGISTER',
      code: oReg.body.data.verification.demoOtp,
      clientType: 'mobile'
    });
    expect(oVer.status).toBe(200);

    const oLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'mobile.owner@aashryahub.example',
      password: 'Password123!',
      clientType: 'mobile'
    });
    expect(oLogin.status).toBe(200);
    expect(oLogin.body.data.accessToken).toBeTruthy();
    expect(oLogin.body.data.refreshToken).toBeTruthy();
    expect(oLogin.body.data.user.profile.fullName).toBe('Mobile Owner');
    ownerToken = oLogin.body.data.accessToken;
    ownerRefresh = oLogin.body.data.refreshToken;

    const refreshRes = await request(app).post('/api/v1/auth/refresh').send({
      refreshToken: ownerRefresh,
      clientType: 'mobile'
    });
    expect(refreshRes.status).toBe(200);
    ownerToken = refreshRes.body.data.accessToken;

    // 2. Mobile Tenant Registration + OTP Verification
    const tReg = await request(app).post('/api/v1/auth/register').send({
      fullName: 'Mobile Tenant',
      role: 'TENANT',
      email: 'mobile.tenant@aashryahub.example',
      password: 'Password123!',
      verificationChannel: 'EMAIL',
      clientType: 'mobile'
    });
    const tVer = await request(app).post('/api/v1/auth/otp/verify').send({
      targetType: 'EMAIL',
      targetValue: 'mobile.tenant@aashryahub.example',
      purpose: 'REGISTER',
      code: tReg.body.data.verification.demoOtp,
      clientType: 'mobile'
    });
    tenantToken = tVer.body.data.session.accessToken;
  });

  afterAll(async () => {
    await closeDb();
    await fs.rm(testDbFile, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-wal`, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-shm`, { force: true }).catch(() => {});
  });

  it('exercises all Owner & Tenant mobile screens end-to-end against real backend endpoints', async () => {
    // Property & Unit creation matching exact Flutter payloads
    const propRes = await request(app)
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        name: 'Aashrya Mobile Heights',
        category: 'RESIDENTIAL',
        propertySubtype: 'APARTMENT',
        addressLine1: '100 Feet Road',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560001',
        country: 'IN'
      });
    expect(propRes.status).toBe(201);
    const propertyId = propRes.body.data.property.id as string;

    const unitRes = await request(app)
      .post('/api/v1/units')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        propertyId,
        unitCode: 'M-101',
        monthlyRentPaise: 1200000,
        securityDepositPaise: 2400000
      });
    expect(unitRes.status).toBe(201);
    const inviteCode = unitRes.body.data.unit.activeInvitationCode as string;

    // Tenant Preview + Join + Owner Approve
    const prevRes = await request(app)
      .get(`/api/v1/invitations/preview/${inviteCode}`)
      .set('Authorization', `Bearer ${tenantToken}`);
    expect(prevRes.status).toBe(200);
    expect(prevRes.body.data.unit.unitCode).toBe('M-101');

    const joinRes = await request(app)
      .post('/api/v1/invitations/join')
      .set('Authorization', `Bearer ${tenantToken}`)
      .send({
        invitationCode: inviteCode,
        joiningDate: '2026-06-01',
        occupantsCount: 1
      });
    expect(joinRes.status).toBe(201);
    const tenancyId = joinRes.body.data.tenancyId as string;

    const appRes = await request(app)
      .post(`/api/v1/tenancies/${tenancyId}/approve`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({});
    expect(appRes.status).toBe(200);

    // Owner Rent Collection Setup (Flow B)
    const gwSetup = await request(app)
      .post('/api/v1/payment-collection/setup')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        accountHolderName: 'Mobile Owner',
        bankAccountNumber: '123456789012',
        bankIfsc: 'HDFC0000104',
        bankName: 'HDFC Bank',
        upiId: 'mobileowner@okhdfcbank'
      });
    expect(gwSetup.status).toBe(200);

    const gwStatus = await request(app)
      .get('/api/v1/payment-collection/status')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(gwStatus.status).toBe(200);
    expect(gwStatus.body.data.account.bankAccountLast4).toBe('9012');

    // Bulk Bill Generation (billingYear + billingMonth) + Publish + Tenant Offline Proof + UPI Order
    const bulkRes = await request(app)
      .post('/api/v1/bills/bulk-generate')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        billingYear: 2026,
        billingMonth: 6,
        includeMaintenance: true,
        publishImmediately: true
      });
    expect(bulkRes.status).toBe(201);

    const tBills = await request(app)
      .get('/api/v1/bills/my')
      .set('Authorization', `Bearer ${tenantToken}`);
    expect(tBills.status).toBe(200);
    expect(tBills.body.data.bills.length).toBeGreaterThanOrEqual(1);
    const billId = tBills.body.data.bills[0].id as string;

    const upiOrder = await request(app)
      .post('/api/v1/payments/rent/orders')
      .set('Authorization', `Bearer ${tenantToken}`)
      .send({
        billId,
        amountPaise: 500000,
        paymentChannel: 'UPI_INTENT'
      });
    expect(upiOrder.status).toBe(201);
    expect(upiOrder.body.data.checkout.upiIntentUri).toContain('upi://pay?');

    const offProof = await request(app)
      .post(`/api/v1/bills/${billId}/offline-payments`)
      .set('Authorization', `Bearer ${tenantToken}`)
      .send({
        amountPaise: 200000,
        paymentMethod: 'DIRECT_UPI',
        referenceNumber: 'UTR-MOBILE-001'
      });
    expect(offProof.status).toBe(201);

    // Expenses (Owner only — Tenant blocked)
    const cats = await request(app)
      .get('/api/v1/expenses/categories')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(cats.status).toBe(200);

    const tenantExpBlock = await request(app)
      .get('/api/v1/expenses')
      .set('Authorization', `Bearer ${tenantToken}`);
    expect(tenantExpBlock.status).toBe(403);

    const expCreate = await request(app)
      .post('/api/v1/expenses')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        propertyId,
        categoryId: cats.body.data.categories[0].id,
        amountPaise: 150000,
        expenseDate: '2026-06-05',
        paymentMethod: 'UPI',
        description: 'Motor pump coil service'
      });
    expect(expCreate.status).toBe(201);

    const expList = await request(app)
      .get('/api/v1/expenses')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(expList.status).toBe(200);
    expect(expList.body.data.totalAmountPaise).toBe(150000);

    // Maintenance (Tenant creates -> Owner updates -> Comments posted)
    const mntCreate = await request(app)
      .post('/api/v1/maintenance')
      .set('Authorization', `Bearer ${tenantToken}`)
      .send({
        tenancyId,
        category: 'PLUMBING',
        priority: 'HIGH',
        title: 'Kitchen sink leak',
        description: 'Water dripping below main valve'
      });
    expect(mntCreate.status).toBe(201);
    const requestId = mntCreate.body.data.request.id as string;

    const mntPatch = await request(app)
      .patch(`/api/v1/maintenance/${requestId}`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ status: 'IN_PROGRESS' });
    expect(mntPatch.status).toBe(200);

    const mntComment = await request(app)
      .post(`/api/v1/maintenance/${requestId}/comments`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ message: 'Technician scheduled tomorrow' });
    expect(mntComment.status).toBe(201);
    expect(mntComment.body.data.request.activityHistory.length).toBeGreaterThanOrEqual(1);

    // Messaging (Conversation + Send + Fetch)
    const convCreate = await request(app)
      .post('/api/v1/messages/conversations')
      .set('Authorization', `Bearer ${tenantToken}`)
      .send({ tenancyId, subject: 'Rent & Maintenance' });
    expect(convCreate.status).toBe(201);
    const convId = convCreate.body.data.conversation.id as string;

    const msgSend = await request(app)
      .post(`/api/v1/messages/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ body: 'Received your update, thank you.' });
    expect(msgSend.status).toBe(201);

    // Security Deposit Ledger (Owner records RECEIVED entry -> Tenant views read-only -> Tenant blocked from mutating)
    const depList = await request(app)
      .get('/api/v1/deposits')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(depList.status).toBe(200);
    const depositId = depList.body.data.items[0].id as string;

    const depTx = await request(app)
      .post(`/api/v1/deposits/${depositId}/transactions`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        transactionType: 'RECEIVED',
        amountPaise: 2400000,
        description: 'Move-in security deposit collected'
      });
    expect(depTx.status).toBe(201);

    const tenantDepMutBlock = await request(app)
      .post(`/api/v1/deposits/${depositId}/transactions`)
      .set('Authorization', `Bearer ${tenantToken}`)
      .send({
        transactionType: 'REFUND',
        amountPaise: 100000,
        description: 'Unauthorized self-refund'
      });
    expect(tenantDepMutBlock.status).toBe(403);

    const tenantDepView = await request(app)
      .get('/api/v1/deposits/my')
      .set('Authorization', `Bearer ${tenantToken}`);
    expect(tenantDepView.status).toBe(200);
    expect(tenantDepView.body.data.deposits[0].availableHeldPaise).toBe(2400000);

    // Documents & Sync Status
    const syncRes = await request(app)
      .get('/api/v1/sync/status')
      .set('Authorization', `Bearer ${tenantToken}`);
    expect(syncRes.status).toBe(200);
  });
});
