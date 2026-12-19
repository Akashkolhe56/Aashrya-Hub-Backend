import crypto from 'node:crypto';
import { getDb } from '../../config/database.js';
import { env } from '../../config/env.js';
import { dispatchMultiChannelNotification } from '../../integrations/notifications/channelDispatchers.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../utils/appError.js';
import { executeOwnerPortfolioTool, executeTenantAssistantTool } from './aiTools.js';

const BLOCKED_AUTONOMOUS_PATTERNS = [
  /\b(issue|process|send)\s+(a\s+)?refund\b/i,
  /\bapprove\s+(offline\s+)?payment\b/i,
  /\bpublish\s+(all\s+)?bills?\b/i,
  /\bmodify\s+deposit\b/i,
  /\bapprove\s+tenant\b/i,
  /\bterminate\s+lease\b/i,
  /\bsuspend\s+account\b/i,
  /\bdrop\s+table\b/i,
  /\bselect\s+.*\s+from\b/i
];

export async function handleAiQuery(
  actor: { userId: string; role: 'OWNER' | 'TENANT' },
  prompt: string
) {
  const db = await getDb();
  const interactionId = `ai_${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();

  // Safety & human-approval guardrail: AI never executes SQL or autonomous financial/admin mutations
  if (BLOCKED_AUTONOMOUS_PATTERNS.some((re) => re.test(prompt))) {
    const answer =
      'I cannot directly execute SQL, approve payments, issue refunds, modify deposits, publish bills, approve tenants, terminate leases, or suspend accounts. Please perform those actions directly with your authorized account controls.';

    await db.execute({
      sql: `INSERT INTO ai_interaction_logs
        (id, user_id, role, owner_scope_id, prompt_summary, tools_called_json, drafted_action_type, approval_status, created_at)
        VALUES (?, ?, ?, ?, ?, '[]', 'BLOCKED_AUTONOMOUS_MUTATION', 'REJECTED', ?);`,
      args: [
        interactionId,
        actor.userId,
        actor.role,
        actor.role === 'OWNER' ? actor.userId : null,
        prompt.slice(0, 200),
        nowIso
      ]
    });

    return {
      interactionId,
      provider: env.AI_PROVIDER,
      requiresHumanApproval: true,
      blockedAutonomousAction: true,
      toolsCalled: [],
      answer,
      data: {}
    };
  }

  let result: {
    toolsCalled: string[];
    answer: string;
    structuredData: Record<string, unknown>;
    draftedAction?: { actionType: 'DRAFT_REMINDER' | 'DRAFT_MESSAGE'; payload: Record<string, unknown> };
  };

  if (actor.role === 'OWNER') {
    result = await executeOwnerPortfolioTool(actor.userId, prompt);
  } else {
    result = await executeTenantAssistantTool(actor.userId, prompt);
  }

  const approvalStatus = result.draftedAction ? 'DRAFTED' : 'NONE';
  await db.execute({
    sql: `INSERT INTO ai_interaction_logs
      (id, user_id, role, owner_scope_id, prompt_summary, tools_called_json, drafted_action_type, approval_status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);`,
    args: [
      interactionId,
      actor.userId,
      actor.role,
      actor.role === 'OWNER' ? actor.userId : null,
      prompt.slice(0, 200),
      JSON.stringify(result.toolsCalled),
      result.draftedAction ? JSON.stringify(result.draftedAction) : null,
      approvalStatus,
      nowIso
    ]
  });

  return {
    interactionId,
    provider: env.AI_PROVIDER,
    requiresHumanApproval: Boolean(result.draftedAction),
    approvalStatus,
    toolsCalled: result.toolsCalled,
    answer: result.answer,
    data: result.structuredData,
    ...(result.draftedAction ? { draftedAction: result.draftedAction } : {})
  };
}

export async function reviewAiDraftedAction(
  ownerId: string,
  interactionId: string,
  input: { decision: 'APPROVED' | 'REJECTED'; editedBody?: string }
) {
  const db = await getDb();
  const res = await db.execute({
    sql: 'SELECT * FROM ai_interaction_logs WHERE id = ? AND user_id = ? LIMIT 1;',
    args: [interactionId, ownerId]
  });
  const row = res.rows[0];
  if (!row) {
    throw new NotFoundError('AI interaction not found', 'AI_INTERACTION_NOT_FOUND');
  }
  if (String(row.approval_status) !== 'DRAFTED') {
    throw new ConflictError(`Interaction approval_status is ${row.approval_status}`, undefined, 'NOT_AWAITING_APPROVAL');
  }

  await db.execute({
    sql: `UPDATE ai_interaction_logs SET approval_status = ?, approved_by_user_id = ? WHERE id = ?;`,
    args: [input.decision, ownerId, interactionId]
  });

  let dispatched = false;
  if (input.decision === 'APPROVED' && typeof row.drafted_action_type === 'string') {
    try {
      const drafted = JSON.parse(row.drafted_action_type) as {
        actionType: string;
        payload: { billId?: string | null; messageBody?: string };
      };
      if (drafted.payload.billId) {
        const billRes = await db.execute({
          sql: 'SELECT tenant_id, bill_number FROM bills WHERE id = ? AND owner_id = ? LIMIT 1;',
          args: [drafted.payload.billId, ownerId]
        });
        const bill = billRes.rows[0];
        if (bill) {
          await dispatchMultiChannelNotification({
            recipientUserId: String(bill.tenant_id),
            ownerId,
            category: 'AI_APPROVED_REMINDER',
            title: `Rent Reminder (${String(bill.bill_number)})`,
            body: input.editedBody ?? drafted.payload.messageBody ?? 'Rent reminder from Owner.',
            entityType: 'bill',
            entityId: drafted.payload.billId,
            channels: ['IN_APP', 'EMAIL']
          });
          dispatched = true;
        }
      }
    } catch {
      // ignore malformed draft payload
    }
  }

  return {
    interactionId,
    approvalStatus: input.decision,
    approvedByUserId: ownerId,
    dispatched
  };
}

export async function listAiInteractionLogs(actor: { userId: string; role: 'OWNER' | 'TENANT' | 'SUPER_ADMIN' }) {
  const db = await getDb();
  const res =
    actor.role === 'SUPER_ADMIN'
      ? await db.execute('SELECT * FROM ai_interaction_logs ORDER BY created_at DESC LIMIT 50;')
      : await db.execute({
          sql: 'SELECT * FROM ai_interaction_logs WHERE user_id = ? ORDER BY created_at DESC LIMIT 50;',
          args: [actor.userId]
        });

  return res.rows.map((r) => ({
    id: String(r.id),
    userId: String(r.user_id),
    role: String(r.role),
    promptSummary: String(r.prompt_summary),
    toolsCalled: typeof r.tools_called_json === 'string' ? JSON.parse(r.tools_called_json) : [],
    approvalStatus: String(r.approval_status),
    approvedByUserId: r.approved_by_user_id ? String(r.approved_by_user_id) : null,
    createdAt: String(r.created_at)
  }));
}
