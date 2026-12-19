import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const testDbFile = path.resolve(__dirname, '..', `.test-sync-${Date.now()}.db`);

process.env.NODE_ENV = 'test';
process.env.TURSO_DATABASE_URL = `file:${testDbFile}`;
process.env.TURSO_AUTH_TOKEN = '';
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';
process.env.PAYMENT_RENT_PROVIDER = 'demo';
process.env.PAYMENT_DEMO_MODE = 'true';

const { runMigrations } = await import('../../database/scripts/migrate.mjs');
const { createApp } = await import('../src/app.js');
const { closeDb } = await import('../src/config/database.js');
const { signDemoWebhookPayload } = await import('../src/integrations/payments/demoGateway.adapter.js');

async function verifyAccount(app: ReturnType<typeof createApp>, email: string, role: 'OWNER' | 'TENANT', fullName: string) {
  const reg = await request(app).post('/api/v1/auth/register').send({
    email,
    password: 'Password123!',
    fullName,
    role,
    clientType: 'mobile'
  });
  expect(reg.status).toBe(201);

  const verify = await request(app).post('/api/v1/auth/otp/verify').send({
    targetType: 'EMAIL',
    targetValue: email,
    purpose: 'REGISTER',
    code: reg.body.data.verification.demoOtp,
    clientType: 'mobile'
  });
  expect(verify.status).toBe(200);
  return {
    userId: verify.body.data.session.user.id as string,
    mobileToken: verify.body.data.session.accessToken as string
  };
}

describe('Cross-Platform Synchronization: Web + Mobile Shared State & SSE (Milestone 16)', () => {
  const app = createApp();
  let ownerA: { userId: string; mobileToken: string };
  let ownerB: { userId: string; mobileToken: string };
  let tenantA: { userId: string; mobileToken: string };

  beforeAll(async () => {
    await runMigrations({ overrideUrl: `file:${testDbFile}`, quiet: true });
    ownerA = await verifyAccount(app, 'ownera.sync@aashryahub.example', 'OWNER', 'Sync Owner A');
    ownerB = await verifyAccount(app, 'ownerb.sync@aashryahub.example', 'OWNER', 'Sync Owner B');
    tenantA = await verifyAccount(app, 'tenanta.sync@aashryahub.example', 'TENANT', 'Sync Tenant A');
  });

  afterAll(async () => {
    await closeDb();
    await fs.rm(testDbFile, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-wal`, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-shm`, { force: true }).catch(() => {});
  });

  it('synchronizes shared Owner & Tenant state immediately across Web (cookies+CSRF) and Mobile (Bearer) sessions', async () => {
    // 1. Same Owner A logs into Web client using HTTP-only cookies + CSRF token
    const webOwnerAgent = request.agent(app);
    const webLogin = await webOwnerAgent.post('/api/v1/auth/login').send({
      identifier: 'ownera.sync@aashryahub.example',
      password: 'Password123!',
      clientType: 'web'
    });
    expect(webLogin.status).toBe(200);
    const ownerCsrf = webLogin.body.data.csrfToken as string;
    expect(ownerCsrf).toBeTruthy();

    // Also verify Web Owner A session coexists cleanly with Mobile Bearer Owner A session
    const webMe = await webOwnerAgent.get('/api/v1/auth/me');
    const mobileMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${ownerA.mobileToken}`);
    expect(webMe.body.data.user.id).toBe(ownerA.userId);
    expect(mobileMe.body.data.user.id).toBe(ownerA.userId);

    // 2. Owner creates a property & unit via Web session
    const propRes = await webOwnerAgent
      .post('/api/v1/properties')
      .set('X-CSRF-Token', ownerCsrf)
      .send({
        category: 'RESIDENTIAL',
        propertySubtype: 'APARTMENT',
        name: 'Kaveri Heights',
        addressLine1: '12th Main Indiranagar',
        city: 'Bengaluru',
        state: 'Karnataka',
        postalCode: '560038'
      });
    expect(propRes.status).toBe(201);
    const propertyId = propRes.body.data.property.id as string;

    // Mobile Owner sees the newly created property immediately
    const mobileProps = await request(app)
      .get('/api/v1/properties')
      .set('Authorization', `Bearer ${ownerA.mobileToken}`);
    expect(mobileProps.status).toBe(200);
    expect(mobileProps.body.data.items.some((p: { id: string }) => p.id === propertyId)).toBe(true);

    const unitRes = await webOwnerAgent
      .post('/api/v1/units')
      .set('X-CSRF-Token', ownerCsrf)
      .send({
        propertyId,
        unitCode: 'Room 204',
        monthlyRentPaise: 1000000,
        securityDepositPaise: 2000000
      });
    expect(unitRes.status).toBe(201);
    const inviteCode = unitRes.body.data.unit.activeInvitationCode as string;

    // 3. Tenant submits joining request on Mobile -> Web Owner sees & approves -> Mobile Tenant reflects ACTIVE
    const mobileJoin = await request(app)
      .post('/api/v1/invitations/join')
      .set('Authorization', `Bearer ${tenantA.mobileToken}`)
      .send({
        invitationCode: inviteCode,
        joiningDate: '2026-06-01',
        occupantsCount: 1
      });
    expect(mobileJoin.status).toBe(201);
    const tenancyId = mobileJoin.body.data.tenancyId as string;

    const webApprove = await webOwnerAgent
      .post(`/api/v1/tenancies/${tenancyId}/approve`)
      .set('X-CSRF-Token', ownerCsrf)
      .send({});
    expect(webApprove.status).toBe(200);

    const mobileTenantTenancies = await request(app)
      .get('/api/v1/tenancies/my')
      .set('Authorization', `Bearer ${tenantA.mobileToken}`);
    expect(mobileTenantTenancies.status).toBe(200);
    expect(mobileTenantTenancies.body.data.tenancies[0].status).toBe('ACTIVE');

    // 4. Owner configures Flow B payment collection & creates/publishes ₹10,000 bill on Mobile
    const gwSetup = await request(app)
      .post('/api/v1/payment-collection/setup')
      .set('Authorization', `Bearer ${ownerA.mobileToken}`)
      .send({
        accountHolderName: 'Sync Owner A',
        bankAccountNumber: '999988887777',
        bankIfsc: 'HDFC0000104',
        bankName: 'HDFC Bank',
        upiId: 'ownera@okhdfcbank'
      });
    expect(gwSetup.status).toBe(200);

    const mobileBillRes = await request(app)
      .post('/api/v1/bills')
      .set('Authorization', `Bearer ${ownerA.mobileToken}`)
      .send({
        tenancyId,
        billingPeriodStart: '2026-06-01',
        billingPeriodEnd: '2026-06-30',
        dueDate: '2026-07-01',
        includeBaseRent: true,
        includeMaintenance: false,
        publishImmediately: true
      });
    expect(mobileBillRes.status).toBe(201);
    const billId = mobileBillRes.body.data.bill.id as string;

    // 5. Same Tenant logs into Web Portal and pays ₹4,000 partially via Mobile while Web Owner verifies updated ledger
    const webTenantAgent = request.agent(app);
    const tWebLogin = await webTenantAgent.post('/api/v1/auth/login').send({
      identifier: 'tenanta.sync@aashryahub.example',
      password: 'Password123!',
      clientType: 'web'
    });
    expect(tWebLogin.status).toBe(200);

    const webTenantBillsBefore = await webTenantAgent.get('/api/v1/bills/my');
    expect(webTenantBillsBefore.body.data.bills[0].balancePaise).toBe(1000000);

    const mobileOrder = await request(app)
      .post('/api/v1/payments/rent/orders')
      .set('Authorization', `Bearer ${tenantA.mobileToken}`)
      .send({
        billId,
        amountPaise: 400000,
        paymentChannel: 'UPI_INTENT'
      });
    expect(mobileOrder.status).toBe(201);
    const orderCode = mobileOrder.body.data.orderCode as string;

    const webhookPayload = JSON.stringify({
      eventId: `evt_sync_${Date.now()}`,
      eventType: 'PAYMENT_PAID',
      orderCode,
      amountPaise: 400000,
      currency: 'INR',
      paymentMethod: 'UPI_INTENT',
      providerPaymentId: 'pay_sync_01'
    });
    const sig = signDemoWebhookPayload(webhookPayload);

    const whRes = await request(app)
      .post('/api/v1/payments/webhooks/demo')
      .set('Content-Type', 'application/json')
      .set('x-demo-signature', sig)
      .send(webhookPayload);
    expect(whRes.status).toBe(200);

    // Web Owner and Web Tenant immediately see PARTIALLY_PAID with ₹6,000 balance
    const webOwnerOverview = await webOwnerAgent.get('/api/v1/properties/portfolio/overview');
    expect(webOwnerOverview.status).toBe(200);
    expect(webOwnerOverview.body.data.totalCollectedPaise).toBe(400000);
    expect(webOwnerOverview.body.data.totalOutstandingPaise).toBe(600000);

    const webTenantSync = await webTenantAgent.get('/api/v1/sync/status');
    expect(webTenantSync.status).toBe(200);
    expect(webTenantSync.body.data.openBillsCount).toBe(1);
    expect(webTenantSync.body.data.outstandingPaise).toBe(600000);
  });

  it('delivers user-scoped SSE sync events only to the owning account and never leaks cross-Owner events', async () => {
    const server = http.createServer(app);
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') {
      server.close();
      throw new Error('Failed to bind ephemeral SSE port');
    }
    const baseUrl = `http://127.0.0.1:${address.port}`;

    const ownerAEvents: string[] = [];
    const ownerBEvents: string[] = [];
    const ctrlA = new AbortController();
    const ctrlB = new AbortController();

    async function readStream(token: string, collector: string[], signal: AbortSignal) {
      const response = await fetch(`${baseUrl}/api/v1/sync/stream`, {
        headers: { Authorization: `Bearer ${token}` },
        signal
      });
      expect(response.status).toBe(200);
      const reader = response.body!.getReader();
      const decoder = new TextDecoder();
      (async () => {
        try {
          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            collector.push(decoder.decode(value));
          }
        } catch {
          // Aborted cleanly at end of test
        }
      })();
    }

    try {
      await readStream(ownerA.mobileToken, ownerAEvents, ctrlA.signal);
      await readStream(ownerB.mobileToken, ownerBEvents, ctrlB.signal);
      await new Promise((r) => setTimeout(r, 100));

      const createRes = await request(app)
        .post('/api/v1/properties')
        .set('Authorization', `Bearer ${ownerA.mobileToken}`)
        .send({
          category: 'WAREHOUSE',
          propertySubtype: 'GODOWN',
          name: 'SSE Isolation Hub',
          addressLine1: 'Peenya Industrial Area',
          city: 'Bengaluru',
          state: 'Karnataka',
          postalCode: '560058',
          totalAreaValue: 10000,
          warehouseDetails: {
            totalArea: 10000,
            measurementUnit: 'SQFT'
          }
        });
      expect(createRes.status).toBe(201);

      await new Promise((r) => setTimeout(r, 150));

      const joinedA = ownerAEvents.join('\n');
      const joinedB = ownerBEvents.join('\n');
      expect(joinedA).toContain('event: sync');
      expect(joinedA).toContain('property.updated');
      expect(joinedB).not.toContain('property.updated');
    } finally {
      ctrlA.abort();
      ctrlB.abort();
      server.close();
    }
  });
});
