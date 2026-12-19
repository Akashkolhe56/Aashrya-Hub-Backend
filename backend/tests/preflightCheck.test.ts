import { describe, expect, it } from 'vitest';
import { evaluateProductionReadiness } from '../scripts/preflightProdCheck.mjs';

describe('Production Launch Pre-Flight Readiness Guard (Milestone 19)', () => {
  it('blocks unsafe development defaults from launching in production mode', () => {
    const res = evaluateProductionReadiness({
      NODE_ENV: 'development',
      PAYMENT_DEMO_MODE: 'true',
      PAYMENT_RENT_PROVIDER: 'demo',
      PAYMENT_SUBSCRIPTION_PROVIDER: 'demo',
      STORAGE_PROVIDER: 'demo',
      ACCESS_TOKEN_SECRET: 'dev-only-access-secret-replace-before-staging-or-prod-64chars',
      TURSO_DATABASE_URL: 'file:../database/local.db'
    });

    expect(res.ok).toBe(false);
    expect(res.errors.length).toBeGreaterThanOrEqual(6);
  });

  it('passes when all required live production credentials and security flags are set', () => {
    const res = evaluateProductionReadiness({
      NODE_ENV: 'production',
      ACCESS_TOKEN_SECRET: 'a'.repeat(48),
      REFRESH_TOKEN_SECRET: 'b'.repeat(48),
      CSRF_SECRET: 'c'.repeat(32),
      OTP_SECRET: 'd'.repeat(32),
      TURSO_DATABASE_URL: 'libsql://aashrya-prod.aws-ap-south-1.turso.io',
      TURSO_AUTH_TOKEN: 'live_turso_jwt_token_placeholder',
      COOKIE_SECURE: 'true',
      WEB_APP_URL: 'https://aashryahub.in',
      PAYMENT_DEMO_MODE: 'false',
      PAYMENT_RENT_PROVIDER: 'cashfree',
      PAYMENT_SUBSCRIPTION_PROVIDER: 'cashfree',
      CASHFREE_ENV: 'production',
      CASHFREE_CLIENT_ID: 'cf_live_client',
      CASHFREE_CLIENT_SECRET: 'cf_live_secret',
      CASHFREE_WEBHOOK_SECRET: 'cf_wh_secret',
      STORAGE_PROVIDER: 'r2',
      STORAGE_BUCKET: 'aashrya-prod-private',
      STORAGE_ACCESS_KEY_ID: 'r2_key',
      STORAGE_SECRET_ACCESS_KEY: 'r2_secret',
      SMS_PROVIDER: 'msg91',
      EMAIL_PROVIDER: 'resend',
      WHATSAPP_PROVIDER: 'meta',
      SENTRY_DSN: 'https://example@sentry.io/1'
    });

    expect(res.ok).toBe(true);
    expect(res.errors).toEqual([]);
    expect(res.warnings).toEqual([]);
  });
});
