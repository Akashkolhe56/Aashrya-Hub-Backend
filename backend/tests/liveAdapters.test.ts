import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const testDbFile = path.resolve(__dirname, '..', `.test-live-adapters-${Date.now()}.db`);

process.env.NODE_ENV = 'test';
process.env.TURSO_DATABASE_URL = `file:${testDbFile}`;
process.env.TURSO_AUTH_TOKEN = '';

const { runMigrations } = await import('../../database/scripts/migrate.mjs');
const { closeDb, getDb } = await import('../src/config/database.js');
const { env } = await import('../src/config/env.js');
const { dispatchOtp } = await import('../src/integrations/notifications/otpDispatcher.js');
const { dispatchMultiChannelNotification } = await import('../src/integrations/notifications/channelDispatchers.js');
const { CashfreeEasySplitAdapter } = await import('../src/integrations/payments/cashfreeEasySplit.adapter.js');
const { RazorpayRouteAdapter } = await import('../src/integrations/payments/razorpayRoute.adapter.js');

const originalFetch = globalThis.fetch;

describe('Live External Service Adapters (Email, SMS, WhatsApp, FCM, Cashfree, Razorpay)', () => {
  beforeAll(async () => {
    await runMigrations({ overrideUrl: `file:${testDbFile}`, quiet: true });
    const db = await getDb();
    await db.execute({
      sql: `INSERT INTO users (id, email, phone, password_hash, role, status)
            VALUES ('usr_live_1', 'tenant.live@aashryahub.in', '+919876543210', 'hash', 'TENANT', 'ACTIVE');`
    });
    await db.execute({
      sql: `INSERT INTO notification_preferences (user_id, in_app_enabled, email_enabled, whatsapp_enabled, whatsapp_consent_at, push_enabled, sms_enabled)
            VALUES ('usr_live_1', 1, 1, 1, '2026-06-01T00:00:00Z', 1, 1);`
    });
    await db.execute({
      sql: `INSERT INTO device_push_tokens (id, user_id, platform, fcm_token, is_active)
            VALUES ('dpt_1', 'usr_live_1', 'ANDROID', 'fcm_live_device_token_123456', 1);`
    });
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    env.EMAIL_PROVIDER = 'demo';
    env.EMAIL_API_KEY = '';
    env.EMAIL_FROM = '';
    env.SMS_PROVIDER = 'demo';
    env.SMS_API_KEY = '';
    env.SMS_SENDER_ID = '';
    env.SMS_TEMPLATE_ID = '';
    env.TWILIO_ACCOUNT_SID = '';
    env.WHATSAPP_PROVIDER = 'demo';
    env.WHATSAPP_API_TOKEN = '';
    env.WHATSAPP_PHONE_NUMBER_ID = '';
    env.FCM_ENABLED = false;
    env.FCM_PROJECT_ID = '';
    env.FCM_CLIENT_EMAIL = '';
    env.FCM_PRIVATE_KEY = '';
    env.CASHFREE_CLIENT_ID = '';
    env.CASHFREE_CLIENT_SECRET = '';
    env.CASHFREE_ENABLE_LIVE = false;
    env.RAZORPAY_KEY_ID = '';
    env.RAZORPAY_KEY_SECRET = '';
    env.RAZORPAY_ENABLE_LIVE = false;
  });

  afterAll(async () => {
    await closeDb();
    await fs.rm(testDbFile, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-wal`, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-shm`, { force: true }).catch(() => {});
  });

  it('dispatches live Resend Email OTP and MSG91 / Twilio SMS OTP when credentials are present', async () => {
    const calls: Array<{ url: string; method?: string }> = [];
    globalThis.fetch = vi.fn(async (input, init) => {
      calls.push({ url: String(input), method: init?.method });
      return new Response(JSON.stringify({ id: 'ok' }), { status: 200 });
    }) as unknown as typeof fetch;

    env.EMAIL_PROVIDER = 'resend';
    env.EMAIL_API_KEY = 're_test_key';
    env.EMAIL_FROM = 'no-reply@aashryahub.in';
    const emailRes = await dispatchOtp({
      userId: 'usr_live_1',
      targetType: 'EMAIL',
      targetValue: 'tenant.live@aashryahub.in',
      purpose: 'REGISTER',
      code: '123456'
    });
    expect(emailRes).toEqual({ provider: 'resend', status: 'SENT' });
    expect(calls[0]?.url).toBe('https://api.resend.com/emails');

    env.SMS_PROVIDER = 'msg91';
    env.SMS_API_KEY = 'msg91_key';
    env.SMS_TEMPLATE_ID = 'tmpl_123';
    const msg91Res = await dispatchOtp({
      userId: 'usr_live_1',
      targetType: 'PHONE',
      targetValue: '+919876543210',
      purpose: 'LOGIN',
      code: '654321'
    });
    expect(msg91Res).toEqual({ provider: 'msg91', status: 'SENT' });
    expect(calls[1]?.url).toBe('https://control.msg91.com/api/v5/otp');

    env.SMS_PROVIDER = 'twilio';
    env.TWILIO_ACCOUNT_SID = 'AC123';
    env.SMS_API_KEY = 'tw_auth_tok';
    env.SMS_SENDER_ID = '+15551234567';
    const twRes = await dispatchOtp({
      userId: 'usr_live_1',
      targetType: 'PHONE',
      targetValue: '+919876543210',
      purpose: 'RESET_PASSWORD',
      code: '112233'
    });
    expect(twRes).toEqual({ provider: 'twilio', status: 'SENT' });
    expect(calls[2]?.url).toContain('api.twilio.com/2010-04-01/Accounts/AC123/Messages.json');
  });

  it('dispatches live Meta WhatsApp and signed Firebase HTTP v1 FCM Push notifications', async () => {
    const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

    const urls: string[] = [];
    globalThis.fetch = vi.fn(async (input) => {
      const url = String(input);
      urls.push(url);
      if (url.includes('oauth2.googleapis.com/token')) {
        return new Response(JSON.stringify({ access_token: 'ya29.test_access_token' }), { status: 200 });
      }
      return new Response(JSON.stringify({ name: 'projects/ah/messages/1' }), { status: 200 });
    }) as unknown as typeof fetch;

    env.WHATSAPP_PROVIDER = 'meta';
    env.WHATSAPP_API_TOKEN = 'wa_live_token';
    env.WHATSAPP_PHONE_NUMBER_ID = '1020304050';
    env.FCM_ENABLED = true;
    env.FCM_PROJECT_ID = 'aashrya-hub-prod';
    env.FCM_CLIENT_EMAIL = 'firebase-admin@aashrya-hub-prod.iam.gserviceaccount.com';
    env.FCM_PRIVATE_KEY = pem;

    const out = await dispatchMultiChannelNotification({
      recipientUserId: 'usr_live_1',
      category: 'RENT_REMINDER',
      title: 'Rent Due',
      body: 'Bill due on 15 June',
      channels: ['IN_APP', 'WHATSAPP', 'PUSH']
    });

    expect(out.deliveries.find((d) => d.channel === 'WHATSAPP')?.status).toBe('SENT');
    expect(out.deliveries.find((d) => d.channel === 'PUSH')?.status).toBe('SENT');
    expect(urls.some((u) => u.includes('graph.facebook.com/v20.0/1020304050/messages'))).toBe(true);
    expect(urls.some((u) => u.includes('fcm.googleapis.com/v1/projects/aashrya-hub-prod/messages:send'))).toBe(true);
  });

  it('guards unapproved live Cashfree/Razorpay calls and executes split orders when approved', async () => {
    const cf = new CashfreeEasySplitAdapter();
    env.CASHFREE_CLIENT_ID = 'cf_id';
    env.CASHFREE_CLIENT_SECRET = 'cf_secret';
    env.CASHFREE_ENABLE_LIVE = false;

    await expect(
      cf.createRentOrder({
        orderCode: 'ORD-CF-1',
        vendorAccountId: 'cfv_own_1',
        amountPaise: 1000000,
        currency: 'INR',
        paymentChannel: 'UPI_INTENT',
        customerEmail: 't@a.in',
        customerPhone: '+919876543210',
        billNumber: 'ASH-1'
      })
    ).rejects.toMatchObject({ code: 'GATEWAY_APPROVAL_REQUIRED' });

    env.CASHFREE_ENABLE_LIVE = true;
    const rzp = new RazorpayRouteAdapter();
    env.RAZORPAY_KEY_ID = 'rzp_id';
    env.RAZORPAY_KEY_SECRET = 'rzp_sec';
    env.RAZORPAY_ENABLE_LIVE = true;

    const calledUrls: string[] = [];
    globalThis.fetch = vi.fn(async (input) => {
      const url = String(input);
      calledUrls.push(url);
      if (url.includes('cashfree.com')) {
        return new Response(JSON.stringify({ cf_order_id: 'cf_123', payment_session_id: 'sess_cf_1' }), { status: 200 });
      }
      return new Response(JSON.stringify({ id: 'order_rzp_123' }), { status: 200 });
    }) as unknown as typeof fetch;

    const cfOrder = await cf.createRentOrder({
      orderCode: 'ORD-CF-1',
      vendorAccountId: 'cfv_own_1',
      amountPaise: 1000000,
      currency: 'INR',
      paymentChannel: 'UPI_INTENT',
      customerEmail: 't@a.in',
      customerPhone: '+919876543210',
      billNumber: 'ASH-1'
    });
    expect(cfOrder.checkoutPayload.mode).toBe('LIVE');
    expect(cfOrder.checkoutPayload.checkoutToken).toBe('sess_cf_1');

    const rzpOrder = await rzp.createRentOrder({
      orderCode: 'ORD-RZP-1',
      vendorAccountId: 'acc_own_1',
      amountPaise: 1000000,
      currency: 'INR',
      paymentChannel: 'CHECKOUT',
      customerEmail: 't@a.in',
      customerPhone: '+919876543210',
      billNumber: 'ASH-1'
    });
    expect(rzpOrder.providerOrderId).toBe('order_rzp_123');
    expect(calledUrls.some((u) => u.includes('sandbox.cashfree.com/pg/orders'))).toBe(true);
    expect(calledUrls.some((u) => u.includes('api.razorpay.com/v1/orders'))).toBe(true);
  });
});
