import crypto from 'node:crypto';
import { getDb } from '../../config/database.js';
import { dispatchMultiChannelNotification } from '../../integrations/notifications/channelDispatchers.js';
import type { UserRole } from '../../types/express.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../utils/appError.js';
import { buildPaginationMeta } from '../../utils/pagination.js';

export async function createMaintenanceRequest(
  tenantId: string,
  input: {
    tenancyId: string;
    category: string;
    title: string;
    description: string;
    priority: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    attachmentDocumentId?: string;
  }
) {
  const db = await getDb();
  const tenRes = await db.execute({
    sql: `SELECT tr.id, tr.owner_id, tr.property_id, tr.unit_id, tr.status, p.name AS property_name, ru.unit_code
          FROM tenancy_records tr
          JOIN properties p ON p.id = tr.property_id
          JOIN rental_units ru ON ru.id = tr.unit_id
          WHERE tr.id = ? AND tr.tenant_id = ? LIMIT 1;`,
    args: [input.tenancyId, tenantId]
  });
  const ten = tenRes.rows[0];
  if (!ten) {
    throw new ForbiddenError('Tenancy not found for tenant', 'FORBIDDEN');
  }
  if (!['ACTIVE', 'MOVING_OUT'].includes(String(ten.status))) {
    throw new ConflictError('Maintenance requests require an ACTIVE tenancy', undefined, 'INVALID_TENANCY_STATE');
  }

  const requestId = `mnt_${crypto.randomUUID()}`;
  const ownerId = String(ten.owner_id);
  const nowIso = new Date().toISOString();

  const tx = await db.transaction('write');
  try {
    await tx.execute({
      sql: `INSERT INTO maintenance_requests
        (id, owner_id, tenant_id, tenancy_id, property_id, unit_id, category, title, description, priority, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'NEW', ?, ?);`,
      args: [
        requestId,
        ownerId,
        tenantId,
        input.tenancyId,
        String(ten.property_id),
        String(ten.unit_id),
        input.category,
        input.title,
        input.description,
        input.priority,
        nowIso,
        nowIso
      ]
    });

    await tx.execute({
      sql: `INSERT INTO maintenance_comments (id, request_id, author_user_id, message, attachment_document_id, status_change_to, created_at)
            VALUES (?, ?, ?, ?, ?, 'NEW', ?);`,
      args: [
        `mc_${crypto.randomUUID()}`,
        requestId,
        tenantId,
        `Request created: ${input.title}`,
        input.attachmentDocumentId ?? null,
        nowIso
      ]
    });

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  await dispatchMultiChannelNotification({
    recipientUserId: ownerId,
    ownerId,
    category: 'MAINTENANCE_NEW',
    title: `New Maintenance Request (${String(ten.unit_code)})`,
    body: `${input.title} — ${String(ten.property_name)}`,
    entityType: 'maintenance_request',
    entityId: requestId,
    channels: ['IN_APP', 'PUSH']
  });

  return getMaintenanceDetail({ userId: tenantId, role: 'TENANT' }, requestId);
}

export async function listMaintenanceRequests(
  actor: { userId: string; role: UserRole },
  filters: { page: number; limit: number; propertyId?: string; status?: string; priority?: string }
) {
  const db = await getDb();
  const conds: string[] = [];
  const args: Array<string | number> = [];

  if (actor.role === 'OWNER') {
    conds.push('mr.owner_id = ?');
    args.push(actor.userId);
  } else if (actor.role === 'TENANT') {
    conds.push('mr.tenant_id = ?');
    args.push(actor.userId);
  } else {
    conds.push('1=1');
  }

  if (filters.propertyId) {
    conds.push('mr.property_id = ?');
    args.push(filters.propertyId);
  }
  if (filters.status) {
    conds.push('mr.status = ?');
    args.push(filters.status);
  }
  if (filters.priority) {
    conds.push('mr.priority = ?');
    args.push(filters.priority);
  }

  const where = conds.join(' AND ');
  const countRes = await db.execute({ sql: `SELECT COUNT(*) AS total FROM maintenance_requests mr WHERE ${where};`, args });
  const total = Number(countRes.rows[0]?.total ?? 0);
  const offset = (filters.page - 1) * filters.limit;

  const res = await db.execute({
    sql: `SELECT mr.*, p.name AS property_name, ru.unit_code, tp.full_name AS tenant_name
          FROM maintenance_requests mr
          JOIN properties p ON p.id = mr.property_id
          JOIN rental_units ru ON ru.id = mr.unit_id
          LEFT JOIN tenant_profiles tp ON tp.user_id = mr.tenant_id
          WHERE ${where}
          ORDER BY mr.created_at DESC
          LIMIT ? OFFSET ?;`,
    args: [...args, filters.limit, offset]
  });

  return {
    items: res.rows.map((r) => ({
      id: String(r.id),
      propertyId: String(r.property_id),
      propertyName: String(r.property_name),
      unitId: String(r.unit_id),
      unitCode: String(r.unit_code),
      tenancyId: String(r.tenancy_id),
      tenantName: r.tenant_name ? String(r.tenant_name) : null,
      category: String(r.category),
      title: String(r.title),
      priority: String(r.priority),
      status: String(r.status),
      assignedToName: r.assigned_to_name ? String(r.assigned_to_name) : null,
      createdAt: String(r.created_at),
      updatedAt: String(r.updated_at)
    })),
    pagination: buildPaginationMeta(filters.page, filters.limit, total)
  };
}

export async function getMaintenanceDetail(actor: { userId: string; role: UserRole }, requestId: string) {
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT mr.*, p.name AS property_name, ru.unit_code, tp.full_name AS tenant_name
          FROM maintenance_requests mr
          JOIN properties p ON p.id = mr.property_id
          JOIN rental_units ru ON ru.id = mr.unit_id
          LEFT JOIN tenant_profiles tp ON tp.user_id = mr.tenant_id
          WHERE mr.id = ? LIMIT 1;`,
    args: [requestId]
  });
  const r = res.rows[0];
  if (!r) {
    throw new NotFoundError('Maintenance request not found', 'MAINTENANCE_NOT_FOUND');
  }
  if (actor.role === 'OWNER' && String(r.owner_id) !== actor.userId) {
    throw new NotFoundError('Maintenance request not found', 'MAINTENANCE_NOT_FOUND');
  }
  if (actor.role === 'TENANT' && String(r.tenant_id) !== actor.userId) {
    throw new ForbiddenError('You do not have access to this maintenance request', 'FORBIDDEN');
  }

  const commentsRes = await db.execute({
    sql: `SELECT mc.*, u.role AS author_role
          FROM maintenance_comments mc
          JOIN users u ON u.id = mc.author_user_id
          WHERE mc.request_id = ?
          ORDER BY mc.created_at ASC;`,
    args: [requestId]
  });

  return {
    id: String(r.id),
    ownerId: String(r.owner_id),
    tenantId: String(r.tenant_id),
    tenancyId: String(r.tenancy_id),
    propertyId: String(r.property_id),
    propertyName: String(r.property_name),
    unitId: String(r.unit_id),
    unitCode: String(r.unit_code),
    tenantName: r.tenant_name ? String(r.tenant_name) : null,
    category: String(r.category),
    title: String(r.title),
    description: String(r.description),
    priority: String(r.priority),
    status: String(r.status),
    assignedToName: r.assigned_to_name ? String(r.assigned_to_name) : null,
    assignedToPhone: r.assigned_to_phone ? String(r.assigned_to_phone) : null,
    resolutionNotes: r.resolution_notes ? String(r.resolution_notes) : null,
    resolvedAt: r.resolved_at ? String(r.resolved_at) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    activityHistory: commentsRes.rows.map((c) => ({
      id: String(c.id),
      authorUserId: String(c.author_user_id),
      authorRole: String(c.author_role),
      message: String(c.message),
      attachmentDocumentId: c.attachment_document_id ? String(c.attachment_document_id) : null,
      statusChangeTo: c.status_change_to ? String(c.status_change_to) : null,
      createdAt: String(c.created_at)
    }))
  };
}

export async function updateMaintenanceRequest(
  ownerId: string,
  requestId: string,
  input: {
    status?: 'NEW' | 'PENDING' | 'IN_PROGRESS' | 'RESOLVED' | 'REJECTED';
    priority?: 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT';
    assignedToName?: string | null;
    assignedToPhone?: string | null;
    resolutionNotes?: string | null;
  }
) {
  const existing = await getMaintenanceDetail({ userId: ownerId, role: 'OWNER' }, requestId);
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const resolvedAt =
    input.status === 'RESOLVED' ? nowIso : input.status ? null : existing.resolvedAt;

  const tx = await db.transaction('write');
  try {
    await tx.execute({
      sql: `UPDATE maintenance_requests SET
              status = COALESCE(?, status),
              priority = COALESCE(?, priority),
              assigned_to_name = CASE WHEN ? THEN ? ELSE assigned_to_name END,
              assigned_to_phone = CASE WHEN ? THEN ? ELSE assigned_to_phone END,
              resolution_notes = CASE WHEN ? THEN ? ELSE resolution_notes END,
              resolved_at = ?,
              updated_at = ?
            WHERE id = ? AND owner_id = ?;`,
      args: [
        input.status ?? null,
        input.priority ?? null,
        'assignedToName' in input ? 1 : 0,
        input.assignedToName ?? null,
        'assignedToPhone' in input ? 1 : 0,
        input.assignedToPhone ?? null,
        'resolutionNotes' in input ? 1 : 0,
        input.resolutionNotes ?? null,
        resolvedAt,
        nowIso,
        requestId,
        ownerId
      ]
    });

    if (input.status && input.status !== existing.status) {
      await tx.execute({
        sql: `INSERT INTO maintenance_comments (id, request_id, author_user_id, message, status_change_to, created_at)
              VALUES (?, ?, ?, ?, ?, ?);`,
        args: [
          `mc_${crypto.randomUUID()}`,
          requestId,
          ownerId,
          input.resolutionNotes ? `Status changed to ${input.status}: ${input.resolutionNotes}` : `Status changed to ${input.status}`,
          input.status,
          nowIso
        ]
      });
    }

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  if (input.status && input.status !== existing.status) {
    await dispatchMultiChannelNotification({
      recipientUserId: existing.tenantId,
      ownerId,
      category: 'MAINTENANCE_UPDATE',
      title: `Maintenance ${input.status}: ${existing.title}`,
      body: input.resolutionNotes ?? `Your request status is now ${input.status}.`,
      entityType: 'maintenance_request',
      entityId: requestId,
      channels: ['IN_APP', 'PUSH']
    });
  }

  return getMaintenanceDetail({ userId: ownerId, role: 'OWNER' }, requestId);
}

export async function addMaintenanceComment(
  actor: { userId: string; role: UserRole },
  requestId: string,
  input: { message: string; attachmentDocumentId?: string }
) {
  const existing = await getMaintenanceDetail(actor, requestId);
  const db = await getDb();
  const nowIso = new Date().toISOString();

  await db.execute({
    sql: `INSERT INTO maintenance_comments (id, request_id, author_user_id, message, attachment_document_id, created_at)
          VALUES (?, ?, ?, ?, ?, ?);`,
    args: [
      `mc_${crypto.randomUUID()}`,
      requestId,
      actor.userId,
      input.message,
      input.attachmentDocumentId ?? null,
      nowIso
    ]
  });

  const recipientId = actor.userId === existing.ownerId ? existing.tenantId : existing.ownerId;
  await dispatchMultiChannelNotification({
    recipientUserId: recipientId,
    ownerId: existing.ownerId,
    category: 'MAINTENANCE_COMMENT',
    title: `New comment on: ${existing.title}`,
    body: input.message.slice(0, 140),
    entityType: 'maintenance_request',
    entityId: requestId,
    channels: ['IN_APP']
  });

  return getMaintenanceDetail(actor, requestId);
}
