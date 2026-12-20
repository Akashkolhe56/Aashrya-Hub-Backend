import crypto from 'node:crypto';
import { getDb } from '../../config/database.js';
import { env } from '../../config/env.js';
import { logger } from '../../utils/logger.js';

export type DeliveryChannel = 'IN_APP' | 'EMAIL' | 'WHATSAPP' | 'PUSH' | 'SMS';

export interface DispatchNotificationInput {
  recipientUserId: string;
  ownerId?: string | null;
  category: string;
  title: string;
  body: string;
  entityType?: string | null;
  entityId?: string | null;
  channels: DeliveryChannel[];
  templateKey?: string;
  idempotencyBaseKey?: string;
}

function parseJsonArray<T>(raw: unknown, fallback: T[]): T[] {
  if (typeof raw !== 'string') return fallback;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : fallback;
  } catch {
    return fallback;
  }
}

export async function getUserNotificationPrefs(userId: string) {
  const db = await getDb();
  const res = await db.execute({
    sql: 'SELECT * FROM notification_preferences WHERE user_id = ? LIMIT 1;',
    args: [userId]
  });
  const r = res.rows[0];
  if (!r) {
    return {
      inAppEnabled: true,
      emailEnabled: true,
      whatsappEnabled: false,
      whatsappConsentAt: null as string | null,
      pushEnabled: true,
      smsEnabled: true,
      reminderDaysBefore: [5, 2, 0]
    };
  }
  return {
    inAppEnabled: Number(r.in_app_enabled) === 1,
    emailEnabled: Number(r.email_enabled) === 1,
    whatsappEnabled: Number(r.whatsapp_enabled) === 1,
    whatsappConsentAt: r.whatsapp_consent_at ? String(r.whatsapp_consent_at) : null,
    pushEnabled: Number(r.push_enabled) === 1,
    smsEnabled: Number(r.sms_enabled) === 1,
    reminderDaysBefore: parseJsonArray<number>(r.reminder_days_before_json, [5, 2, 0])
  };
}

function base64Url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

async function fetchFcmAccessToken(): Promise<string> {
  const privateKeyPem = env.FCM_PRIVATE_KEY.replace(/\\n/g, '\n');
  const iat = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64Url(
    JSON.stringify({
      iss: env.FCM_CLIENT_EMAIL,
      scope: 'https://www.googleapis.com/auth/firebase.messaging',
      aud: 'https://oauth2.googleapis.com/token',
      iat,
      exp: iat + 3600
    })
  );
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(`${header}.${claim}`);
  const signature = signer.sign(privateKeyPem).toString('base64url');
  const assertion = `${header}.${claim}.${signature}`;

  const tokenRes = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion
    }).toString()
  });

  if (!tokenRes.ok) {
    throw new Error(`Google OAuth token exchange failed (${tokenRes.status})`);
  }
  const tokenJson = (await tokenRes.json()) as { access_token?: string };
  if (!tokenJson.access_token) {
    throw new Error('Google OAuth token missing access_token');
  }
  return tokenJson.access_token;
}

async function dispatchLiveEmail(recipientUserId: string, title: string, body: string): Promise<{ ok: boolean; error?: string }> {
  if (!env.EMAIL_API_KEY || !env.EMAIL_FROM) {
    return { ok: false, error: `Live email provider "${env.EMAIL_PROVIDER}" requires EMAIL_API_KEY and EMAIL_FROM.` };
  }
  const db = await getDb();
  const userRes = await db.execute({ sql: 'SELECT email FROM users WHERE id = ? LIMIT 1;', args: [recipientUserId] });
  const email = userRes.rows[0]?.email ? String(userRes.rows[0].email) : null;
  if (!email) {
    return { ok: false, error: 'Recipient has no verified email address.' };
  }

  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.EMAIL_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ from: env.EMAIL_FROM, to: [email], subject: title, text: body })
  });
  return res.ok ? { ok: true } : { ok: false, error: `Email API error (${res.status})` };
}

async function dispatchLiveWhatsApp(recipientUserId: string, title: string, body: string): Promise<{ ok: boolean; error?: string }> {
  if (!env.WHATSAPP_API_TOKEN || !env.WHATSAPP_PHONE_NUMBER_ID) {
    return {
      ok: false,
      error: `Live WhatsApp provider "${env.WHATSAPP_PROVIDER}" requires WHATSAPP_API_TOKEN & WHATSAPP_PHONE_NUMBER_ID.`
    };
  }
  const db = await getDb();
  const userRes = await db.execute({ sql: 'SELECT phone FROM users WHERE id = ? LIMIT 1;', args: [recipientUserId] });
  const phone = userRes.rows[0]?.phone ? String(userRes.rows[0].phone).replace(/^\+/, '') : null;
  if (!phone) {
    return { ok: false, error: 'Recipient has no phone number for WhatsApp delivery.' };
  }

  const res = await fetch(
    `https://graph.facebook.com/v20.0/${encodeURIComponent(env.WHATSAPP_PHONE_NUMBER_ID)}/messages`,
    {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.WHATSAPP_API_TOKEN}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: phone,
        type: 'text',
        text: { body: `${title}\n${body}` }
      })
    }
  );
  return res.ok ? { ok: true } : { ok: false, error: `WhatsApp Cloud API error (${res.status})` };
}

async function dispatchLiveFcmPush(recipientUserId: string, title: string, body: string): Promise<{ ok: boolean; error?: string }> {
  if (!env.FCM_PROJECT_ID || !env.FCM_CLIENT_EMAIL || !env.FCM_PRIVATE_KEY) {
    return { ok: false, error: 'FCM live dispatch requires FCM_PROJECT_ID, FCM_CLIENT_EMAIL, and FCM_PRIVATE_KEY.' };
  }
  const db = await getDb();
  const tokensRes = await db.execute({
    sql: 'SELECT fcm_token FROM device_push_tokens WHERE user_id = ? AND is_active = 1;',
    args: [recipientUserId]
  });
  if (tokensRes.rows.length === 0) {
    return { ok: false, error: 'No active registered mobile push tokens for user.' };
  }

  const accessToken = await fetchFcmAccessToken();
  let sentAny = false;
  let lastError: string | undefined;

  for (const row of tokensRes.rows) {
    const token = String(row.fcm_token);
    const res = await fetch(
      `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(env.FCM_PROJECT_ID)}/messages:send`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          message: {
            token,
            notification: { title, body }
          }
        })
      }
    );
    if (res.ok) {
      sentAny = true;
    } else {
      lastError = `FCM HTTP v1 error (${res.status})`;
    }
  }

  return sentAny ? { ok: true } : { ok: false, error: lastError ?? 'Push dispatch failed' };
}

/**
 * Dispatches multi-channel notifications while enforcing idempotency,
 * user channel preferences, WhatsApp explicit consent, and honest delivery logging.
 */
export async function dispatchMultiChannelNotification(input: DispatchNotificationInput) {
  const db = await getDb();
  const prefs = await getUserNotificationPrefs(input.recipientUserId);
  const nowIso = new Date().toISOString();

  let notificationId: string | null = null;

  if (input.channels.includes('IN_APP') && prefs.inAppEnabled) {
    const inAppKey = input.idempotencyBaseKey ? `${input.idempotencyBaseKey}:IN_APP` : null;
    if (inAppKey) {
      const dup = await db.execute({
        sql: 'SELECT id FROM notification_delivery_logs WHERE idempotency_key = ? LIMIT 1;',
        args: [inAppKey]
      });
      if (dup.rows.length > 0) {
        return { skippedDuplicate: true, notificationId: null, deliveries: [] };
      }
    }

    notificationId = `ntf_${crypto.randomUUID()}`;
    await db.execute({
      sql: `INSERT INTO notifications (id, recipient_user_id, owner_id, category, title, body, entity_type, entity_id, is_read, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, ?);`,
      args: [
        notificationId,
        input.recipientUserId,
        input.ownerId ?? null,
        input.category,
        input.title,
        input.body,
        input.entityType ?? null,
        input.entityId ?? null,
        nowIso
      ]
    });

    await db.execute({
      sql: `INSERT INTO notification_delivery_logs
        (id, notification_id, recipient_user_id, owner_id, channel, provider, template_key, status, idempotency_key, sent_at)
        VALUES (?, ?, ?, ?, 'IN_APP', 'internal', ?, 'DELIVERED', ?, ?);`,
      args: [
        `ndl_${crypto.randomUUID()}`,
        notificationId,
        input.recipientUserId,
        input.ownerId ?? null,
        input.templateKey ?? input.category,
        inAppKey,
        nowIso
      ]
    });
  }

  const deliveries: Array<{ channel: DeliveryChannel; status: string; provider: string }> = [];

  for (const ch of input.channels) {
    if (ch === 'IN_APP') continue;

    const idemKey = input.idempotencyBaseKey ? `${input.idempotencyBaseKey}:${ch}` : null;
    if (idemKey) {
      const dup = await db.execute({
        sql: 'SELECT id FROM notification_delivery_logs WHERE idempotency_key = ? LIMIT 1;',
        args: [idemKey]
      });
      if (dup.rows.length > 0) continue;
    }

    let status: 'SENT' | 'DEMO_SIMULATED' | 'SKIPPED' | 'FAILED' = 'SKIPPED';
    let provider = 'demo';
    let errorMessage: string | null = null;

    try {
      if (ch === 'EMAIL') {
        provider = env.EMAIL_PROVIDER.toLowerCase();
        if (!prefs.emailEnabled) {
          status = 'SKIPPED';
        } else if (provider === 'demo') {
          status = env.NODE_ENV === 'production' ? 'SKIPPED' : 'DEMO_SIMULATED';
          if (status === 'SKIPPED') errorMessage = 'Demo email disabled in production.';
        } else if (provider === 'resend') {
          const out = await dispatchLiveEmail(input.recipientUserId, input.title, input.body);
          status = out.ok ? 'SENT' : env.EMAIL_API_KEY ? 'FAILED' : 'SKIPPED';
          errorMessage = out.error ?? null;
        } else {
          status = 'SKIPPED';
          errorMessage = `Email provider "${env.EMAIL_PROVIDER}" requires configured adapter.`;
        }
      } else if (ch === 'WHATSAPP') {
        provider = env.WHATSAPP_PROVIDER.toLowerCase();
        if (!prefs.whatsappEnabled || !prefs.whatsappConsentAt) {
          status = 'SKIPPED';
          errorMessage = 'WhatsApp notifications require user opt-in consent.';
        } else if (provider === 'demo') {
          status = env.NODE_ENV === 'production' ? 'SKIPPED' : 'DEMO_SIMULATED';
        } else if (provider === 'meta') {
          const out = await dispatchLiveWhatsApp(input.recipientUserId, input.title, input.body);
          status = out.ok ? 'SENT' : env.WHATSAPP_API_TOKEN ? 'FAILED' : 'SKIPPED';
          errorMessage = out.error ?? null;
        } else {
          status = 'SKIPPED';
          errorMessage = `Live WhatsApp Business provider "${env.WHATSAPP_PROVIDER}" requires credentials.`;
        }
      } else if (ch === 'PUSH') {
        provider = env.FCM_ENABLED ? 'fcm' : 'demo';
        if (!prefs.pushEnabled) {
          status = 'SKIPPED';
        } else if (!env.FCM_ENABLED) {
          status = env.NODE_ENV === 'production' ? 'SKIPPED' : 'DEMO_SIMULATED';
        } else {
          const out = await dispatchLiveFcmPush(input.recipientUserId, input.title, input.body);
          status = out.ok ? 'SENT' : env.FCM_PRIVATE_KEY ? 'FAILED' : 'SKIPPED';
          errorMessage = out.error ?? null;
        }
      } else if (ch === 'SMS') {
        provider = env.SMS_PROVIDER.toLowerCase();
        if (!prefs.smsEnabled) {
          status = 'SKIPPED';
        } else if (provider === 'demo') {
          status = env.NODE_ENV === 'production' ? 'SKIPPED' : 'DEMO_SIMULATED';
        } else {
          status = 'SKIPPED';
        }
      }
    } catch (err) {
      status = 'FAILED';
      errorMessage = err instanceof Error ? err.message : 'Notification dispatch failed';
    }

    await db.execute({
      sql: `INSERT INTO notification_delivery_logs
        (id, notification_id, recipient_user_id, owner_id, channel, provider, template_key, status, idempotency_key, error_message, sent_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      args: [
        `ndl_${crypto.randomUUID()}`,
        notificationId,
        input.recipientUserId,
        input.ownerId ?? null,
        ch,
        provider,
        input.templateKey ?? input.category,
        status,
        idemKey,
        errorMessage,
        status === 'SENT' || status === 'DEMO_SIMULATED' ? nowIso : null
      ]
    });

    deliveries.push({ channel: ch, status, provider });
  }

  logger.debug({ recipientUserId: input.recipientUserId, category: input.category, deliveries }, 'Notification dispatched');
  return { skippedDuplicate: false, notificationId, deliveries };
}
