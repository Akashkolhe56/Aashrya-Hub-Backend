import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, '..', '..');

dotenv.config({ path: path.join(backendRoot, '.env') });

const booleanFromEnv = z
  .union([z.boolean(), z.string()])
  .transform((val) => {
    if (typeof val === 'boolean') return val;
    return ['true', '1', 'yes', 'on'].includes(val.trim().toLowerCase());
  });

// Express-rate-limit v7 blocks boolean `true` as overly permissive; convert 'true' -> 1 reverse-proxy hop.
const trustProxyFromEnv = z
  .union([z.boolean(), z.number().int().min(0).max(10), z.string()])
  .transform((val): boolean | number => {
    if (typeof val === 'number') return val > 0 ? val : false;
    if (typeof val === 'boolean') return val ? 1 : false;
    const norm = val.trim().toLowerCase();
    if (!norm || norm === 'false' || norm === '0' || norm === 'no' || norm === 'off') return false;
    if (norm === 'true' || norm === 'yes' || norm === 'on') return 1;
    const num = Number(norm);
    return Number.isInteger(num) && num >= 1 ? num : 1;
  });

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'staging', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  API_PREFIX: z.string().min(1).default('/api/v1'),
  APP_NAME: z.string().min(1).default('Aashrya Hub'),
  WEB_APP_URL: z.string().url().default('http://localhost:3000'),
  ALLOWED_ORIGINS: z.string().default('http://localhost:3000'),
  TRUST_PROXY: trustProxyFromEnv.default(false),

  ACCESS_TOKEN_SECRET: z.string().min(32).default('dev-only-access-secret-replace-before-staging-or-prod-64chars'),
  REFRESH_TOKEN_SECRET: z.string().min(32).default('dev-only-refresh-secret-replace-before-staging-or-prod-64chars'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(2592000),
  COOKIE_DOMAIN: z.string().default('localhost'),
  COOKIE_SECURE: booleanFromEnv.default(false),
  COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  CSRF_SECRET: z.string().min(16).default('dev-only-csrf-secret-change-me'),
  OTP_SECRET: z.string().min(16).default('dev-only-otp-secret-change-me'),
  OTP_TTL_SECONDS: z.coerce.number().int().min(60).max(1800).default(600),
  OTP_RESEND_COOLDOWN_SECONDS: z.coerce.number().int().min(10).max(300).default(60),
  AUTH_LOCKOUT_MAX_FAILURES: z.coerce.number().int().min(3).max(20).default(5),
  AUTH_LOCKOUT_WINDOW_MINUTES: z.coerce.number().int().min(1).max(120).default(15),
  SUPER_ADMIN_ALLOWED_IPS: z.string().optional().default(''),

  TURSO_DATABASE_URL: z.string().min(1).default('file:../database/local.db'),
  TURSO_AUTH_TOKEN: z.string().optional().default(''),

  STORAGE_PROVIDER: z.enum(['demo', 'r2', 's3']).default('demo'),
  STORAGE_BUCKET: z.string().default('aashrya-hub-private'),
  STORAGE_REGION: z.string().default('auto'),
  STORAGE_ENDPOINT: z.string().optional().default(''),
  STORAGE_ACCESS_KEY_ID: z.string().optional().default(''),
  STORAGE_SECRET_ACCESS_KEY: z.string().optional().default(''),
  STORAGE_SIGNED_URL_TTL_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
  MAX_UPLOAD_BYTES: z.coerce.number().int().positive().default(10 * 1024 * 1024),

  PAYMENT_SUBSCRIPTION_PROVIDER: z.enum(['demo', 'cashfree', 'razorpay']).default('demo'),
  PAYMENT_RENT_PROVIDER: z.enum(['demo', 'cashfree', 'razorpay']).default('demo'),
  PAYMENT_DEMO_MODE: booleanFromEnv.default(true),
  DEMO_WEBHOOK_SECRET: z.string().min(16).default('dev-only-demo-webhook-secret-change-me'),
  CASHFREE_ENV: z.enum(['sandbox', 'production']).default('sandbox'),
  CASHFREE_CLIENT_ID: z.string().optional().default(''),
  CASHFREE_CLIENT_SECRET: z.string().optional().default(''),
  CASHFREE_WEBHOOK_SECRET: z.string().optional().default(''),
  CASHFREE_ENABLE_LIVE: booleanFromEnv.default(false),
  RAZORPAY_KEY_ID: z.string().optional().default(''),
  RAZORPAY_KEY_SECRET: z.string().optional().default(''),
  RAZORPAY_WEBHOOK_SECRET: z.string().optional().default(''),
  RAZORPAY_ENABLE_LIVE: booleanFromEnv.default(false),
  SUBSCRIPTION_REQUIRE_ACTIVE: booleanFromEnv.optional(),

  SMS_PROVIDER: z.string().default('demo'),
  SMS_API_KEY: z.string().optional().default(''),
  SMS_SENDER_ID: z.string().optional().default(''),
  SMS_TEMPLATE_ID: z.string().optional().default(''),
  TWILIO_ACCOUNT_SID: z.string().optional().default(''),
  EMAIL_PROVIDER: z.string().default('demo'),
  EMAIL_API_KEY: z.string().optional().default(''),
  EMAIL_FROM: z.string().optional().default(''),
  WHATSAPP_PROVIDER: z.string().default('demo'),
  WHATSAPP_API_TOKEN: z.string().optional().default(''),
  WHATSAPP_PHONE_NUMBER_ID: z.string().optional().default(''),
  FCM_ENABLED: booleanFromEnv.default(false),
  FCM_PROJECT_ID: z.string().optional().default(''),
  FCM_CLIENT_EMAIL: z.string().optional().default(''),
  FCM_PRIVATE_KEY: z.string().optional().default(''),
  AI_PROVIDER: z.string().default('demo'),
  SENTRY_DSN: z.string().optional().default(''),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info')
});

export type AppEnv = z.infer<typeof envSchema> & {
  allowedOriginsList: string[];
  superAdminAllowedIpsList: string[];
  requireActiveSubscription: boolean;
};

export function parseEnv(raw: Record<string, unknown> = process.env): AppEnv {
  const parsed = envSchema.parse(raw);

  if (parsed.NODE_ENV === 'production') {
    const devSecrets = [
      parsed.ACCESS_TOKEN_SECRET,
      parsed.REFRESH_TOKEN_SECRET,
      parsed.CSRF_SECRET,
      parsed.OTP_SECRET
    ];
    if (devSecrets.some((s) => s.startsWith('dev-only-') || s.includes('replace'))) {
      throw new Error('Production environment cannot use default development secrets.');
    }
    if (!parsed.TURSO_DATABASE_URL.startsWith('libsql://') && !parsed.TURSO_DATABASE_URL.startsWith('https://')) {
      throw new Error('Production environment requires a remote Turso libsql:// or https:// database URL.');
    }
    if (parsed.STORAGE_PROVIDER === 'demo') {
      throw new Error('Production environment cannot run with STORAGE_PROVIDER=demo. Configure r2 or s3 private object storage.');
    }
    if (!parsed.STORAGE_BUCKET || !parsed.STORAGE_ACCESS_KEY_ID || !parsed.STORAGE_SECRET_ACCESS_KEY) {
      throw new Error('Production environment requires STORAGE_BUCKET, STORAGE_ACCESS_KEY_ID, and STORAGE_SECRET_ACCESS_KEY.');
    }
  }

  const allowedOriginsList = parsed.ALLOWED_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  const superAdminAllowedIpsList = parsed.SUPER_ADMIN_ALLOWED_IPS.split(',')
    .map((ip) => ip.trim())
    .filter(Boolean);

  const requireActiveSubscription =
    parsed.SUBSCRIPTION_REQUIRE_ACTIVE ?? parsed.NODE_ENV !== 'test';

  return {
    ...parsed,
    allowedOriginsList,
    superAdminAllowedIpsList,
    requireActiveSubscription
  };
}

export const env: AppEnv = parseEnv();
