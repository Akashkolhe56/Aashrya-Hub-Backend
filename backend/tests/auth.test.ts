import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const testDbFile = path.resolve(__dirname, '..', `.test-auth-${Date.now()}.db`);

process.env.NODE_ENV = 'test';
process.env.TURSO_DATABASE_URL = `file:${testDbFile}`;
process.env.TURSO_AUTH_TOKEN = '';
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';
process.env.OTP_RESEND_COOLDOWN_SECONDS = '60';
process.env.AUTH_LOCKOUT_MAX_FAILURES = '5';

const { runMigrations } = await import('../../database/scripts/migrate.mjs');
const { createApp } = await import('../src/app.js');
const { closeDb, getDb } = await import('../src/config/database.js');
const { hashPassword } = await import('../src/utils/crypto.js');

function extractCookies(setCookieHeader: string[] | string | undefined): Record<string, string> {
  const arr = Array.isArray(setCookieHeader) ? setCookieHeader : setCookieHeader ? [setCookieHeader] : [];
  const map: Record<string, string> = {};
  for (const item of arr) {
    const first = item.split(';')[0];
    if (!first) continue;
    const idx = first.indexOf('=');
    if (idx > 0) {
      map[first.slice(0, idx).trim()] = decodeURIComponent(first.slice(idx + 1).trim());
    }
  }
  return map;
}

describe('Authentication, OTP, Sessions & RBAC (Milestone 4)', () => {
  const app = createApp();

  beforeAll(async () => {
    await runMigrations({ overrideUrl: `file:${testDbFile}`, quiet: true });

    // Seed a private Super Admin directly in DB (never via public signup)
    const db = await getDb();
    const adminHash = await hashPassword('SuperAdminPass123!');
    await db.execute({
      sql: `INSERT INTO users (id, email, phone, password_hash, role, status, email_verified_at)
            VALUES ('usr_super_test', 'super@aashryahub.example', '+919999900000', ?, 'SUPER_ADMIN', 'ACTIVE', '2026-04-01T00:00:00.000Z');`,
      args: [adminHash]
    });
  });

  afterAll(async () => {
    await closeDb();
    await fs.rm(testDbFile, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-wal`, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-shm`, { force: true }).catch(() => {});
  });

  it('rejects SUPER_ADMIN role on public registration', async () => {
    const res = await request(app).post('/api/v1/auth/register').send({
      email: 'hacker@example.com',
      password: 'Password123',
      fullName: 'Not Allowed',
      role: 'SUPER_ADMIN'
    });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('completes Owner registration, enforces OTP cooldown & attempts, verifies OTP, and sets web HTTP-only cookies + CSRF', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'owner1@aashryahub.example',
      phone: '+919876500001',
      password: 'OwnerPass123!',
      fullName: 'Rohan Mehta',
      businessName: 'Mehta Properties',
      role: 'OWNER',
      verificationChannel: 'EMAIL',
      clientType: 'web'
    });
    expect(reg.status).toBe(201);
    expect(reg.body.data.status).toBe('PENDING_VERIFICATION');
    const demoOtp = reg.body.data.verification.demoOtp;
    expect(demoOtp).toMatch(/^\d{6}$/);

    // Duplicate email rejected
    const dup = await request(app).post('/api/v1/auth/register').send({
      email: 'owner1@aashryahub.example',
      password: 'OwnerPass123!',
      fullName: 'Rohan Duplicate',
      role: 'OWNER'
    });
    expect(dup.status).toBe(409);

    // Login blocked prior to verification
    const unverifiedLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: 'owner1@aashryahub.example',
      password: 'OwnerPass123!',
      clientType: 'web'
    });
    expect(unverifiedLogin.status).toBe(403);
    expect(unverifiedLogin.body.error.code).toBe('ACCOUNT_UNVERIFIED');

    // Immediate OTP resend blocked by cooldown
    const resend = await request(app).post('/api/v1/auth/otp/send').send({
      targetType: 'EMAIL',
      targetValue: 'owner1@aashryahub.example',
      purpose: 'REGISTER'
    });
    expect(resend.status).toBe(429);

    // Wrong OTP attempt
    const wrongOtp = await request(app).post('/api/v1/auth/otp/verify').send({
      targetType: 'EMAIL',
      targetValue: 'owner1@aashryahub.example',
      purpose: 'REGISTER',
      code: demoOtp === '000000' ? '111111' : '000000',
      clientType: 'web'
    });
    expect(wrongOtp.status).toBe(400);
    expect(wrongOtp.body.error.code).toBe('OTP_INVALID');

    // Valid OTP verification activates user and sets cookies
    const verify = await request(app).post('/api/v1/auth/otp/verify').send({
      targetType: 'EMAIL',
      targetValue: 'owner1@aashryahub.example',
      purpose: 'REGISTER',
      code: demoOtp,
      clientType: 'web'
    });
    expect(verify.status).toBe(200);
    expect(verify.body.data.verified).toBe(true);
    expect(verify.body.data.user.role).toBe('OWNER');
    expect(verify.body.data.user.emailVerified).toBe(true);

    const cookies = extractCookies(verify.headers['set-cookie']);
    expect(cookies.ah_access_token).toBeTruthy();
    expect(cookies.ah_refresh_token).toBeTruthy();
    expect(cookies.ah_csrf_token).toBeTruthy();

    const cookieHeader = `ah_access_token=${cookies.ah_access_token}; ah_refresh_token=${cookies.ah_refresh_token}; ah_csrf_token=${cookies.ah_csrf_token}`;

    // Cookie auth without CSRF header fails on state-changing PATCH
    const noCsrf = await request(app)
      .patch('/api/v1/auth/me/profile')
      .set('Cookie', cookieHeader)
      .send({ city: 'Pune' });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe('CSRF_VALIDATION_FAILED');

    // With matching CSRF header succeeds
    const withCsrf = await request(app)
      .patch('/api/v1/auth/me/profile')
      .set('Cookie', cookieHeader)
      .set('X-CSRF-Token', cookies.ah_csrf_token!)
      .send({ city: 'Pune' });
    expect(withCsrf.status).toBe(200);
    expect(withCsrf.body.data.user.profile.city).toBe('Pune');
  });

  it('supports mobile Bearer auth, refresh rotation, device revocation, and password reset', async () => {
    // Register & verify a Tenant using phone
    const reg = await request(app).post('/api/v1/auth/register').send({
      phone: '+919876500002',
      password: 'TenantPass123!',
      fullName: 'Priya Nair',
      role: 'TENANT',
      verificationChannel: 'PHONE',
      clientType: 'mobile'
    });
    expect(reg.status).toBe(201);
    const regOtp = reg.body.data.verification.demoOtp;

    const verify = await request(app).post('/api/v1/auth/otp/verify').send({
      targetType: 'PHONE',
      targetValue: '+919876500002',
      purpose: 'REGISTER',
      code: regOtp,
      clientType: 'mobile',
      deviceName: 'Pixel 8'
    });
    expect(verify.status).toBe(200);
    const firstAccess = verify.body.data.session.accessToken as string;
    const firstRefresh = verify.body.data.session.refreshToken as string;
    const firstSessionId = verify.body.data.session.sessionId as string;

    // Second mobile login (creates second session)
    const login2 = await request(app).post('/api/v1/auth/login').send({
      identifier: '+919876500002',
      password: 'TenantPass123!',
      clientType: 'mobile',
      deviceName: 'iPhone 15',
      devicePlatform: 'IOS'
    });
    expect(login2.status).toBe(200);
    const secondAccess = login2.body.data.accessToken as string;
    const secondRefresh = login2.body.data.refreshToken as string;

    // Refresh rotation on second session
    const refreshed = await request(app).post('/api/v1/auth/refresh').send({
      refreshToken: secondRefresh,
      clientType: 'mobile'
    });
    expect(refreshed.status).toBe(200);
    expect(refreshed.body.data.refreshToken).not.toBe(secondRefresh);

    // Reusing old rotated refresh token fails
    const replayRefresh = await request(app).post('/api/v1/auth/refresh').send({
      refreshToken: secondRefresh,
      clientType: 'mobile'
    });
    expect(replayRefresh.status).toBe(401);

    // List sessions from session 2 and revoke session 1
    const sessionsRes = await request(app)
      .get('/api/v1/auth/sessions')
      .set('Authorization', `Bearer ${refreshed.body.data.accessToken}`);
    expect(sessionsRes.status).toBe(200);
    expect(sessionsRes.body.data.sessions.length).toBe(2);

    const revokeRes = await request(app)
      .delete(`/api/v1/auth/sessions/${firstSessionId}`)
      .set('Authorization', `Bearer ${refreshed.body.data.accessToken}`);
    expect(revokeRes.status).toBe(200);

    // Revoked session 1 access token is rejected immediately
    const revokedMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${firstAccess}`);
    expect(revokedMe.status).toBe(401);
    expect(revokedMe.body.error.code).toBe('SESSION_REVOKED');

    // Forgot & reset password revokes remaining active sessions
    const forgot = await request(app).post('/api/v1/auth/forgot-password').send({
      targetType: 'PHONE',
      targetValue: '+919876500002'
    });
    expect(forgot.status).toBe(200);
    const resetOtp = forgot.body.data.demoOtp as string;

    const reset = await request(app).post('/api/v1/auth/reset-password').send({
      targetType: 'PHONE',
      targetValue: '+919876500002',
      code: resetOtp,
      newPassword: 'NewTenantPass456!'
    });
    expect(reset.status).toBe(200);

    // Session 2 token is now revoked as well
    const afterResetMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${secondAccess}`);
    expect(afterResetMe.status).toBe(401);

    // Old password rejected, new password succeeds
    const oldLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: '+919876500002',
      password: 'TenantPass123!',
      clientType: 'mobile'
    });
    expect(oldLogin.status).toBe(401);

    const newLogin = await request(app).post('/api/v1/auth/login').send({
      identifier: '+919876500002',
      password: 'NewTenantPass456!',
      clientType: 'mobile'
    });
    expect(newLogin.status).toBe(200);
    expect(firstRefresh).toBeTruthy();
  });

  it('enforces brute-force lockout after 5 failed password attempts', async () => {
    const reg = await request(app).post('/api/v1/auth/register').send({
      email: 'locktest@aashryahub.example',
      password: 'LockPass123!',
      fullName: 'Lock Test',
      role: 'OWNER'
    });
    await request(app).post('/api/v1/auth/otp/verify').send({
      targetType: 'EMAIL',
      targetValue: 'locktest@aashryahub.example',
      purpose: 'REGISTER',
      code: reg.body.data.verification.demoOtp,
      clientType: 'mobile'
    });

    for (let i = 0; i < 5; i += 1) {
      const fail = await request(app).post('/api/v1/auth/login').send({
        identifier: 'locktest@aashryahub.example',
        password: 'WrongPassword999',
        clientType: 'mobile'
      });
      expect(fail.status).toBe(401);
    }

    const locked = await request(app).post('/api/v1/auth/login').send({
      identifier: 'locktest@aashryahub.example',
      password: 'LockPass123!',
      clientType: 'mobile'
    });
    expect(locked.status).toBe(429);
    expect(locked.body.error.code).toBe('RATE_LIMIT_EXCEEDED');
  });

  it('isolates Super Admin login from public login and enforces SUPER_ADMIN RBAC', async () => {
    // Public login blocks Super Admin
    const publicAttempt = await request(app).post('/api/v1/auth/login').send({
      identifier: 'super@aashryahub.example',
      password: 'SuperAdminPass123!',
      clientType: 'mobile'
    });
    expect(publicAttempt.status).toBe(403);
    expect(publicAttempt.body.error.code).toBe('USE_ADMIN_PORTAL');

    // Private admin login succeeds
    const adminLogin = await request(app).post('/api/v1/admin/auth/login').send({
      email: 'super@aashryahub.example',
      password: 'SuperAdminPass123!',
      clientType: 'mobile'
    });
    expect(adminLogin.status).toBe(200);
    const adminToken = adminLogin.body.data.accessToken as string;

    const adminMe = await request(app)
      .get('/api/v1/admin/auth/me')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(adminMe.status).toBe(200);
    expect(adminMe.body.data.user.role).toBe('SUPER_ADMIN');

    // Owner cannot access /admin/auth/me
    const ownerReg = await request(app).post('/api/v1/auth/register').send({
      email: 'owner2@aashryahub.example',
      password: 'OwnerPass123!',
      fullName: 'Owner Two',
      role: 'OWNER'
    });
    const ownerVerify = await request(app).post('/api/v1/auth/otp/verify').send({
      targetType: 'EMAIL',
      targetValue: 'owner2@aashryahub.example',
      purpose: 'REGISTER',
      code: ownerReg.body.data.verification.demoOtp,
      clientType: 'mobile'
    });
    const ownerToken = ownerVerify.body.data.session.accessToken as string;

    const forbiddenAdmin = await request(app)
      .get('/api/v1/admin/auth/me')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(forbiddenAdmin.status).toBe(403);
    expect(forbiddenAdmin.body.error.code).toBe('ROLE_FORBIDDEN');
  });

  it('locks out OTP verification after max failed verification attempts even with a matching code', async () => {
    const email = 'otp-lock@aashryahub.example';
    const reg = await request(app).post('/api/v1/auth/register').send({
      email,
      password: 'Password123!',
      fullName: 'OTP Lock Test',
      role: 'TENANT',
      clientType: 'mobile'
    });
    expect(reg.status).toBe(201);
    const validOtp = reg.body.data.verification.demoOtp as string;
    const wrongCode = validOtp === '999999' ? '888888' : '999999';

    for (let i = 0; i < 5; i += 1) {
      const attempt = await request(app).post('/api/v1/auth/otp/verify').send({
        targetType: 'EMAIL',
        targetValue: email,
        purpose: 'REGISTER',
        code: wrongCode,
        clientType: 'mobile'
      });
      expect(attempt.status).toBe(400);
    }

    // Subsequent attempt—even with the previously valid OTP—must fail with 429 max attempts exceeded
    const blocked = await request(app).post('/api/v1/auth/otp/verify').send({
      targetType: 'EMAIL',
      targetValue: email,
      purpose: 'REGISTER',
      code: validOtp,
      clientType: 'mobile'
    });
    expect(blocked.status).toBe(429);
  });
});
