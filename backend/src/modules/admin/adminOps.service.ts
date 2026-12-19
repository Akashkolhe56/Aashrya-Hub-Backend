import crypto from 'node:crypto';
import { getDb } from '../../config/database.js';
import { recordAuditLog } from '../../services/audit.service.js';
import { NotFoundError } from '../../utils/appError.js';
import { buildPaginationMeta } from '../../utils/pagination.js';

export async function adminListOwners(filters: { page: number; limit: number; status?: string; search?: string }) {
  const db = await getDb();
  const conds = ["u.role = 'OWNER'"];
  const args: Array<string | number> = [];

  if (filters.status) {
    conds.push('u.status = ?');
    args.push(filters.status);
  }
  if (filters.search) {
    conds.push('(LOWER(u.email) LIKE LOWER(?) OR LOWER(op.full_name) LIKE LOWER(?) OR LOWER(op.business_name) LIKE LOWER(?))');
    const q = `%${filters.search}%`;
    args.push(q, q, q);
  }

  const where = conds.join(' AND ');
  const countRes = await db.execute({
    sql: `SELECT COUNT(*) AS total FROM users u LEFT JOIN owner_profiles op ON op.user_id = u.id WHERE ${where};`,
    args
  });
  const total = Number(countRes.rows[0]?.total ?? 0);
  const offset = (filters.page - 1) * filters.limit;

  const rows = await db.execute({
    sql: `SELECT u.id, u.email, u.phone, u.status, u.created_at, u.last_login_at,
                 op.full_name, op.business_name, op.city,
                 (SELECT COUNT(*) FROM properties p WHERE p.owner_id = u.id AND p.status = 'ACTIVE') AS properties_count,
                 (SELECT s.status FROM subscriptions s WHERE s.owner_id = u.id ORDER BY s.created_at DESC LIMIT 1) AS subscription_status,
                 (SELECT ga.onboarding_status FROM gateway_accounts ga WHERE ga.owner_id = u.id ORDER BY ga.updated_at DESC LIMIT 1) AS gateway_status
          FROM users u
          LEFT JOIN owner_profiles op ON op.user_id = u.id
          WHERE ${where}
          ORDER BY u.created_at DESC
          LIMIT ? OFFSET ?;`,
    args: [...args, filters.limit, offset]
  });

  return {
    items: rows.rows.map((r) => ({
      id: String(r.id),
      email: r.email ? String(r.email) : null,
      phone: r.phone ? String(r.phone) : null,
      status: String(r.status),
      fullName: r.full_name ? String(r.full_name) : null,
      businessName: r.business_name ? String(r.business_name) : null,
      city: r.city ? String(r.city) : null,
      propertiesCount: Number(r.properties_count ?? 0),
      subscriptionStatus: r.subscription_status ? String(r.subscription_status) : 'NONE',
      gatewayStatus: r.gateway_status ? String(r.gateway_status) : 'NOT_STARTED',
      lastLoginAt: r.last_login_at ? String(r.last_login_at) : null,
      createdAt: String(r.created_at)
    })),
    pagination: buildPaginationMeta(filters.page, filters.limit, total)
  };
}

export async function adminListTenants(filters: { page: number; limit: number; search?: string }) {
  const db = await getDb();
  const conds = ["u.role = 'TENANT'"];
  const args: Array<string | number> = [];

  if (filters.search) {
    conds.push('(LOWER(u.email) LIKE LOWER(?) OR LOWER(tp.full_name) LIKE LOWER(?))');
    const q = `%${filters.search}%`;
    args.push(q, q);
  }
  const where = conds.join(' AND ');
  const countRes = await db.execute({
    sql: `SELECT COUNT(*) AS total FROM users u LEFT JOIN tenant_profiles tp ON tp.user_id = u.id WHERE ${where};`,
    args
  });
  const total = Number(countRes.rows[0]?.total ?? 0);
  const offset = (filters.page - 1) * filters.limit;

  const rows = await db.execute({
    sql: `SELECT u.id, u.email, u.phone, u.status, u.created_at, tp.full_name,
                 (SELECT COUNT(*) FROM tenancy_records tr WHERE tr.tenant_id = u.id AND tr.status = 'ACTIVE') AS active_tenancies
          FROM users u
          LEFT JOIN tenant_profiles tp ON tp.user_id = u.id
          WHERE ${where}
          ORDER BY u.created_at DESC
          LIMIT ? OFFSET ?;`,
    args: [...args, filters.limit, offset]
  });

  return {
    items: rows.rows.map((r) => ({
      id: String(r.id),
      email: r.email ? String(r.email) : null,
      phone: r.phone ? String(r.phone) : null,
      status: String(r.status),
      fullName: r.full_name ? String(r.full_name) : null,
      activeTenanciesCount: Number(r.active_tenancies ?? 0),
      createdAt: String(r.created_at)
    })),
    pagination: buildPaginationMeta(filters.page, filters.limit, total)
  };
}

export async function adminSetUserStatus(
  adminId: string,
  targetUserId: string,
  newStatus: 'SUSPENDED' | 'ACTIVE',
  reason?: string
) {
  const db = await getDb();
  const nowIso = new Date().toISOString();

  const tx = await db.transaction('write');
  try {
    const res = await tx.execute({
      sql: `UPDATE users SET status = ?, updated_at = ?
            WHERE id = ? AND role != 'SUPER_ADMIN';`,
      args: [newStatus, nowIso, targetUserId]
    });
    if (res.rowsAffected === 0) {
      throw new NotFoundError('User account not found', 'USER_NOT_FOUND');
    }

    if (newStatus === 'SUSPENDED') {
      await tx.execute({
        sql: 'UPDATE sessions SET revoked_at = ? WHERE user_id = ? AND revoked_at IS NULL;',
        args: [nowIso, targetUserId]
      });
    }

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  await recordAuditLog({
    actorUserId: adminId,
    actorRole: 'SUPER_ADMIN',
    action: newStatus === 'SUSPENDED' ? 'ADMIN_ACCOUNT_SUSPENDED' : 'ADMIN_ACCOUNT_RESTORED',
    entityType: 'user',
    entityId: targetUserId,
    metadata: { reason: reason ?? null }
  });

  return { userId: targetUserId, status: newStatus };
}

export async function adminListAuditLogs(filters: { page: number; limit: number }) {
  const db = await getDb();
  const countRes = await db.execute('SELECT COUNT(*) AS total FROM audit_logs;');
  const total = Number(countRes.rows[0]?.total ?? 0);
  const offset = (filters.page - 1) * filters.limit;

  const rows = await db.execute({
    sql: 'SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT ? OFFSET ?;',
    args: [filters.limit, offset]
  });

  return {
    items: rows.rows.map((r) => ({
      id: String(r.id),
      actorUserId: r.actor_user_id ? String(r.actor_user_id) : null,
      actorRole: r.actor_role ? String(r.actor_role) : null,
      ownerScopeId: r.owner_scope_id ? String(r.owner_scope_id) : null,
      action: String(r.action),
      entityType: String(r.entity_type),
      entityId: r.entity_id ? String(r.entity_id) : null,
      metadata: typeof r.metadata_json === 'string' ? JSON.parse(r.metadata_json) : {},
      ipAddress: r.ip_address ? String(r.ip_address) : null,
      createdAt: String(r.created_at)
    })),
    pagination: buildPaginationMeta(filters.page, filters.limit, total)
  };
}

export async function createSupportTicket(
  userId: string,
  role: string,
  input: { subject: string; category: string; description: string; priority: string }
) {
  const db = await getDb();
  const id = `tkt_${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();
  await db.execute({
    sql: `INSERT INTO support_tickets (id, created_by_user_id, owner_id, subject, category, description, priority, status, created_at, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, 'OPEN', ?, ?);`,
    args: [
      id,
      userId,
      role === 'OWNER' ? userId : null,
      input.subject,
      input.category,
      input.description,
      input.priority,
      nowIso,
      nowIso
    ]
  });

  return {
    id,
    subject: input.subject,
    category: input.category,
    priority: input.priority,
    status: 'OPEN',
    createdAt: nowIso
  };
}

export async function listUserSupportTickets(userId: string) {
  const db = await getDb();
  const res = await db.execute({
    sql: 'SELECT * FROM support_tickets WHERE created_by_user_id = ? ORDER BY created_at DESC;',
    args: [userId]
  });
  return res.rows.map((r) => ({
    id: String(r.id),
    subject: String(r.subject),
    category: String(r.category),
    description: String(r.description),
    priority: String(r.priority),
    status: String(r.status),
    createdAt: String(r.created_at)
  }));
}

export async function adminListAllSupportTickets() {
  const db = await getDb();
  const res = await db.execute(
    `SELECT st.*, u.email AS creator_email, u.role AS creator_role
     FROM support_tickets st
     JOIN users u ON u.id = st.created_by_user_id
     ORDER BY st.created_at DESC LIMIT 100;`
  );
  return res.rows.map((r) => ({
    id: String(r.id),
    createdByUserId: String(r.created_by_user_id),
    creatorEmail: r.creator_email ? String(r.creator_email) : null,
    creatorRole: String(r.creator_role),
    subject: String(r.subject),
    category: String(r.category),
    description: String(r.description),
    priority: String(r.priority),
    status: String(r.status),
    assignedAdminId: r.assigned_admin_id ? String(r.assigned_admin_id) : null,
    createdAt: String(r.created_at)
  }));
}

export async function adminUpdateSupportTicket(
  adminId: string,
  ticketId: string,
  input: { status?: string; priority?: string; assignToSelf?: boolean }
) {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const resolvedAt = input.status === 'RESOLVED' || input.status === 'CLOSED' ? nowIso : null;
  const res = await db.execute({
    sql: `UPDATE support_tickets SET
            status = COALESCE(?, status),
            priority = COALESCE(?, priority),
            assigned_admin_id = CASE WHEN ? THEN ? ELSE assigned_admin_id END,
            resolved_at = COALESCE(?, resolved_at),
            updated_at = ?
          WHERE id = ?;`,
    args: [
      input.status ?? null,
      input.priority ?? null,
      input.assignToSelf ? 1 : 0,
      adminId,
      resolvedAt,
      nowIso,
      ticketId
    ]
  });
  if (res.rowsAffected === 0) {
    throw new NotFoundError('Support ticket not found', 'TICKET_NOT_FOUND');
  }
  return { ticketId, updated: true };
}

export async function adminGetPlatformSettings() {
  const db = await getDb();
  const res = await db.execute('SELECT key, value_json, updated_at FROM platform_settings ORDER BY key ASC;');
  return res.rows.map((r) => ({
    key: String(r.key),
    value: typeof r.value_json === 'string' ? JSON.parse(r.value_json) : {},
    updatedAt: String(r.updated_at)
  }));
}

export async function adminUpsertPlatformSetting(adminId: string, key: string, value: Record<string, unknown>) {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  await db.execute({
    sql: `INSERT INTO platform_settings (key, value_json, updated_by_user_id, updated_at)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_by_user_id = excluded.updated_by_user_id, updated_at = excluded.updated_at;`,
    args: [key, JSON.stringify(value), adminId, nowIso]
  });

  await recordAuditLog({
    actorUserId: adminId,
    actorRole: 'SUPER_ADMIN',
    action: 'ADMIN_SETTING_UPDATED',
    entityType: 'platform_setting',
    entityId: key
  });

  return { key, value, updatedAt: nowIso };
}
