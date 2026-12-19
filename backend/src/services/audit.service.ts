import crypto from 'node:crypto';
import { getDb } from '../config/database.js';
import type { UserRole } from '../types/express.js';
import { logger } from '../utils/logger.js';

export interface AuditLogInput {
  actorUserId?: string | null;
  actorRole?: UserRole | string | null;
  ownerScopeId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadata?: Record<string, unknown>;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export async function recordAuditLog(input: AuditLogInput): Promise<void> {
  try {
    const db = await getDb();
    await db.execute({
      sql: `INSERT INTO audit_logs
        (id, actor_user_id, actor_role, owner_scope_id, action, entity_type, entity_id, metadata_json, ip_address, user_agent)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      args: [
        `aud_${crypto.randomUUID()}`,
        input.actorUserId ?? null,
        input.actorRole ?? null,
        input.ownerScopeId ?? null,
        input.action,
        input.entityType,
        input.entityId ?? null,
        JSON.stringify(input.metadata ?? {}),
        input.ipAddress ?? null,
        input.userAgent ?? null
      ]
    });
  } catch (err) {
    // Audit logging failures should be surfaced to logs without hiding the primary failure
    logger.error({ err, action: input.action }, 'Failed to write audit log entry');
  }
}
