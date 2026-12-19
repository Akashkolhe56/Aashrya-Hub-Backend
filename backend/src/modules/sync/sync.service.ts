import { EventEmitter } from 'node:events';
import { getDb } from '../../config/database.js';
import type { UserRole } from '../../types/express.js';

export type SyncEventType =
  | 'property.updated'
  | 'unit.updated'
  | 'tenancy.updated'
  | 'bill.updated'
  | 'payment.updated'
  | 'notification.created'
  | 'maintenance.updated';

export interface SyncEventPayload {
  id: string;
  eventType: SyncEventType;
  entityType: string;
  entityId: string;
  timestampUtc: string;
  targetUserIds: string[];
}

class SyncEventBus extends EventEmitter {}

const bus = new SyncEventBus();
bus.setMaxListeners(500);

export function publishSyncEvent(input: {
  targetUserIds: Array<string | null | undefined>;
  eventType: SyncEventType;
  entityType: string;
  entityId: string;
}): void {
  const uniqueTargets = Array.from(
    new Set(input.targetUserIds.filter((id): id is string => typeof id === 'string' && id.length > 0))
  );
  if (uniqueTargets.length === 0) return;

  const payload: SyncEventPayload = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    eventType: input.eventType,
    entityType: input.entityType,
    entityId: input.entityId,
    timestampUtc: new Date().toISOString(),
    targetUserIds: uniqueTargets
  };

  bus.emit('sync', payload);
}

export function subscribeUserSyncEvents(
  userId: string,
  handler: (event: SyncEventPayload) => void
): () => void {
  const listener = (payload: SyncEventPayload) => {
    if (payload.targetUserIds.includes(userId)) {
      handler(payload);
    }
  };
  bus.on('sync', listener);
  return () => {
    bus.off('sync', listener);
  };
}

export async function getUserSyncStatusSnapshot(userId: string, role: UserRole) {
  const db = await getDb();

  const notifRes = await db.execute({
    sql: `SELECT COUNT(*) AS cnt FROM notifications WHERE recipient_user_id = ? AND is_read = 0`,
    args: [userId]
  });
  const unreadNotifications = Number(notifRes.rows[0]?.cnt ?? 0);

  if (role === 'OWNER') {
    const billsRes = await db.execute({
      sql: `SELECT COUNT(*) AS open_bills, COALESCE(SUM(balance_paise), 0) AS outstanding_paise
            FROM bills
            WHERE owner_id = ? AND status IN ('ISSUED', 'PARTIALLY_PAID', 'OVERDUE')`,
      args: [userId]
    });
    const pendingTenRes = await db.execute({
      sql: `SELECT COUNT(*) AS cnt FROM tenancy_records WHERE owner_id = ? AND status = 'PENDING_APPROVAL'`,
      args: [userId]
    });

    return {
      serverTimeUtc: new Date().toISOString(),
      role,
      unreadNotifications,
      openBillsCount: Number(billsRes.rows[0]?.open_bills ?? 0),
      outstandingPaise: Number(billsRes.rows[0]?.outstanding_paise ?? 0),
      pendingApprovalsCount: Number(pendingTenRes.rows[0]?.cnt ?? 0)
    };
  }

  if (role === 'TENANT') {
    const billsRes = await db.execute({
      sql: `SELECT COUNT(*) AS open_bills, COALESCE(SUM(balance_paise), 0) AS outstanding_paise
            FROM bills
            WHERE tenant_id = ? AND status IN ('ISSUED', 'PARTIALLY_PAID', 'OVERDUE')`,
      args: [userId]
    });
    return {
      serverTimeUtc: new Date().toISOString(),
      role,
      unreadNotifications,
      openBillsCount: Number(billsRes.rows[0]?.open_bills ?? 0),
      outstandingPaise: Number(billsRes.rows[0]?.outstanding_paise ?? 0)
    };
  }

  return {
    serverTimeUtc: new Date().toISOString(),
    role,
    unreadNotifications
  };
}
