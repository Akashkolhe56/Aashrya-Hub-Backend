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

/**
 * Dispatches multi-channel notifications while enforcing idempotency,
 * user channel preferences, WhatsApp explicit consent, and honest demo-mode labeling.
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

    if (ch === 'EMAIL') {
      provider = env.EMAIL_PROVIDER;
      if (!prefs.emailEnabled) {
        status = 'SKIPPED';
      } else if (provider === 'demo') {
        status = 'DEMO_SIMULATED';
      } else {
        status = 'SKIPPED';
        errorMessage = `Live email provider "${provider}" requires configured credentials.`;
      }
    } else if (ch === 'WHATSAPP') {
      provider = env.WHATSAPP_PROVIDER;
      if (!prefs.whatsappEnabled || !prefs.whatsappConsentAt) {
        status = 'SKIPPED';
        errorMessage = 'WhatsApp notifications require user opt-in consent.';
      } else if (provider === 'demo') {
        status = 'DEMO_SIMULATED';
      } else {
        status = 'SKIPPED';
        errorMessage = `Live WhatsApp Business provider "${provider}" requires approved templates & credentials.`;
      }
    } else if (ch === 'PUSH') {
      provider = env.FCM_ENABLED ? 'fcm' : 'demo';
      if (!prefs.pushEnabled) {
        status = 'SKIPPED';
      } else if (!env.FCM_ENABLED) {
        status = 'DEMO_SIMULATED';
      } else {
        status = 'SKIPPED';
        errorMessage = 'FCM live dispatch requires service account credentials.';
      }
    } else if (ch === 'SMS') {
      provider = env.SMS_PROVIDER;
      if (!prefs.smsEnabled) {
        status = 'SKIPPED';
      } else if (provider === 'demo') {
        status = 'DEMO_SIMULATED';
      } else {
        status = 'SKIPPED';
      }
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
        status === 'DEMO_SIMULATED' ? nowIso : null
      ]
    });

    deliveries.push({ channel: ch, status, provider });
  }

  logger.debug({ recipientUserId: input.recipientUserId, category: input.category, deliveries }, 'Notification dispatched');
  return { skippedDuplicate: false, notificationId, deliveries };
}
