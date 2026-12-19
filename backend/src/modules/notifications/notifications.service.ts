import crypto from 'node:crypto';
import { getDb } from '../../config/database.js';
import {
  dispatchMultiChannelNotification,
  getUserNotificationPrefs,
  type DeliveryChannel
} from '../../integrations/notifications/channelDispatchers.js';
import { NotFoundError } from '../../utils/appError.js';
import { addDaysIso } from '../../utils/date.js';
import { formatInrFromPaise } from '../../utils/money.js';
import { buildPaginationMeta } from '../../utils/pagination.js';

export async function listUserNotifications(
  userId: string,
  filters: { page: number; limit: number; unreadOnly?: boolean }
) {
  const db = await getDb();
  const conds = ['recipient_user_id = ?'];
  const args: Array<string | number> = [userId];
  if (filters.unreadOnly) {
    conds.push('is_read = 0');
  }
  const where = conds.join(' AND ');

  const [countRes, unreadRes] = await Promise.all([
    db.execute({ sql: `SELECT COUNT(*) AS total FROM notifications WHERE ${where};`, args }),
    db.execute({ sql: `SELECT COUNT(*) AS unread FROM notifications WHERE recipient_user_id = ? AND is_read = 0;`, args: [userId] })
  ]);

  const total = Number(countRes.rows[0]?.total ?? 0);
  const unreadCount = Number(unreadRes.rows[0]?.unread ?? 0);
  const offset = (filters.page - 1) * filters.limit;

  const rowsRes = await db.execute({
    sql: `SELECT * FROM notifications WHERE ${where} ORDER BY created_at DESC LIMIT ? OFFSET ?;`,
    args: [...args, filters.limit, offset]
  });

  return {
    unreadCount,
    items: rowsRes.rows.map((r) => ({
      id: String(r.id),
      category: String(r.category),
      title: String(r.title),
      body: String(r.body),
      entityType: r.entity_type ? String(r.entity_type) : null,
      entityId: r.entity_id ? String(r.entity_id) : null,
      isRead: Number(r.is_read) === 1,
      readAt: r.read_at ? String(r.read_at) : null,
      createdAt: String(r.created_at)
    })),
    pagination: buildPaginationMeta(filters.page, filters.limit, total)
  };
}

export async function markNotificationRead(userId: string, notificationId: string) {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const res = await db.execute({
    sql: `UPDATE notifications SET is_read = 1, read_at = COALESCE(read_at, ?)
          WHERE id = ? AND recipient_user_id = ?;`,
    args: [nowIso, notificationId, userId]
  });
  if (res.rowsAffected === 0) {
    throw new NotFoundError('Notification not found', 'NOTIFICATION_NOT_FOUND');
  }
}

export async function markAllNotificationsRead(userId: string): Promise<number> {
  const db = await getDb();
  const res = await db.execute({
    sql: `UPDATE notifications SET is_read = 1, read_at = COALESCE(read_at, ?)
          WHERE recipient_user_id = ? AND is_read = 0;`,
    args: [new Date().toISOString(), userId]
  });
  return res.rowsAffected;
}

export async function updateUserNotificationPreferences(
  userId: string,
  input: {
    inAppEnabled?: boolean;
    emailEnabled?: boolean;
    whatsappEnabled?: boolean;
    whatsappConsentGranted?: boolean;
    pushEnabled?: boolean;
    smsEnabled?: boolean;
    reminderDaysBefore?: number[];
  }
) {
  const db = await getDb();
  const nowIso = new Date().toISOString();

  await db.execute({
    sql: `INSERT OR IGNORE INTO notification_preferences (user_id) VALUES (?);`,
    args: [userId]
  });

  const consentAt =
    input.whatsappConsentGranted === true || input.whatsappEnabled === true ? nowIso : null;

  await db.execute({
    sql: `UPDATE notification_preferences SET
            in_app_enabled = COALESCE(?, in_app_enabled),
            email_enabled = COALESCE(?, email_enabled),
            whatsapp_enabled = COALESCE(?, whatsapp_enabled),
            whatsapp_consent_at = COALESCE(?, whatsapp_consent_at),
            push_enabled = COALESCE(?, push_enabled),
            sms_enabled = COALESCE(?, sms_enabled),
            reminder_days_before_json = COALESCE(?, reminder_days_before_json),
            updated_at = ?
          WHERE user_id = ?;`,
    args: [
      input.inAppEnabled !== undefined ? (input.inAppEnabled ? 1 : 0) : null,
      input.emailEnabled !== undefined ? (input.emailEnabled ? 1 : 0) : null,
      input.whatsappEnabled !== undefined ? (input.whatsappEnabled ? 1 : 0) : null,
      consentAt,
      input.pushEnabled !== undefined ? (input.pushEnabled ? 1 : 0) : null,
      input.smsEnabled !== undefined ? (input.smsEnabled ? 1 : 0) : null,
      input.reminderDaysBefore ? JSON.stringify(input.reminderDaysBefore) : null,
      nowIso,
      userId
    ]
  });

  return getUserNotificationPrefs(userId);
}

export async function registerDevicePushToken(
  userId: string,
  input: { platform: 'ANDROID' | 'IOS' | 'WEB'; fcmToken: string }
) {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const id = `dpt_${crypto.randomUUID()}`;
  await db.execute({
    sql: `INSERT INTO device_push_tokens (id, user_id, platform, fcm_token, is_active, updated_at, created_at)
          VALUES (?, ?, ?, ?, 1, ?, ?)
          ON CONFLICT(fcm_token) DO UPDATE SET user_id = excluded.user_id, platform = excluded.platform, is_active = 1, updated_at = excluded.updated_at;`,
    args: [id, userId, input.platform, input.fcmToken, nowIso, nowIso]
  });
  return { registered: true, platform: input.platform };
}

export async function listOwnerDeliveryLogs(ownerId: string) {
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT * FROM notification_delivery_logs WHERE owner_id = ? ORDER BY created_at DESC LIMIT 100;`,
    args: [ownerId]
  });
  return res.rows.map((r) => ({
    id: String(r.id),
    recipientUserId: String(r.recipient_user_id),
    channel: String(r.channel),
    provider: String(r.provider),
    templateKey: r.template_key ? String(r.template_key) : null,
    status: String(r.status),
    errorMessage: r.error_message ? String(r.error_message) : null,
    sentAt: r.sent_at ? String(r.sent_at) : null,
    createdAt: String(r.created_at)
  }));
}

/**
 * Runs automated reminders for due/overdue rent bills, lease expiries, and subscription renewals.
 * Enforces:
 *  - Stop reminders after full payment (only bills with balance_paise > 0)
 *  - Reflect remaining balance_paise after partial payment
 *  - Duplicate prevention via unique idempotency_key per bill + trigger + day
 */
export async function runAutomatedReminderSweep(options: { ownerId?: string; referenceDate?: string } = {}) {
  const db = await getDb();
  const refDate = options.referenceDate ?? new Date().toISOString().slice(0, 10);

  let rentRemindersSent = 0;
  let leaseExpiryRemindersSent = 0;
  let subscriptionRemindersSent = 0;
  let duplicatesSkipped = 0;

  // 1. Rent Due & Overdue Reminders (only unpaid/partially paid published/overdue bills)
  const billConds = ["b.status IN ('PUBLISHED', 'PARTIALLY_PAID', 'OVERDUE')", 'b.balance_paise > 0'];
  const billArgs: string[] = [];
  if (options.ownerId) {
    billConds.push('b.owner_id = ?');
    billArgs.push(options.ownerId);
  }

  const billsRes = await db.execute({
    sql: `SELECT b.id, b.owner_id, b.tenant_id, b.bill_number, b.due_date, b.balance_paise,
                 p.name AS property_name, ru.unit_code
          FROM bills b
          JOIN properties p ON p.id = b.property_id
          JOIN rental_units ru ON ru.id = b.unit_id
          WHERE ${billConds.join(' AND ')};`,
    args: billArgs
  });

  const ownerPrefsCache = new Map<string, number[]>();
  const channels: DeliveryChannel[] = ['IN_APP', 'EMAIL', 'WHATSAPP', 'PUSH'];

  for (const b of billsRes.rows) {
    const ownerId = String(b.owner_id);
    let scheduleDays = ownerPrefsCache.get(ownerId);
    if (!scheduleDays) {
      const prefs = await getUserNotificationPrefs(ownerId);
      scheduleDays = prefs.reminderDaysBefore;
      ownerPrefsCache.set(ownerId, scheduleDays);
    }

    const dueDate = String(b.due_date);
    const diffDays = Math.round((Date.parse(`${dueDate}T00:00:00Z`) - Date.parse(`${refDate}T00:00:00Z`)) / 86400000);

    const isScheduledTrigger = scheduleDays.includes(diffDays) || (diffDays < 0 && diffDays % 3 === -1);
    if (!isScheduledTrigger) continue;

    const remainingFormatted = formatInrFromPaise(Number(b.balance_paise));
    const isOverdue = diffDays < 0;
    const title = isOverdue
      ? `Overdue Rent Reminder: ${String(b.bill_number)}`
      : diffDays === 0
        ? `Rent Due Today: ${String(b.bill_number)}`
        : `Upcoming Rent Due in ${diffDays} day(s): ${String(b.bill_number)}`;
    const body = `Outstanding balance of ${remainingFormatted} is due on ${dueDate} for ${String(b.property_name)} (${String(b.unit_code)}).`;

    const res = await dispatchMultiChannelNotification({
      recipientUserId: String(b.tenant_id),
      ownerId,
      category: isOverdue ? 'RENT_OVERDUE' : 'RENT_DUE',
      title,
      body,
      entityType: 'bill',
      entityId: String(b.id),
      channels,
      templateKey: isOverdue ? 'RENT_OVERDUE_REMINDER' : 'RENT_DUE_REMINDER',
      idempotencyBaseKey: `rent_rem:${String(b.id)}:${refDate}:${diffDays}`
    });

    if (res.skippedDuplicate) duplicatesSkipped += 1;
    else rentRemindersSent += 1;
  }

  // 2. Lease Expiry Reminders (30 days or 7 days before end_date)
  const target30 = addDaysIso(refDate, 30);
  const target7 = addDaysIso(refDate, 7);
  const leaseConds = ["la.status = 'ACTIVE'", 'la.end_date IN (?, ?)'];
  const leaseArgs: string[] = [target30, target7];
  if (options.ownerId) {
    leaseConds.push('la.owner_id = ?');
    leaseArgs.push(options.ownerId);
  }

  const leasesRes = await db.execute({
    sql: `SELECT la.id, la.owner_id, la.tenant_id, la.agreement_number, la.end_date, p.name AS property_name, ru.unit_code
          FROM lease_agreements la
          JOIN tenancy_records tr ON tr.id = la.tenancy_id
          JOIN properties p ON p.id = tr.property_id
          JOIN rental_units ru ON ru.id = tr.unit_id
          WHERE ${leaseConds.join(' AND ')};`,
    args: leaseArgs
  });

  for (const l of leasesRes.rows) {
    const endDate = String(l.end_date);
    const daysLeft = endDate === target7 ? 7 : 30;
    const res = await dispatchMultiChannelNotification({
      recipientUserId: String(l.owner_id),
      ownerId: String(l.owner_id),
      category: 'LEASE_EXPIRY',
      title: `Lease Expiring in ${daysLeft} Days`,
      body: `Agreement ${String(l.agreement_number)} for ${String(l.property_name)} (${String(l.unit_code)}) expires on ${endDate}.`,
      entityType: 'lease_agreement',
      entityId: String(l.id),
      channels: ['IN_APP', 'EMAIL'],
      idempotencyBaseKey: `lease_exp:${String(l.id)}:${daysLeft}:${refDate}`
    });
    if (res.skippedDuplicate) duplicatesSkipped += 1;
    else leaseExpiryRemindersSent += 1;
  }

  // 3. Subscription Renewal Reminders
  const subConds = ["status IN ('ACTIVE', 'RENEWAL_DUE')", 'current_period_end IS NOT NULL'];
  const subArgs: string[] = [];
  if (options.ownerId) {
    subConds.push('owner_id = ?');
    subArgs.push(options.ownerId);
  }
  const subsRes = await db.execute({
    sql: `SELECT id, owner_id, status, current_period_end FROM subscriptions WHERE ${subConds.join(' AND ')};`,
    args: subArgs
  });
  for (const s of subsRes.rows) {
    const endDate = String(s.current_period_end).slice(0, 10);
    const diffDays = Math.round((Date.parse(`${endDate}T00:00:00Z`) - Date.parse(`${refDate}T00:00:00Z`)) / 86400000);
    if (diffDays <= 5 && diffDays >= 0) {
      const res = await dispatchMultiChannelNotification({
        recipientUserId: String(s.owner_id),
        ownerId: String(s.owner_id),
        category: 'SUBSCRIPTION_RENEWAL',
        title: 'Aashrya Hub Subscription Renewal Due',
        body: `Your subscription period ends on ${endDate}. Renew manually to continue adding properties and units.`,
        entityType: 'subscription',
        entityId: String(s.id),
        channels: ['IN_APP', 'EMAIL'],
        idempotencyBaseKey: `sub_ren:${String(s.id)}:${refDate}`
      });
      if (res.skippedDuplicate) duplicatesSkipped += 1;
      else subscriptionRemindersSent += 1;
    }
  }

  return {
    referenceDate: refDate,
    rentRemindersSent,
    leaseExpiryRemindersSent,
    subscriptionRemindersSent,
    duplicatesSkipped
  };
}
