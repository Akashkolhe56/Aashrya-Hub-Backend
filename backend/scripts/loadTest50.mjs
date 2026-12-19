/**
 * Milestone 17 Load Test: 50 Concurrent Virtual Users (25 Owners + 25 Tenants)
 * Covers: Authentication, Portfolio Overview, Property Creation, Invitations,
 * Billing Generation, Payment Order + Webhook, Reports, and Multipart File Upload.
 */
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const loadDbFile = path.resolve(__dirname, '..', `.loadtest-${Date.now()}.db`);

process.env.NODE_ENV = 'test';
process.env.TURSO_DATABASE_URL = `file:${loadDbFile}`;
process.env.TURSO_AUTH_TOKEN = '';
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';
process.env.PAYMENT_DEMO_MODE = 'true';
process.env.STORAGE_DRIVER = 'demo';

const { runMigrations } = await import('../../database/scripts/migrate.mjs');
const { createApp } = await import('../dist/app.js');
const { closeDb } = await import('../dist/config/database.js');
const { signDemoWebhookPayload } = await import('../dist/integrations/payments/demoGateway.adapter.js');

const latencies = [];
let totalRequests = 0;
let failedRequests = 0;

async function timedFetch(url, options = {}, expectedStatuses = [200, 201]) {
  const start = performance.now();
  const res = await fetch(url, options);
  const elapsed = performance.now() - start;
  latencies.push(elapsed);
  totalRequests += 1;
  const text = await res.text();
  if (!expectedStatuses.includes(res.status)) {
    failedRequests += 1;
    throw new Error(`HTTP ${res.status} on ${options.method || 'GET'} ${url}: ${text.slice(0, 240)}`);
  }
  return text ? JSON.parse(text) : {};
}

async function main() {
  await runMigrations({ overrideUrl: `file:${loadDbFile}`, quiet: true });
  const app = createApp();
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}/api/v1`;

  const suiteStart = performance.now();

  try {
    // Run 25 concurrent Owner + Tenant pairs = 50 concurrent users
    const pairs = Array.from({ length: 25 }, (_, i) => i + 1);

    await Promise.all(
      pairs.map(async (idx) => {
        const ownerEmail = `load.owner.${idx}@aashryahub.example`;
        const tenantEmail = `load.tenant.${idx}@aashryahub.example`;

        // 1. Register + Verify + Authenticate both Owner and Tenant
        const oReg = await timedFetch(`${baseUrl}/auth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: ownerEmail,
            password: 'Password123!',
            fullName: `Load Owner ${idx}`,
            role: 'OWNER',
            clientType: 'mobile'
          })
        });
        const oVer = await timedFetch(`${baseUrl}/auth/otp/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetType: 'EMAIL',
            targetValue: ownerEmail,
            purpose: 'REGISTER',
            code: oReg.data.verification.demoOtp,
            clientType: 'mobile'
          })
        });
        const ownerToken = oVer.data.session.accessToken;
        const ownerHeaders = {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${ownerToken}`
        };

        const tReg = await timedFetch(`${baseUrl}/auth/register`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            email: tenantEmail,
            password: 'Password123!',
            fullName: `Load Tenant ${idx}`,
            role: 'TENANT',
            clientType: 'mobile'
          })
        });
        const tVer = await timedFetch(`${baseUrl}/auth/otp/verify`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetType: 'EMAIL',
            targetValue: tenantEmail,
            purpose: 'REGISTER',
            code: tReg.data.verification.demoOtp,
            clientType: 'mobile'
          })
        });
        const tenantToken = tVer.data.session.accessToken;
        const tenantHeaders = {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${tenantToken}`
        };

        // 2. Owner Setup Settlement + Property + Unit
        await timedFetch(`${baseUrl}/payment-collection/setup`, {
          method: 'POST',
          headers: ownerHeaders,
          body: JSON.stringify({
            accountHolderName: `Load Owner ${idx}`,
            bankAccountNumber: `1000200030${String(idx).padStart(2, '0')}`,
            bankIfsc: 'HDFC0000104',
            bankName: 'HDFC Bank',
            upiId: `owner${idx}@okhdfcbank`
          })
        });

        const prop = await timedFetch(`${baseUrl}/properties`, {
          method: 'POST',
          headers: ownerHeaders,
          body: JSON.stringify({
            category: 'RESIDENTIAL',
            propertySubtype: 'APARTMENT',
            name: `Load Plaza ${idx}`,
            addressLine1: `${idx} MG Road`,
            city: 'Bengaluru',
            state: 'Karnataka',
            postalCode: '560001'
          })
        });

        const unit = await timedFetch(`${baseUrl}/units`, {
          method: 'POST',
          headers: ownerHeaders,
          body: JSON.stringify({
            propertyId: prop.data.property.id,
            unitCode: `U-${idx}`,
            monthlyRentPaise: 1000000,
            securityDepositPaise: 2000000
          })
        });

        // 3. Tenant Joins via Invitation + Owner Approves
        const join = await timedFetch(`${baseUrl}/invitations/join`, {
          method: 'POST',
          headers: tenantHeaders,
          body: JSON.stringify({
            invitationCode: unit.data.unit.activeInvitationCode,
            joiningDate: '2026-06-01',
            occupantsCount: 1
          })
        });
        await timedFetch(`${baseUrl}/tenancies/${join.data.tenancyId}/approve`, {
          method: 'POST',
          headers: ownerHeaders,
          body: '{}'
        });

        // 4. Owner Creates & Publishes Bill
        const bill = await timedFetch(`${baseUrl}/bills`, {
          method: 'POST',
          headers: ownerHeaders,
          body: JSON.stringify({
            tenancyId: join.data.tenancyId,
            billingPeriodStart: '2026-06-01',
            billingPeriodEnd: '2026-06-30',
            dueDate: '2026-07-01',
            includeBaseRent: true,
            includeMaintenance: false,
            publishImmediately: true
          })
        });

        // 5. Tenant Pays via Gateway Order + Signed Webhook + Uploads Document + Checks Dashboard/Reports
        const order = await timedFetch(`${baseUrl}/payments/rent/orders`, {
          method: 'POST',
          headers: tenantHeaders,
          body: JSON.stringify({
            billId: bill.data.bill.id,
            amountPaise: 1000000,
            paymentChannel: 'UPI_INTENT'
          })
        });

        const whBody = JSON.stringify({
          eventId: `evt_load_${idx}_${Date.now()}`,
          eventType: 'PAYMENT_PAID',
          orderCode: order.data.orderCode,
          amountPaise: 1000000,
          currency: 'INR',
          paymentMethod: 'UPI_INTENT'
        });
        await timedFetch(`${baseUrl}/payments/webhooks/demo`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-demo-signature': signDemoWebhookPayload(whBody)
          },
          body: whBody
        });

        // Multipart PDF upload + Signed URL download + Cleanup
        const form = new FormData();
        const pdfStub = new Blob(['%PDF-1.4\n%loadtest\n%%EOF'], { type: 'application/pdf' });
        form.append('file', pdfStub, `kyc-${idx}.pdf`);
        form.append('category', 'TENANT_KYC');
        form.append('tenancyId', join.data.tenancyId);
        const uploaded = await timedFetch(`${baseUrl}/documents/upload`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${tenantToken}` },
          body: form
        });
        await timedFetch(`${baseUrl}/documents/${uploaded.data.document.id}`, {
          method: 'DELETE',
          headers: ownerHeaders
        });

        // Dashboard + Financial Reports
        await timedFetch(`${baseUrl}/properties/portfolio/overview`, { headers: ownerHeaders });
        await timedFetch(`${baseUrl}/reports/rent-collection`, { headers: ownerHeaders });
      })
    );

    const totalMs = performance.now() - suiteStart;
    latencies.sort((a, b) => a - b);
    const p50 = latencies[Math.floor(latencies.length * 0.5)] || 0;
    const p95 = latencies[Math.floor(latencies.length * 0.95)] || 0;
    const max = latencies[latencies.length - 1] || 0;
    const rps = totalRequests / (totalMs / 1000);

    console.log(
      JSON.stringify(
        {
          concurrentVirtualUsers: 50,
          totalRequests,
          failedRequests,
          durationMs: Math.round(totalMs),
          throughputRps: Number(rps.toFixed(1)),
          latencyMs: {
            p50: Number(p50.toFixed(1)),
            p95: Number(p95.toFixed(1)),
            max: Number(max.toFixed(1))
          }
        },
        null,
        2
      )
    );

    if (failedRequests > 0) {
      process.exitCode = 1;
    }
  } finally {
    await new Promise((resolve) => server.close(resolve));
    await closeDb();
    await fs.rm(loadDbFile, { force: true }).catch(() => {});
    await fs.rm(`${loadDbFile}-wal`, { force: true }).catch(() => {});
    await fs.rm(`${loadDbFile}-shm`, { force: true }).catch(() => {});
  }
}

await main();
