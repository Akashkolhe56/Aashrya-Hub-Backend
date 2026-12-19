import crypto from 'node:crypto';
import path from 'node:path';
import { getDb } from '../../config/database.js';
import { env } from '../../config/env.js';
import { verifySignedLocalToken } from '../../integrations/storage/demoStorage.adapter.js';
import { getStorageAdapter } from '../../integrations/storage/storageFactory.js';
import { recordAuditLog } from '../../services/audit.service.js';
import type { UserRole } from '../../types/express.js';
import { BadRequestError, ForbiddenError, NotFoundError, UnauthorizedError } from '../../utils/appError.js';
import { buildPaginationMeta } from '../../utils/pagination.js';
import { assertValidDocumentFile } from './fileMagic.js';

const SENSITIVE_CATEGORIES = new Set(['TENANT_KYC', 'PAYMENT_PROOF']);
const OWNER_ONLY_CATEGORIES = new Set(['PROPERTY_DOC', 'EXPENSE_RECEIPT', 'UPI_QR_IMAGE']);

function sanitizeFilename(name: string): string {
  const base = path.basename(name).replace(/[^\w.\-]+/g, '_');
  return base.slice(0, 120) || 'document';
}

async function logDocumentAccess(params: {
  documentId: string;
  userId: string;
  accessType: 'UPLOAD' | 'SIGNED_URL_READ' | 'DOWNLOAD' | 'DELETE';
  ipAddress?: string | null;
  userAgent?: string | null;
}) {
  const db = await getDb();
  await db.execute({
    sql: `INSERT INTO document_access_logs (id, document_id, accessed_by_user_id, access_type, ip_address, user_agent)
          VALUES (?, ?, ?, ?, ?, ?);`,
    args: [
      `dal_${crypto.randomUUID()}`,
      params.documentId,
      params.userId,
      params.accessType,
      params.ipAddress ?? null,
      params.userAgent ?? null
    ]
  });
}

async function assertCanAccessDocument(
  actor: { userId: string; role: UserRole },
  doc: Record<string, unknown>
): Promise<void> {
  if (doc.deleted_at) {
    throw new NotFoundError('Document not found', 'DOCUMENT_NOT_FOUND');
  }

  if (actor.role === 'SUPER_ADMIN') {
    return;
  }

  if (actor.role === 'OWNER') {
    if (String(doc.owner_id ?? '') !== actor.userId && String(doc.uploaded_by_user_id) !== actor.userId) {
      throw new NotFoundError('Document not found', 'DOCUMENT_NOT_FOUND');
    }
    return;
  }

  // TENANT access rules
  const isOwnerOfDoc =
    String(doc.tenant_id ?? '') === actor.userId || String(doc.uploaded_by_user_id) === actor.userId;

  if (!isOwnerOfDoc || OWNER_ONLY_CATEGORIES.has(String(doc.category))) {
    throw new ForbiddenError('You do not have permission to access this document', 'FORBIDDEN');
  }
}

export async function uploadPrivateDocument(
  actor: { userId: string; role: UserRole },
  file: { buffer: Buffer; originalname: string; mimetype: string },
  input: {
    category: string;
    propertyId?: string;
    unitId?: string;
    tenancyId?: string;
    tenantId?: string;
    isSensitive?: boolean;
  },
  meta: { ipAddress?: string | null; userAgent?: string | null }
) {
  const mime = assertValidDocumentFile(file.buffer, file.mimetype, env.MAX_UPLOAD_BYTES);
  const db = await getDb();

  let resolvedOwnerId: string | null = actor.role === 'OWNER' ? actor.userId : null;
  let resolvedTenantId: string | null = actor.role === 'TENANT' ? actor.userId : input.tenantId ?? null;
  let resolvedPropertyId: string | null = input.propertyId ?? null;
  let resolvedUnitId: string | null = input.unitId ?? null;
  const resolvedTenancyId: string | null = input.tenancyId ?? null;

  if (actor.role === 'OWNER') {
    if (resolvedPropertyId) {
      const p = await db.execute({
        sql: 'SELECT id FROM properties WHERE id = ? AND owner_id = ? LIMIT 1;',
        args: [resolvedPropertyId, actor.userId]
      });
      if (p.rows.length === 0) throw new NotFoundError('Property not found', 'PROPERTY_NOT_FOUND');
    }
    if (resolvedUnitId) {
      const u = await db.execute({
        sql: 'SELECT property_id FROM rental_units WHERE id = ? AND owner_id = ? LIMIT 1;',
        args: [resolvedUnitId, actor.userId]
      });
      if (u.rows.length === 0) throw new NotFoundError('Unit not found', 'UNIT_NOT_FOUND');
      resolvedPropertyId = resolvedPropertyId ?? String(u.rows[0]!.property_id);
    }
    if (resolvedTenancyId) {
      const t = await db.execute({
        sql: 'SELECT tenant_id, property_id, unit_id FROM tenancy_records WHERE id = ? AND owner_id = ? LIMIT 1;',
        args: [resolvedTenancyId, actor.userId]
      });
      if (t.rows.length === 0) throw new NotFoundError('Tenancy not found', 'TENANCY_NOT_FOUND');
      resolvedTenantId = resolvedTenantId ?? String(t.rows[0]!.tenant_id);
      resolvedPropertyId = resolvedPropertyId ?? String(t.rows[0]!.property_id);
      resolvedUnitId = resolvedUnitId ?? String(t.rows[0]!.unit_id);
    }
  } else if (actor.role === 'TENANT') {
    if (OWNER_ONLY_CATEGORIES.has(input.category)) {
      throw new ForbiddenError('Tenants cannot upload owner-only document categories', 'FORBIDDEN');
    }
    if (resolvedTenancyId) {
      const t = await db.execute({
        sql: 'SELECT owner_id, property_id, unit_id FROM tenancy_records WHERE id = ? AND tenant_id = ? LIMIT 1;',
        args: [resolvedTenancyId, actor.userId]
      });
      if (t.rows.length === 0) throw new ForbiddenError('Tenancy not found for tenant', 'FORBIDDEN');
      resolvedOwnerId = String(t.rows[0]!.owner_id);
      resolvedPropertyId = String(t.rows[0]!.property_id);
      resolvedUnitId = String(t.rows[0]!.unit_id);
    } else {
      // Check if tenant has a pending/active tenancy to attach owner scope if not passed
      const t = await db.execute({
        sql: `SELECT owner_id, property_id, unit_id FROM tenancy_records
              WHERE tenant_id = ? AND status IN ('PENDING_APPROVAL', 'ACTIVE', 'MOVING_OUT')
              ORDER BY created_at DESC LIMIT 1;`,
        args: [actor.userId]
      });
      if (t.rows[0]) {
        resolvedOwnerId = String(t.rows[0].owner_id);
        resolvedPropertyId = resolvedPropertyId ?? String(t.rows[0].property_id);
        resolvedUnitId = resolvedUnitId ?? String(t.rows[0].unit_id);
      }
    }
  }

  const docId = `doc_${crypto.randomUUID()}`;
  const safeName = sanitizeFilename(file.originalname);
  const storageKey = `private/${resolvedOwnerId ?? actor.userId}/${input.category.toLowerCase()}/${docId}-${safeName}`;
  const checksumSha256 = crypto.createHash('sha256').update(file.buffer).digest('hex');
  const isSensitive = input.isSensitive ?? SENSITIVE_CATEGORIES.has(input.category);

  const storage = getStorageAdapter();
  await storage.putObject({
    key: storageKey,
    body: file.buffer,
    contentType: mime
  });

  const nowIso = new Date().toISOString();
  await db.execute({
    sql: `INSERT INTO documents
      (id, owner_id, uploaded_by_user_id, tenant_id, property_id, unit_id, tenancy_id, category, is_sensitive, original_filename, mime_type, size_bytes, storage_provider, storage_key, checksum_sha256, scan_status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'SKIPPED', ?);`,
    args: [
      docId,
      resolvedOwnerId,
      actor.userId,
      resolvedTenantId,
      resolvedPropertyId,
      resolvedUnitId,
      resolvedTenancyId,
      input.category,
      isSensitive ? 1 : 0,
      safeName,
      mime,
      file.buffer.length,
      storage.provider,
      storageKey,
      checksumSha256,
      nowIso
    ]
  });

  await logDocumentAccess({
    documentId: docId,
    userId: actor.userId,
    accessType: 'UPLOAD',
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent
  });

  return {
    id: docId,
    category: input.category,
    isSensitive,
    originalFilename: safeName,
    mimeType: mime,
    sizeBytes: file.buffer.length,
    storageProvider: storage.provider,
    checksumSha256,
    createdAt: nowIso
  };
}

export async function listDocuments(
  actor: { userId: string; role: UserRole },
  filters: {
    page: number;
    limit: number;
    category?: string;
    propertyId?: string;
    tenancyId?: string;
    isSensitive?: boolean;
  }
) {
  const db = await getDb();
  const conds = ['d.deleted_at IS NULL'];
  const args: Array<string | number> = [];

  if (actor.role === 'OWNER') {
    conds.push('(d.owner_id = ? OR d.uploaded_by_user_id = ?)');
    args.push(actor.userId, actor.userId);
  } else if (actor.role === 'TENANT') {
    conds.push('(d.tenant_id = ? OR d.uploaded_by_user_id = ?)');
    conds.push("d.category NOT IN ('PROPERTY_DOC', 'EXPENSE_RECEIPT', 'UPI_QR_IMAGE')");
    args.push(actor.userId, actor.userId);
  }

  if (filters.category) {
    conds.push('d.category = ?');
    args.push(filters.category);
  }
  if (filters.propertyId) {
    conds.push('d.property_id = ?');
    args.push(filters.propertyId);
  }
  if (filters.tenancyId) {
    conds.push('d.tenancy_id = ?');
    args.push(filters.tenancyId);
  }
  if (filters.isSensitive !== undefined) {
    conds.push('d.is_sensitive = ?');
    args.push(filters.isSensitive ? 1 : 0);
  }

  const where = conds.join(' AND ');
  const countRes = await db.execute({ sql: `SELECT COUNT(*) AS total FROM documents d WHERE ${where};`, args });
  const total = Number(countRes.rows[0]?.total ?? 0);
  const offset = (filters.page - 1) * filters.limit;

  const rowsRes = await db.execute({
    sql: `SELECT id, owner_id, uploaded_by_user_id, tenant_id, property_id, unit_id, tenancy_id,
                 category, is_sensitive, original_filename, mime_type, size_bytes, storage_provider, checksum_sha256, created_at
          FROM documents d
          WHERE ${where}
          ORDER BY d.created_at DESC
          LIMIT ? OFFSET ?;`,
    args: [...args, filters.limit, offset]
  });

  return {
    items: rowsRes.rows.map((r) => ({
      id: String(r.id),
      category: String(r.category),
      isSensitive: Number(r.is_sensitive) === 1,
      originalFilename: String(r.original_filename),
      mimeType: String(r.mime_type),
      sizeBytes: Number(r.size_bytes),
      propertyId: r.property_id ? String(r.property_id) : null,
      unitId: r.unit_id ? String(r.unit_id) : null,
      tenancyId: r.tenancy_id ? String(r.tenancy_id) : null,
      storageProvider: String(r.storage_provider),
      createdAt: String(r.created_at)
    })),
    pagination: buildPaginationMeta(filters.page, filters.limit, total)
  };
}

export async function getSignedDocumentDownloadUrl(
  actor: { userId: string; role: UserRole },
  documentId: string,
  meta: { ipAddress?: string | null; userAgent?: string | null }
) {
  const db = await getDb();
  const res = await db.execute({
    sql: 'SELECT * FROM documents WHERE id = ? LIMIT 1;',
    args: [documentId]
  });
  const doc = res.rows[0];
  if (!doc) {
    throw new NotFoundError('Document not found', 'DOCUMENT_NOT_FOUND');
  }

  await assertCanAccessDocument(actor, doc as Record<string, unknown>);

  const storage = getStorageAdapter();
  const signed = await storage.getSignedReadUrl({
    key: String(doc.storage_key),
    documentId,
    ttlSeconds: env.STORAGE_SIGNED_URL_TTL_SECONDS,
    filename: String(doc.original_filename),
    contentType: String(doc.mime_type)
  });

  await logDocumentAccess({
    documentId,
    userId: actor.userId,
    accessType: 'SIGNED_URL_READ',
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent
  });

  if (Number(doc.is_sensitive) === 1) {
    await recordAuditLog({
      actorUserId: actor.userId,
      actorRole: actor.role,
      ownerScopeId: doc.owner_id ? String(doc.owner_id) : null,
      action: 'SENSITIVE_DOCUMENT_SIGNED_URL_ISSUED',
      entityType: 'document',
      entityId: documentId,
      ipAddress: meta.ipAddress,
      userAgent: meta.userAgent
    });
  }

  return {
    documentId,
    originalFilename: String(doc.original_filename),
    mimeType: String(doc.mime_type),
    signedUrl: signed.url,
    expiresAt: signed.expiresAt
  };
}

export async function streamLocalSignedDocument(token: string) {
  const parsed = verifySignedLocalToken(token);
  if (!parsed) {
    throw new UnauthorizedError('Signed document URL is invalid or has expired', 'INVALID_SIGNED_URL');
  }

  const db = await getDb();
  const res = await db.execute({
    sql: 'SELECT id, original_filename, mime_type, storage_key, deleted_at FROM documents WHERE id = ? LIMIT 1;',
    args: [parsed.docId]
  });
  const doc = res.rows[0];
  if (!doc || doc.deleted_at || String(doc.storage_key) !== parsed.key) {
    throw new NotFoundError('Document not found', 'DOCUMENT_NOT_FOUND');
  }

  const storage = getStorageAdapter();
  const buffer = await storage.getObjectBuffer(String(doc.storage_key));

  return {
    filename: String(doc.original_filename),
    mimeType: String(doc.mime_type),
    buffer
  };
}

export async function getDocumentAccessLogs(actor: { userId: string; role: UserRole }, documentId: string) {
  const db = await getDb();
  const res = await db.execute({ sql: 'SELECT * FROM documents WHERE id = ? LIMIT 1;', args: [documentId] });
  const doc = res.rows[0];
  if (!doc) {
    throw new NotFoundError('Document not found', 'DOCUMENT_NOT_FOUND');
  }
  await assertCanAccessDocument(actor, doc as Record<string, unknown>);

  const logsRes = await db.execute({
    sql: `SELECT dal.*, u.role AS actor_role
          FROM document_access_logs dal
          JOIN users u ON u.id = dal.accessed_by_user_id
          WHERE dal.document_id = ?
          ORDER BY dal.created_at DESC
          LIMIT 50;`,
    args: [documentId]
  });

  return logsRes.rows.map((l) => ({
    id: String(l.id),
    accessedByUserId: String(l.accessed_by_user_id),
    actorRole: String(l.actor_role),
    accessType: String(l.access_type),
    ipAddress: l.ip_address ? String(l.ip_address) : null,
    createdAt: String(l.created_at)
  }));
}

export async function deletePrivateDocument(
  actor: { userId: string; role: UserRole },
  documentId: string,
  meta: { ipAddress?: string | null; userAgent?: string | null }
) {
  const db = await getDb();
  const res = await db.execute({ sql: 'SELECT * FROM documents WHERE id = ? LIMIT 1;', args: [documentId] });
  const doc = res.rows[0];
  if (!doc || doc.deleted_at) {
    throw new NotFoundError('Document not found', 'DOCUMENT_NOT_FOUND');
  }

  if (actor.role === 'TENANT' && String(doc.uploaded_by_user_id) !== actor.userId) {
    throw new ForbiddenError('Tenants can only delete documents they uploaded', 'FORBIDDEN');
  }
  if (actor.role === 'OWNER' && String(doc.owner_id ?? '') !== actor.userId) {
    throw new NotFoundError('Document not found', 'DOCUMENT_NOT_FOUND');
  }

  const nowIso = new Date().toISOString();
  await db.execute({
    sql: 'UPDATE documents SET deleted_at = ? WHERE id = ?;',
    args: [nowIso, documentId]
  });

  const storage = getStorageAdapter();
  await storage.deleteObject(String(doc.storage_key));

  await logDocumentAccess({
    documentId,
    userId: actor.userId,
    accessType: 'DELETE',
    ipAddress: meta.ipAddress,
    userAgent: meta.userAgent
  });
}

export function assertUploadFilePresent(file: Express.Multer.File | undefined): Express.Multer.File {
  if (!file) {
    throw new BadRequestError('Multipart file field "file" is required', undefined, 'FILE_REQUIRED');
  }
  return file;
}
