import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const testDbFile = path.resolve(__dirname, '..', `.test-notif-mnt-${Date.now()}.db`);

process.env.NODE_ENV = 'test';
process.env.TURSO_DATABASE_URL = `file:${testDbFile}`;
process.env.TURSO_AUTH_TOKEN = '';
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';

const { runMigrations } = await import('../../database/scripts/migrate.mjs');
const { createApp } = await import('../src/app.js');
const { closeDb } = await import('../src/config/database.js');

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

describe('Automated Reminders, Maintenance & Messaging (Milestone 11)', () => {
  const app = createApp();
  let ownerA: { token: string; userId: string };
  let tenant1: { token: string; userId: string };
  let tenant2: { token: string; userId: string };

  beforeAll(async () => {
    await runMigrations({ overrideUrl: `file:${testDbFile}`, quiet: true });
    ownerA = await registerUser(app, 'ownera.nm@aashryahub.example', 'OWNER', 'Owner NM');
    tenant1 = await registerUser(app, 'tenant1.nm@aashryahub.example', 'TENANT', 'Tenant NM 1');
    tenant2 = await registerUser(app, 'tenant2.nm@aashryahub.example', 'TENANT', 'Tenant NM 2');
  });

  afterAll(async () => {
    await closeDb();
    await fs.rm(testDbFile, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-wal`, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-shm`, { force: true }).catch(() => {});
  });

  it('runs deduplicated reminders reflecting partial payments, stops after full payment, and handles maintenance & messaging with isolation', async () => {
    const prop = await request(app)
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        category: 'RESIDENTIAL',
        propertySubtype: 'APARTMENT',
        name: 'Kaveri Heights',
        addressLine1: 'Kalyani Nagar',
        city: 'Pune',
        state: 'Maharashtra',
        postalCode: '411006'
      });
    const unit = await request(app)
      .post('/api/v1/units')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ propertyId: prop.body.data.property.id, unitCode: '402', monthlyRentPaise: 1000000 });
    const ten = await request(app)
      .post('/api/v1/tenancies/assign')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        unitId: unit.body.data.unit.id,
        tenantId: tenant1.userId,
        joiningDate: '2026-05-01',
        leaseEndDate: '2026-06-25'
      });
    const tenancyId = ten.body.data.tenancy.id as string;

    // 1. Publish a bill due 2026-06-01 -> triggers BILL_PUBLISHED notification for Tenant 1
    const bill = await request(app)
      .post('/api/v1/bills')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        tenancyId,
        billingPeriodStart: '2026-05-01',
        billingPeriodEnd: '2026-05-31',
        dueDate: '2026-06-01',
        includeBaseRent: true,
        includeMaintenance: false,
        publishImmediately: true
      });
    const billId = bill.body.data.bill.id as string;

    // Partial payment of ₹4,000 leaves ₹6,000 outstanding
    await request(app)
      .post(`/api/v1/bills/${billId}/record-offline-payment`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ amountPaise: 400000, paymentMethod: 'CASH' });

    // 2. Run reminder sweep 5 days before due date (2026-05-27) -> sends rent reminder showing ₹6,000 remaining
    const sweep1 = await request(app)
      .post('/api/v1/notifications/reminders/run')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ referenceDate: '2026-05-27' });
    expect(sweep1.status).toBe(200);
    expect(sweep1.body.data.rentRemindersSent).toBe(1);

    // Re-running on same day is deduplicated
    const sweepDup = await request(app)
      .post('/api/v1/notifications/reminders/run')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ referenceDate: '2026-05-27' });
    expect(sweepDup.body.data.rentRemindersSent).toBe(0);
    expect(sweepDup.body.data.duplicatesSkipped).toBe(1);

    const tenantNotifs = await request(app)
      .get('/api/v1/notifications')
      .set('Authorization', `Bearer ${tenant1.token}`);
    expect(tenantNotifs.status).toBe(200);
    const remItem = tenantNotifs.body.data.items.find((n: { category: string }) => n.category === 'RENT_DUE');
    expect(remItem.body).toContain('6,000');

    // Pay remaining ₹6,000 -> bill is PAID -> reminder sweep on due date (2026-06-01) sends 0 rent reminders!
    await request(app)
      .post(`/api/v1/bills/${billId}/record-offline-payment`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ amountPaise: 600000, paymentMethod: 'CASH' });

    const sweepPaid = await request(app)
      .post('/api/v1/notifications/reminders/run')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ referenceDate: '2026-06-01' });
    expect(sweepPaid.body.data.rentRemindersSent).toBe(0);

    // 3. WhatsApp consent check in delivery logs (without consent -> SKIPPED; with consent -> DEMO_SIMULATED)
    const logs = await request(app)
      .get('/api/v1/notifications/delivery-logs')
      .set('Authorization', `Bearer ${ownerA.token}`);
    const skippedWa = logs.body.data.logs.find((l: { channel: string }) => l.channel === 'WHATSAPP');
    expect(skippedWa.status).toBe('SKIPPED');

    await request(app)
      .put('/api/v1/notifications/preferences')
      .set('Authorization', `Bearer ${tenant1.token}`)
      .send({ whatsappEnabled: true, whatsappConsentGranted: true });

    // 4. Maintenance workflow + isolation
    const mnt = await request(app)
      .post('/api/v1/maintenance')
      .set('Authorization', `Bearer ${tenant1.token}`)
      .send({
        tenancyId,
        category: 'PLUMBING',
        title: 'Kitchen sink leak',
        description: 'Water dripping under the sink trap.',
        priority: 'HIGH'
      });
    expect(mnt.status).toBe(201);
    const reqId = mnt.body.data.request.id as string;

    const crossMnt = await request(app)
      .get(`/api/v1/maintenance/${reqId}`)
      .set('Authorization', `Bearer ${tenant2.token}`);
    expect(crossMnt.status).toBe(403);

    const mntUpd = await request(app)
      .patch(`/api/v1/maintenance/${reqId}`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        status: 'RESOLVED',
        assignedToName: 'Ramesh Plumber',
        resolutionNotes: 'Replaced PVC trap'
      });
    expect(mntUpd.status).toBe(200);
    expect(mntUpd.body.data.request.status).toBe('RESOLVED');
    expect(mntUpd.body.data.request.activityHistory.length).toBe(2);

    // 5. Messaging + isolation
    const conv = await request(app)
      .post('/api/v1/messages/conversations')
      .set('Authorization', `Bearer ${tenant1.token}`)
      .send({ tenancyId, subject: 'Rent & Sink Query' });
    expect(conv.status).toBe(201);
    const convId = conv.body.data.conversation.id as string;

    const msg = await request(app)
      .post(`/api/v1/messages/conversations/${convId}/messages`)
      .set('Authorization', `Bearer ${tenant1.token}`)
      .send({ body: 'Sink repair is complete, thank you!', relatedMaintenanceId: reqId });
    expect(msg.status).toBe(201);

    // Tenant 2 cannot read or post in Tenant 1's conversation
    const crossMsg = await request(app)
      .get(`/api/v1/messages/conversations/${convId}`)
      .set('Authorization', `Bearer ${tenant2.token}`);
    expect(crossMsg.status).toBe(403);
  });
});
