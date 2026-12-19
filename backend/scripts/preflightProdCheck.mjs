/**
 * Milestone 19 Production Pre-Flight Guard
 * Verifies zero dev defaults, live payment credentials, private object storage,
 * secure HTTPS cookies, and remote Turso credentials before production cutover.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function evaluateProductionReadiness(envMap) {
  const errors = [];
  const warnings = [];

  if (envMap.NODE_ENV !== 'production') {
    errors.push(`NODE_ENV must be 'production' (got '${envMap.NODE_ENV || 'unset'}')`);
  }

  const secretKeys = [
    'ACCESS_TOKEN_SECRET',
    'REFRESH_TOKEN_SECRET',
    'CSRF_SECRET',
    'OTP_SECRET'
  ];
  for (const key of secretKeys) {
    const val = envMap[key] || '';
    if (val.length < 32 || val.includes('dev-only') || val.includes('replace')) {
      errors.push(`${key} must be a unique cryptographically strong secret (>= 32 chars)`);
    }
  }

  const dbUrl = envMap.TURSO_DATABASE_URL || '';
  if (!dbUrl.startsWith('libsql://') && !dbUrl.startsWith('https://')) {
    errors.push('TURSO_DATABASE_URL must point to a remote Turso production database (libsql:// or https://)');
  }
  if (!envMap.TURSO_AUTH_TOKEN) {
    errors.push('TURSO_AUTH_TOKEN is required for production Turso authentication');
  }

  if (envMap.COOKIE_SECURE !== 'true' && envMap.COOKIE_SECURE !== true) {
    errors.push('COOKIE_SECURE must be true in production');
  }
  const webUrl = envMap.WEB_APP_URL || '';
  if (!webUrl.startsWith('https://') || webUrl.includes('localhost')) {
    errors.push('WEB_APP_URL must be an HTTPS production domain (never localhost)');
  }

  if (envMap.PAYMENT_DEMO_MODE === 'true' || envMap.PAYMENT_DEMO_MODE === true) {
    errors.push('PAYMENT_DEMO_MODE must be false before going live with real payments');
  }

  const rentProv = envMap.PAYMENT_RENT_PROVIDER || 'demo';
  const subProv = envMap.PAYMENT_SUBSCRIPTION_PROVIDER || 'demo';
  if (rentProv === 'demo' || subProv === 'demo') {
    errors.push('PAYMENT_RENT_PROVIDER and PAYMENT_SUBSCRIPTION_PROVIDER must be cashfree or razorpay (never demo)');
  }

  if (rentProv === 'cashfree' || subProv === 'cashfree') {
    if (envMap.CASHFREE_ENV !== 'production') {
      errors.push('CASHFREE_ENV must be production when Cashfree is selected');
    }
    if (!envMap.CASHFREE_CLIENT_ID || !envMap.CASHFREE_CLIENT_SECRET || !envMap.CASHFREE_WEBHOOK_SECRET) {
      errors.push('CASHFREE_CLIENT_ID, CASHFREE_CLIENT_SECRET, and CASHFREE_WEBHOOK_SECRET are required');
    }
  }

  if (rentProv === 'razorpay' || subProv === 'razorpay') {
    if (!envMap.RAZORPAY_KEY_ID || !envMap.RAZORPAY_KEY_SECRET || !envMap.RAZORPAY_WEBHOOK_SECRET) {
      errors.push('RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and RAZORPAY_WEBHOOK_SECRET are required');
    }
  }

  const storageProv = envMap.STORAGE_PROVIDER || 'demo';
  if (storageProv === 'demo') {
    errors.push('STORAGE_PROVIDER must be r2 or s3 in production (never demo local disk)');
  } else if (!envMap.STORAGE_BUCKET || !envMap.STORAGE_ACCESS_KEY_ID || !envMap.STORAGE_SECRET_ACCESS_KEY) {
    errors.push('STORAGE_BUCKET, STORAGE_ACCESS_KEY_ID, and STORAGE_SECRET_ACCESS_KEY are required');
  }

  if ((envMap.SMS_PROVIDER || 'demo') === 'demo') {
    warnings.push('SMS_PROVIDER is set to demo; real phone OTPs require an approved DLT SMS provider.');
  }
  if ((envMap.EMAIL_PROVIDER || 'demo') === 'demo') {
    warnings.push('EMAIL_PROVIDER is set to demo; production emails require SES/Resend/SMTP credentials.');
  }
  if ((envMap.WHATSAPP_PROVIDER || 'demo') === 'demo') {
    warnings.push('WHATSAPP_PROVIDER is set to demo; rent WhatsApp notifications require Meta Cloud API approval.');
  }
  if (!envMap.SENTRY_DSN) {
    warnings.push('SENTRY_DSN is empty; configure error monitoring before public traffic.');
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings
  };
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  await import('dotenv/config');
  const report = evaluateProductionReadiness(process.env);
  console.log(JSON.stringify(report, null, 2));
  if (!report.ok) {
    process.exit(1);
  }
}
