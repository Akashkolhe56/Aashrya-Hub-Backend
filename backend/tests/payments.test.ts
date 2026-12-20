import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const testDbFile = path.resolve(__dirname, '..', `.test-payments-${Date.now()}.db`);

process.env.NODE_ENV = 'test';
process.env.TURSO_DATABASE_URL = `file:${testDbFile}`;
process.env.TURSO_AUTH_TOKEN = '';
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';
process.env.PAYMENT_RENT_PROVIDER = 'demo';
process.env.PAYMENT_DEMO_MODE = 'true';
process.env.CASHFREE_WEBHOOK_SECRET = 'cf_test_secret_123';
process.env.RAZORPAY_WEBHOOK_SECRET = 'rzp_test_secret_123';

const { runMigrations } = await import('../../database/scripts/migrate.mjs');
const { createApp } = await import('../src/app.js');
const { closeDb } = await import('../src/config/database.js');
const { signDemoWebhookPayload } = await import('../src/integrations/payments/demoGateway.adapter.js');
const { CashfreeEasySplitAdapter } = await import('../src/integrations/payments/cashfreeEasySplit.adapter.js');
const { RazorpayRouteAdapter } = await import('../src/integrations/payments/razorpayRoute.adapter.js');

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

describe('Payment Gateway Abstraction, Flow B Rent Routing & Webhook Security (Milestone 9)', () => {
  const app = createApp();
  let ownerA: { token: string; userId: string };
  let ownerB: { token: string; userId: string };
  let tenant1: { token: string; userId: string };

  beforeAll(async () => {
    await runMigrations({ overrideUrl: `file:${testDbFile}`, quiet: true });
    ownerA = await registerUser(app, 'ownera.pay@aashryahub.example', 'OWNER', 'Owner Pay A');
    ownerB = await registerUser(app, 'ownerb.pay@aashryahub.example', 'OWNER', 'Owner Pay B');
    tenant1 = await registerUser(app, 'tenant1.pay@aashryahub.example', 'TENANT', 'Tenant Pay 1');
  });

  afterAll(async () => {
    await closeDb();
    await fs.rm(testDbFile, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-wal`, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-shm`, { force: true }).catch(() => {});
  });

  it('verifies Cashfree and Razorpay HMAC webhook signatures accurately', () => {
    const cf = new CashfreeEasySplitAdapter();
    const cfBody = Buffer.from(JSON.stringify({ type: 'PAYMENT_SUCCESS_WEBHOOK' }));
    const ts = '1760000000';
    const cfSig = crypto.createHmac('sha256', 'cf_test_secret_123').update(`${ts}${cfBody.toString('utf8')}`).digest('base64');
    expect(cf.verifyWebhookSignature(cfBody, { 'x-webhook-signature': cfSig, 'x-webhook-timestamp': ts })).toBe(true);
    expect(cf.verifyWebhookSignature(cfBody, { 'x-webhook-signature': 'bad', 'x-webhook-timestamp': ts })).toBe(false);

    const rzp = new RazorpayRouteAdapter();
    const rzpBody = Buffer.from(JSON.stringify({ event: 'payment.captured' }));
    const rzpSig = crypto.createHmac('sha256', 'rzp_test_secret_123').update(rzpBody).digest('hex');
    expect(rzp.verifyWebhookSignature(rzpBody, { 'x-razorpay-signature': rzpSig })).toBe(true);
    expect(rzp.verifyWebhookSignature(rzpBody, { 'x-razorpay-signature': 'bad' })).toBe(false);
  });

  it('onboards Owner settlement, routes Tenant UPI Intent/QR orders, enforces webhook signatures/idempotency/amount checks, and handles refunds', async () => {
    // 1. Setup Property, Unit, Tenancy, and ₹10,000 Published Bill
    const prop = await request(app)
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        category: 'COMMERCIAL',
        propertySubtype: 'RETAIL_SHOP',
        name: 'Pay Arcade',
        addressLine1: 'JM Road',
        city: 'Pune',
        state: 'Maharashtra',
        postalCode: '411004'
      });
    const unit = await request(app)
      .post('/api/v1/units')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ propertyId: prop.body.data.property.id, unitCode: 'Shop 1', monthlyRentPaise: 1000000 });
    const ten = await request(app)
      .post('/api/v1/tenancies/assign')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ unitId: unit.body.data.unit.id, tenantId: tenant1.userId, joiningDate: '2026-05-01' });

    const billRes = await request(app)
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
    const billId = billRes.body.data.bill.id as string;

    // 2. Before Owner A sets up payment collection, Tenant order creation is blocked
    const noGwOrder = await request(app)
      .post('/api/v1/payments/rent/orders')
      .set('Authorization', `Bearer ${tenant1.token}`)
      .send({ billId, amountPaise: 500000, paymentChannel: 'UPI_INTENT' });
    expect(noGwOrder.status).toBe(409);
    expect(noGwOrder.body.error.code).toBe('OWNER_GATEWAY_NOT_READY');

    // 3. Owner A completes payment collection setup; full bank account number is masked
    const setupRes = await request(app)
      .post('/api/v1/payment-collection/setup')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        accountHolderName: 'Owner Pay A',
        bankAccountNumber: '123456789012',
        bankIfsc: 'HDFC0000104',
        bankName: 'HDFC Bank',
        upiId: 'ownera@okhdfcbank'
      });
    expect(setupRes.status).toBe(200);
    expect(setupRes.body.data.account.isGatewayVerified).toBe(true);
    expect(setupRes.body.data.account.bankAccountLast4).toBe('9012');
    expect(JSON.stringify(setupRes.body)).not.toContain('123456789012');

    // 4. Tenant creates partial UPI_INTENT order for ₹5,000 (500,000 paise) routed to Owner A
    const order1 = await request(app)
      .post('/api/v1/payments/rent/orders')
      .set('Authorization', `Bearer ${tenant1.token}`)
      .send({ billId, amountPaise: 500000, paymentChannel: 'UPI_INTENT' });
    expect(order1.status).toBe(201);
    expect(order1.body.data.ownerId).toBe(ownerA.userId);
    expect(order1.body.data.checkout.upiIntentUri).toContain('upi://pay?');
    expect(order1.body.data.checkout.mode).toBe('DEMO_SIMULATED');
    const order1Code = order1.body.data.orderCode as string;
    const order1Id = order1.body.data.orderId as string;

    // 4b. Order status polling works for Tenant & Owner, and blocks cross-Owner access
    const orderPollTenant = await request(app)
      .get(`/api/v1/payments/rent/orders/${order1Id}`)
      .set('Authorization', `Bearer ${tenant1.token}`);
    expect(orderPollTenant.status).toBe(200);
    expect(orderPollTenant.body.data.order.status).toBe('PENDING');

    const orderPollCrossOwner = await request(app)
      .get(`/api/v1/payments/rent/orders/${order1Id}`)
      .set('Authorization', `Bearer ${ownerB.token}`);
    expect(orderPollCrossOwner.status).toBe(404);

    // 5. Invalid webhook signature is rejected (401) and leaves bill untouched
    const badSig = await request(app)
      .post('/api/v1/payments/webhooks/demo')
      .set('x-demo-signature', '0000deadbeef')
      .send({
        eventId: 'evt_bad_sig',
        eventType: 'PAYMENT_PAID',
        orderCode: order1Code,
        amountPaise: 500000,
        currency: 'INR'
      });
    expect(badSig.status).toBe(401);

    // 6. Amount tampering with valid signature is rejected (400 AMOUNT_MISMATCH)
    const tamperedPayload = JSON.stringify({
      eventId: 'evt_tamper_amt',
      eventType: 'PAYMENT_PAID',
      orderCode: order1Code,
      amountPaise: 100, // tampered!
      currency: 'INR'
    });
    const tamperRes = await request(app)
      .post('/api/v1/payments/webhooks/demo')
      .set('Content-Type', 'application/json')
      .set('x-demo-signature', signDemoWebhookPayload(tamperedPayload))
      .send(tamperedPayload);
    expect(tamperRes.status).toBe(400);
    expect(tamperRes.body.error.code).toBe('AMOUNT_MISMATCH');

    // 7. Valid signed webhook confirms ₹5,000 -> bill PARTIALLY_PAID, settlement created
    const validPayload = JSON.stringify({
      eventId: 'evt_valid_1',
      eventType: 'PAYMENT_PAID',
      orderCode: order1Code,
      amountPaise: 500000,
      currency: 'INR',
      paymentMethod: 'UPI_INTENT'
    });
    const validWh = await request(app)
      .post('/api/v1/payments/webhooks/demo')
      .set('Content-Type', 'application/json')
      .set('x-demo-signature', signDemoWebhookPayload(validPayload))
      .send(validPayload);
    expect(validWh.status).toBe(200);
    expect(validWh.body.data.billStatus).toBe('PARTIALLY_PAID');
    expect(validWh.body.data.remainingBalancePaise).toBe(500000);
    const payment1Id = validWh.body.data.paymentId as string;

    // 8. Duplicate webhook replay returns duplicate: true without double-crediting
    const dupWh = await request(app)
      .post('/api/v1/payments/webhooks/demo')
      .set('Content-Type', 'application/json')
      .set('x-demo-signature', signDemoWebhookPayload(validPayload))
      .send(validPayload);
    expect(dupWh.status).toBe(200);
    expect(dupWh.body.data.duplicate).toBe(true);

    // 9. Final ₹5,000 via UPI_QR completes bill -> PAID
    const order2 = await request(app)
      .post('/api/v1/payments/rent/orders')
      .set('Authorization', `Bearer ${tenant1.token}`)
      .send({ billId, amountPaise: 500000, paymentChannel: 'UPI_QR' });
    expect(order2.status).toBe(201);
    expect(order2.body.data.checkout.upiQrData).toContain('upi://pay?');

    const simFinal = await request(app)
      .post('/api/v1/payments/demo-simulate-webhook')
      .set('Authorization', `Bearer ${tenant1.token}`)
      .send({ orderCode: order2.body.data.orderCode, eventType: 'PAYMENT_PAID', paymentMethod: 'UPI_QR' });
    expect(simFinal.status).toBe(200);
    expect(simFinal.body.data.billStatus).toBe('PAID');
    expect(simFinal.body.data.remainingBalancePaise).toBe(0);

    // 10. Settlements & Cross-Owner refund isolation
    const settlements = await request(app)
      .get('/api/v1/payment-collection/settlements')
      .set('Authorization', `Bearer ${ownerA.token}`);
    expect(settlements.status).toBe(200);
    expect(settlements.body.data.settlements.length).toBe(2);

    const crossRefund = await request(app)
      .post(`/api/v1/payments/${payment1Id}/refunds`)
      .set('Authorization', `Bearer ${ownerB.token}`)
      .send({ amountPaise: 100000, reason: 'Unauthorized refund attempt' });
    expect(crossRefund.status).toBe(404);

    const refundOk = await request(app)
      .post(`/api/v1/payments/${payment1Id}/refunds`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ amountPaise: 100000, reason: 'Security adjustment' });
    expect(refundOk.status).toBe(201);
    expect(refundOk.body.data.paymentStatus).toBe('PARTIALLY_REFUNDED');
  });
});
