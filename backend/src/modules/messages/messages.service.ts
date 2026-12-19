import crypto from 'node:crypto';
import { getDb } from '../../config/database.js';
import { dispatchMultiChannelNotification } from '../../integrations/notifications/channelDispatchers.js';
import type { UserRole } from '../../types/express.js';
import { ForbiddenError, NotFoundError } from '../../utils/appError.js';

export async function createOrGetConversation(
  actor: { userId: string; role: UserRole },
  input: { tenancyId: string; subject?: string }
) {
  const db = await getDb();
  const tenRes = await db.execute({
    sql: 'SELECT id, owner_id, tenant_id FROM tenancy_records WHERE id = ? LIMIT 1;',
    args: [input.tenancyId]
  });
  const ten = tenRes.rows[0];
  if (!ten) {
    throw new NotFoundError('Tenancy record not found', 'TENANCY_NOT_FOUND');
  }

  const ownerId = String(ten.owner_id);
  const tenantId = String(ten.tenant_id);
  if (actor.role === 'OWNER' && ownerId !== actor.userId) {
    throw new NotFoundError('Tenancy record not found', 'TENANCY_NOT_FOUND');
  }
  if (actor.role === 'TENANT' && tenantId !== actor.userId) {
    throw new ForbiddenError('You do not have access to this tenancy', 'FORBIDDEN');
  }

  const existing = await db.execute({
    sql: `SELECT id FROM conversations WHERE owner_id = ? AND tenant_id = ? AND tenancy_id = ? LIMIT 1;`,
    args: [ownerId, tenantId, input.tenancyId]
  });

  if (existing.rows[0]) {
    return getConversationWithMessages(actor, String(existing.rows[0].id));
  }

  const convId = `conv_${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();
  await db.execute({
    sql: `INSERT INTO conversations (id, owner_id, tenant_id, tenancy_id, subject, created_at)
          VALUES (?, ?, ?, ?, ?, ?);`,
    args: [convId, ownerId, tenantId, input.tenancyId, input.subject ?? 'Tenancy Discussion', nowIso]
  });

  return getConversationWithMessages(actor, convId);
}

export async function listUserConversations(actor: { userId: string; role: UserRole }) {
  const db = await getDb();
  const field = actor.role === 'OWNER' ? 'c.owner_id' : 'c.tenant_id';

  const res = await db.execute({
    sql: `SELECT c.*, op.full_name AS owner_name, tp.full_name AS tenant_name,
                 (SELECT COUNT(*) FROM messages m WHERE m.conversation_id = c.id AND m.sender_user_id != ? AND m.read_at IS NULL) AS unread_count
          FROM conversations c
          LEFT JOIN owner_profiles op ON op.user_id = c.owner_id
          LEFT JOIN tenant_profiles tp ON tp.user_id = c.tenant_id
          WHERE ${field} = ?
          ORDER BY COALESCE(c.last_message_at, c.created_at) DESC;`,
    args: [actor.userId, actor.userId]
  });

  return res.rows.map((r) => ({
    id: String(r.id),
    ownerId: String(r.owner_id),
    tenantId: String(r.tenant_id),
    tenancyId: r.tenancy_id ? String(r.tenancy_id) : null,
    subject: r.subject ? String(r.subject) : null,
    ownerName: r.owner_name ? String(r.owner_name) : null,
    tenantName: r.tenant_name ? String(r.tenant_name) : null,
    unreadCount: Number(r.unread_count ?? 0),
    lastMessageAt: r.last_message_at ? String(r.last_message_at) : null,
    createdAt: String(r.created_at)
  }));
}

export async function getConversationWithMessages(actor: { userId: string; role: UserRole }, conversationId: string) {
  const db = await getDb();
  const res = await db.execute({
    sql: 'SELECT * FROM conversations WHERE id = ? LIMIT 1;',
    args: [conversationId]
  });
  const conv = res.rows[0];
  if (!conv) {
    throw new NotFoundError('Conversation not found', 'CONVERSATION_NOT_FOUND');
  }

  const ownerId = String(conv.owner_id);
  const tenantId = String(conv.tenant_id);
  if (actor.userId !== ownerId && actor.userId !== tenantId) {
    throw new ForbiddenError('You do not have access to this conversation', 'FORBIDDEN');
  }

  const nowIso = new Date().toISOString();
  await db.execute({
    sql: `UPDATE messages SET read_at = COALESCE(read_at, ?)
          WHERE conversation_id = ? AND sender_user_id != ? AND read_at IS NULL;`,
    args: [nowIso, conversationId, actor.userId]
  });

  const msgsRes = await db.execute({
    sql: `SELECT m.*, u.role AS sender_role
          FROM messages m
          JOIN users u ON u.id = m.sender_user_id
          WHERE m.conversation_id = ?
          ORDER BY m.created_at ASC;`,
    args: [conversationId]
  });

  return {
    conversation: {
      id: String(conv.id),
      ownerId,
      tenantId,
      tenancyId: conv.tenancy_id ? String(conv.tenancy_id) : null,
      subject: conv.subject ? String(conv.subject) : null,
      lastMessageAt: conv.last_message_at ? String(conv.last_message_at) : null
    },
    messages: msgsRes.rows.map((m) => ({
      id: String(m.id),
      senderUserId: String(m.sender_user_id),
      senderRole: String(m.sender_role),
      body: String(m.body),
      attachmentDocumentId: m.attachment_document_id ? String(m.attachment_document_id) : null,
      relatedBillId: m.related_bill_id ? String(m.related_bill_id) : null,
      relatedMaintenanceId: m.related_maintenance_id ? String(m.related_maintenance_id) : null,
      readAt: m.read_at ? String(m.read_at) : null,
      createdAt: String(m.created_at)
    }))
  };
}

export async function sendConversationMessage(
  actor: { userId: string; role: UserRole },
  conversationId: string,
  input: {
    body: string;
    attachmentDocumentId?: string;
    relatedBillId?: string;
    relatedMaintenanceId?: string;
  }
) {
  const db = await getDb();
  const convRes = await db.execute({ sql: 'SELECT * FROM conversations WHERE id = ? LIMIT 1;', args: [conversationId] });
  const conv = convRes.rows[0];
  if (!conv) {
    throw new NotFoundError('Conversation not found', 'CONVERSATION_NOT_FOUND');
  }

  const ownerId = String(conv.owner_id);
  const tenantId = String(conv.tenant_id);
  if (actor.userId !== ownerId && actor.userId !== tenantId) {
    throw new ForbiddenError('You do not have access to this conversation', 'FORBIDDEN');
  }

  const msgId = `msg_${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();

  await db.execute({
    sql: `INSERT INTO messages (id, conversation_id, sender_user_id, body, attachment_document_id, related_bill_id, related_maintenance_id, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
    args: [
      msgId,
      conversationId,
      actor.userId,
      input.body,
      input.attachmentDocumentId ?? null,
      input.relatedBillId ?? null,
      input.relatedMaintenanceId ?? null,
      nowIso
    ]
  });

  await db.execute({
    sql: 'UPDATE conversations SET last_message_at = ? WHERE id = ?;',
    args: [nowIso, conversationId]
  });

  const recipientId = actor.userId === ownerId ? tenantId : ownerId;
  await dispatchMultiChannelNotification({
    recipientUserId: recipientId,
    ownerId,
    category: 'DIRECT_MESSAGE',
    title: 'New Message on Aashrya Hub',
    body: input.body.slice(0, 140),
    entityType: 'conversation',
    entityId: conversationId,
    channels: ['IN_APP', 'PUSH']
  });

  return {
    id: msgId,
    conversationId,
    senderUserId: actor.userId,
    body: input.body,
    createdAt: nowIso
  };
}
