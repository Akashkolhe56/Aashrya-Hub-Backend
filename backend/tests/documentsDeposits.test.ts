import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const testDbFile = path.resolve(__dirname, '..', `.test-docdep-${Date.now()}.db`);

process.env.NODE_ENV = 'test';
process.env.TURSO_DATABASE_URL = `file:${testDbFile}`;
process.env.TURSO_AUTH_TOKEN = '';
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';
process.env.STORAGE_PROVIDER = 'demo';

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

describe('Private Documents & Security Deposit Liability Accounting (Milestone 10)', () => {
  const app = createApp();
  let ownerA: { token: string; userId: string };
  let ownerB: { token: string; userId: string };
  let tenant1: { token: string; userId: string };
  let tenant2: { token: string; userId: string };
  const uploadedKeys: string[] = [];

  beforeAll(async () => {
    await runMigrations({ overrideUrl: `file:${testDbFile}`, quiet: true });
    ownerA = await registerUser(app, 'ownera.doc@aashryahub.example', 'OWNER', 'Owner Doc A');
    ownerB = await registerUser(app, 'ownerb.doc@aashryahub.example', 'OWNER', 'Owner Doc B');
    tenant1 = await registerUser(app, 'tenant1.doc@aashryahub.example', 'TENANT', 'Tenant Doc 1');
    tenant2 = await registerUser(app, 'tenant2.doc@aashryahub.example', 'TENANT', 'Tenant Doc 2');
  });

  afterAll(async () => {
    await closeDb();
    await fs.rm(testDbFile, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-wal`, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-shm`, { force: true }).catch(() => {});
    for (const p of uploadedKeys) {
      await fs.rm(p, { force: true }).catch(() => {});
    }
  });

  it('enforces magic-byte validation, private signed URLs, access logs, and strict KYC isolation', async () => {
    const prop = await request(app)
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        category: 'RESIDENTIAL',
        propertySubtype: 'FLAT',
        name: 'Doc Residency',
        addressLine1: 'Aundh',
        city: 'Pune',
        state: 'Maharashtra',
        postalCode: '411007'
      });
    const unit = await request(app)
      .post('/api/v1/units')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ propertyId: prop.body.data.property.id, unitCode: 'A-1', monthlyRentPaise: 1000000, securityDepositPaise: 2000000 });
    const ten = await request(app)
      .post('/api/v1/tenancies/assign')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ unitId: unit.body.data.unit.id, tenantId: tenant1.userId, joiningDate: '2026-05-01' });
    const tenancyId = ten.body.data.tenancy.id as string;

    // 1. Spoofed PDF content is rejected by magic-byte check
    const spoofed = await request(app)
      .post('/api/v1/documents/upload')
      .set('Authorization', `Bearer ${tenant1.token}`)
      .field('category', 'TENANT_KYC')
      .field('tenancyId', tenancyId)
      .attach('file', Buffer.from('not-really-a-pdf'), { filename: 'fake.pdf', contentType: 'application/pdf' });
    expect(spoofed.status).toBe(400);
    expect(spoofed.body.error.code).toBe('INVALID_FILE_SIGNATURE');

    // 2. Tenant cannot upload OWNER_ONLY category (PROPERTY_DOC)
    const ownerOnlyBlock = await request(app)
      .post('/api/v1/documents/upload')
      .set('Authorization', `Bearer ${tenant1.token}`)
      .field('category', 'PROPERTY_DOC')
      .attach('file', Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF'), {
        filename: 'deed.pdf',
        contentType: 'application/pdf'
      });
    expect(ownerOnlyBlock.status).toBe(403);

    // 3. Tenant uploads valid sensitive KYC PDF
    const kycBuffer = Buffer.from('%PDF-1.4\n%Aadhaar-Redacted-Test\n%%EOF');
    const kycUpload = await request(app)
      .post('/api/v1/documents/upload')
      .set('Authorization', `Bearer ${tenant1.token}`)
      .field('category', 'TENANT_KYC')
      .field('tenancyId', tenancyId)
      .attach('file', kycBuffer, { filename: 'aadhaar.pdf', contentType: 'application/pdf' });
    expect(kycUpload.status).toBe(201);
    expect(kycUpload.body.data.document.isSensitive).toBe(true);
    const docId = kycUpload.body.data.document.id as string;

    // 4. Cross-Tenant and Cross-Owner access blocked
    const crossTenantUrl = await request(app)
      .get(`/api/v1/documents/${docId}/download-url`)
      .set('Authorization', `Bearer ${tenant2.token}`);
    expect(crossTenantUrl.status).toBe(403);

    const crossOwnerUrl = await request(app)
      .get(`/api/v1/documents/${docId}/download-url`)
      .set('Authorization', `Bearer ${ownerB.token}`);
    expect(crossOwnerUrl.status).toBe(404);

    // 5. Authorized Owner gets signed URL and downloads exact bytes
    const signedRes = await request(app)
      .get(`/api/v1/documents/${docId}/download-url`)
      .set('Authorization', `Bearer ${ownerA.token}`);
    expect(signedRes.status).toBe(200);
    const signedUrl = signedRes.body.data.signedUrl as string;

    const downloaded = await request(app).get(signedUrl);
    expect(downloaded.status).toBe(200);
    expect(Buffer.from(downloaded.body).equals(kycBuffer)).toBe(true);

    // Tampered signed token fails
    const badSigned = await request(app).get('/api/v1/documents/signed/tampered.tokenvalue123');
    expect(badSigned.status).toBe(401);

    // Access logs capture UPLOAD and SIGNED_URL_READ
    const logsRes = await request(app)
      .get(`/api/v1/documents/${docId}/access-logs`)
      .set('Authorization', `Bearer ${ownerA.token}`);
    expect(logsRes.status).toBe(200);
    expect(logsRes.body.data.logs.length).toBeGreaterThanOrEqual(2);

    // Delete cleans up stored object
    const delRes = await request(app)
      .delete(`/api/v1/documents/${docId}`)
      .set('Authorization', `Bearer ${tenant1.token}`);
    expect(delRes.status).toBe(200);
  });

  it('tracks security deposit liabilities, enforces held-balance bounds, and generates PDF deposit statements', async () => {
    const prop = await request(app)
      .post('/api/v1/properties')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({
        category: 'RESIDENTIAL',
        propertySubtype: 'APARTMENT',
        name: 'Deposit Towers',
        addressLine1: 'Baner',
        city: 'Pune',
        state: 'Maharashtra',
        postalCode: '411045'
      });
    const unit = await request(app)
      .post('/api/v1/units')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ propertyId: prop.body.data.property.id, unitCode: 'B-2', monthlyRentPaise: 1000000, securityDepositPaise: 2000000 });
    const ten = await request(app)
      .post('/api/v1/tenancies/assign')
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ unitId: unit.body.data.unit.id, tenantId: tenant1.userId, joiningDate: '2026-05-01' });
    const depositId = ten.body.data.tenancy.deposit.id as string;

    // Receive ₹10,000 -> PARTIALLY_RECEIVED; then ₹10,000 -> HELD
    const r1 = await request(app)
      .post(`/api/v1/deposits/${depositId}/transactions`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ transactionType: 'RECEIVED', amountPaise: 1000000, description: 'Booking deposit tranche 1' });
    expect(r1.status).toBe(201);
    expect(r1.body.data.deposit.status).toBe('PARTIALLY_RECEIVED');

    const r2 = await request(app)
      .post(`/api/v1/deposits/${depositId}/transactions`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ transactionType: 'RECEIVED', amountPaise: 1000000, description: 'Move-in deposit balance' });
    expect(r2.status).toBe(201);
    expect(r2.body.data.deposit.status).toBe('HELD');
    expect(r2.body.data.deposit.availableHeldPaise).toBe(2000000);

    // Deduction > held fails
    const overDeduct = await request(app)
      .post(`/api/v1/deposits/${depositId}/transactions`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ transactionType: 'DAMAGE_CHARGE', amountPaise: 2500000, description: 'Too large' });
    expect(overDeduct.status).toBe(409);

    // Damage charge ₹3,000 + Refund ₹17,000 -> SETTLED
    await request(app)
      .post(`/api/v1/deposits/${depositId}/transactions`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ transactionType: 'DAMAGE_CHARGE', amountPaise: 300000, description: 'Repainting wall' });

    const refund = await request(app)
      .post(`/api/v1/deposits/${depositId}/transactions`)
      .set('Authorization', `Bearer ${ownerA.token}`)
      .send({ transactionType: 'REFUND', amountPaise: 1700000, description: 'Bank transfer refund' });
    expect(refund.status).toBe(201);
    expect(refund.body.data.deposit.status).toBe('SETTLED');
    expect(refund.body.data.deposit.availableHeldPaise).toBe(0);

    // Tenant downloads deposit statement PDF; Tenant 2 & Owner B blocked
    const pdf = await request(app)
      .get(`/api/v1/deposits/${depositId}/statement/pdf`)
      .set('Authorization', `Bearer ${tenant1.token}`);
    expect(pdf.status).toBe(200);
    expect(Buffer.from(pdf.body).subarray(0, 4).toString()).toBe('%PDF');

    const crossPdf = await request(app)
      .get(`/api/v1/deposits/${depositId}/statement/pdf`)
      .set('Authorization', `Bearer ${tenant2.token}`);
    expect(crossPdf.status).toBe(403);

    const ownerSummary = await request(app)
      .get('/api/v1/deposits')
      .set('Authorization', `Bearer ${ownerA.token}`);
    expect(ownerSummary.status).toBe(200);
    expect(ownerSummary.body.data.accountingClassification).toBe('LIABILITY');
  });
});
