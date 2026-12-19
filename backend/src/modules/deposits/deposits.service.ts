import crypto from 'node:crypto';
import PDFDocument from 'pdfkit';
import { getDb } from '../../config/database.js';
import { recordAuditLog } from '../../services/audit.service.js';
import type { UserRole } from '../../types/express.js';
import { ConflictError, ForbiddenError, NotFoundError } from '../../utils/appError.js';
import { formatInrFromPaise } from '../../utils/money.js';
import { buildPaginationMeta } from '../../utils/pagination.js';

export async function listOwnerDeposits(
  ownerId: string,
  filters: { page: number; limit: number; propertyId?: string; status?: string }
) {
  const db = await getDb();
  const conds = ['sd.owner_id = ?'];
  const args: Array<string | number> = [ownerId];

  if (filters.propertyId) {
    conds.push('tr.property_id = ?');
    args.push(filters.propertyId);
  }
  if (filters.status) {
    conds.push('sd.status = ?');
    args.push(filters.status);
  }

  const where = conds.join(' AND ');
  const summaryRes = await db.execute({
    sql: `SELECT
            COUNT(*) AS total,
            COALESCE(SUM(sd.held_amount_paise - sd.deducted_amount_paise - sd.refunded_amount_paise), 0) AS net_held_liability_paise,
            COALESCE(SUM(sd.held_amount_paise), 0) AS total_received_paise,
            COALESCE(SUM(sd.refunded_amount_paise), 0) AS total_refunded_paise,
            COALESCE(SUM(sd.deducted_amount_paise), 0) AS total_deducted_paise
          FROM security_deposits sd
          JOIN tenancy_records tr ON tr.id = sd.tenancy_id
          WHERE ${where};`,
    args
  });

  const total = Number(summaryRes.rows[0]?.total ?? 0);
  const offset = (filters.page - 1) * filters.limit;

  const rowsRes = await db.execute({
    sql: `SELECT sd.*, tr.property_id, tr.unit_id, p.name AS property_name, ru.unit_code, tp.full_name AS tenant_name
          FROM security_deposits sd
          JOIN tenancy_records tr ON tr.id = sd.tenancy_id
          JOIN properties p ON p.id = tr.property_id
          JOIN rental_units ru ON ru.id = tr.unit_id
          LEFT JOIN tenant_profiles tp ON tp.user_id = sd.tenant_id
          WHERE ${where}
          ORDER BY sd.created_at DESC
          LIMIT ? OFFSET ?;`,
    args: [...args, filters.limit, offset]
  });

  const sum = summaryRes.rows[0];
  return {
    accountingClassification: 'LIABILITY',
    summary: {
      netHeldLiabilityPaise: Number(sum?.net_held_liability_paise ?? 0),
      totalReceivedPaise: Number(sum?.total_received_paise ?? 0),
      totalRefundedPaise: Number(sum?.total_refunded_paise ?? 0),
      totalDeductedPaise: Number(sum?.total_deducted_paise ?? 0)
    },
    items: rowsRes.rows.map((r) => ({
      id: String(r.id),
      tenancyId: String(r.tenancy_id),
      propertyId: String(r.property_id),
      propertyName: String(r.property_name),
      unitCode: String(r.unit_code),
      tenantId: String(r.tenant_id),
      tenantName: r.tenant_name ? String(r.tenant_name) : null,
      expectedAmountPaise: Number(r.expected_amount_paise),
      heldAmountPaise: Number(r.held_amount_paise),
      deductedAmountPaise: Number(r.deducted_amount_paise),
      refundedAmountPaise: Number(r.refunded_amount_paise),
      availableHeldPaise: Math.max(
        0,
        Number(r.held_amount_paise) - Number(r.deducted_amount_paise) - Number(r.refunded_amount_paise)
      ),
      status: String(r.status),
      currency: String(r.currency),
      receivedAt: r.received_at ? String(r.received_at) : null,
      settledAt: r.settled_at ? String(r.settled_at) : null
    })),
    pagination: buildPaginationMeta(filters.page, filters.limit, total)
  };
}

export async function listTenantDeposits(tenantId: string) {
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT sd.*, p.name AS property_name, ru.unit_code
          FROM security_deposits sd
          JOIN tenancy_records tr ON tr.id = sd.tenancy_id
          JOIN properties p ON p.id = tr.property_id
          JOIN rental_units ru ON ru.id = tr.unit_id
          WHERE sd.tenant_id = ?
          ORDER BY sd.created_at DESC;`,
    args: [tenantId]
  });

  return res.rows.map((r) => ({
    id: String(r.id),
    tenancyId: String(r.tenancy_id),
    propertyName: String(r.property_name),
    unitCode: String(r.unit_code),
    expectedAmountPaise: Number(r.expected_amount_paise),
    heldAmountPaise: Number(r.held_amount_paise),
    deductedAmountPaise: Number(r.deducted_amount_paise),
    refundedAmountPaise: Number(r.refunded_amount_paise),
    availableHeldPaise: Math.max(
      0,
      Number(r.held_amount_paise) - Number(r.deducted_amount_paise) - Number(r.refunded_amount_paise)
    ),
    status: String(r.status),
    currency: String(r.currency)
  }));
}

export async function getDepositDetail(actor: { userId: string; role: UserRole }, depositId: string) {
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT sd.*, p.name AS property_name, ru.unit_code,
                 op.full_name AS owner_name, tp.full_name AS tenant_name
          FROM security_deposits sd
          JOIN tenancy_records tr ON tr.id = sd.tenancy_id
          JOIN properties p ON p.id = tr.property_id
          JOIN rental_units ru ON ru.id = tr.unit_id
          LEFT JOIN owner_profiles op ON op.user_id = sd.owner_id
          LEFT JOIN tenant_profiles tp ON tp.user_id = sd.tenant_id
          WHERE sd.id = ? LIMIT 1;`,
    args: [depositId]
  });
  const row = res.rows[0];
  if (!row) {
    throw new NotFoundError('Security deposit record not found', 'DEPOSIT_NOT_FOUND');
  }

  if (actor.role === 'OWNER' && String(row.owner_id) !== actor.userId) {
    throw new NotFoundError('Security deposit record not found', 'DEPOSIT_NOT_FOUND');
  }
  if (actor.role === 'TENANT' && String(row.tenant_id) !== actor.userId) {
    throw new ForbiddenError('You do not have access to this security deposit', 'FORBIDDEN');
  }

  const txRes = await db.execute({
    sql: `SELECT * FROM deposit_transactions WHERE deposit_id = ? ORDER BY created_at ASC;`,
    args: [depositId]
  });

  const held = Number(row.held_amount_paise);
  const deducted = Number(row.deducted_amount_paise);
  const refunded = Number(row.refunded_amount_paise);

  return {
    id: String(row.id),
    accountingClassification: 'LIABILITY',
    tenancyId: String(row.tenancy_id),
    propertyName: String(row.property_name),
    unitCode: String(row.unit_code),
    ownerName: row.owner_name ? String(row.owner_name) : 'Property Owner',
    tenantName: row.tenant_name ? String(row.tenant_name) : 'Tenant',
    expectedAmountPaise: Number(row.expected_amount_paise),
    heldAmountPaise: held,
    deductedAmountPaise: deducted,
    refundedAmountPaise: refunded,
    availableHeldPaise: Math.max(0, held - deducted - refunded),
    status: String(row.status),
    currency: String(row.currency),
    receivedAt: row.received_at ? String(row.received_at) : null,
    settledAt: row.settled_at ? String(row.settled_at) : null,
    transactions: txRes.rows.map((t) => ({
      id: String(t.id),
      transactionType: String(t.transaction_type),
      amountPaise: Number(t.amount_paise),
      description: String(t.description),
      paymentMethod: t.payment_method ? String(t.payment_method) : null,
      referenceNumber: t.reference_number ? String(t.reference_number) : null,
      approvedAt: String(t.approved_at)
    }))
  };
}

export async function recordDepositTransaction(
  ownerId: string,
  depositId: string,
  input: {
    transactionType: 'RECEIVED' | 'DEDUCTION' | 'DAMAGE_CHARGE' | 'REFUND' | 'ADJUSTMENT';
    amountPaise: number;
    description: string;
    paymentMethod?: string;
    referenceNumber?: string;
  }
) {
  const db = await getDb();
  const tx = await db.transaction('write');
  const nowIso = new Date().toISOString();

  try {
    const depRes = await tx.execute({
      sql: 'SELECT * FROM security_deposits WHERE id = ? AND owner_id = ? LIMIT 1;',
      args: [depositId, ownerId]
    });
    const dep = depRes.rows[0];
    if (!dep) {
      throw new NotFoundError('Security deposit record not found', 'DEPOSIT_NOT_FOUND');
    }

    const expected = Number(dep.expected_amount_paise);
    let held = Number(dep.held_amount_paise);
    let deducted = Number(dep.deducted_amount_paise);
    let refunded = Number(dep.refunded_amount_paise);
    const available = Math.max(0, held - deducted - refunded);
    let status = String(dep.status);
    let receivedAt = dep.received_at ? String(dep.received_at) : null;
    let settledAt = dep.settled_at ? String(dep.settled_at) : null;

    if (input.transactionType === 'RECEIVED') {
      held += input.amountPaise;
      receivedAt = receivedAt ?? nowIso;
      status = held >= expected ? 'HELD' : 'PARTIALLY_RECEIVED';
    } else if (input.transactionType === 'DEDUCTION' || input.transactionType === 'DAMAGE_CHARGE') {
      if (input.amountPaise > available) {
        throw new ConflictError(
          `Deduction (${input.amountPaise} paise) exceeds available held deposit (${available} paise).`,
          undefined,
          'EXCEEDS_HELD_DEPOSIT'
        );
      }
      deducted += input.amountPaise;
      if (held - deducted - refunded === 0) {
        status = 'SETTLED';
        settledAt = nowIso;
      }
    } else if (input.transactionType === 'REFUND') {
      if (input.amountPaise > available) {
        throw new ConflictError(
          `Refund (${input.amountPaise} paise) exceeds available held deposit (${available} paise).`,
          undefined,
          'EXCEEDS_HELD_DEPOSIT'
        );
      }
      refunded += input.amountPaise;
      if (held - deducted - refunded === 0) {
        status = deducted === 0 ? 'REFUNDED' : 'SETTLED';
        settledAt = nowIso;
      }
    }

    await tx.execute({
      sql: `INSERT INTO deposit_transactions
        (id, deposit_id, owner_id, tenancy_id, transaction_type, amount_paise, currency, description, payment_method, reference_number, approved_by_user_id, approved_at)
        VALUES (?, ?, ?, ?, ?, ?, 'INR', ?, ?, ?, ?, ?);`,
      args: [
        `deptx_${crypto.randomUUID()}`,
        depositId,
        ownerId,
        String(dep.tenancy_id),
        input.transactionType,
        input.amountPaise,
        input.description,
        input.paymentMethod ?? null,
        input.referenceNumber ?? null,
        ownerId,
        nowIso
      ]
    });

    await tx.execute({
      sql: `UPDATE security_deposits
            SET held_amount_paise = ?,
                deducted_amount_paise = ?,
                refunded_amount_paise = ?,
                status = ?,
                received_at = ?,
                settled_at = ?,
                updated_at = ?
            WHERE id = ? AND owner_id = ?;`,
      args: [held, deducted, refunded, status, receivedAt, settledAt, nowIso, depositId, ownerId]
    });

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  await recordAuditLog({
    actorUserId: ownerId,
    actorRole: 'OWNER',
    ownerScopeId: ownerId,
    action: `DEPOSIT_${input.transactionType}`,
    entityType: 'security_deposit',
    entityId: depositId,
    metadata: { amountPaise: input.amountPaise }
  });

  return getDepositDetail({ userId: ownerId, role: 'OWNER' }, depositId);
}

export async function generateDepositStatementPdf(
  actor: { userId: string; role: UserRole },
  depositId: string
): Promise<{ filename: string; buffer: Buffer }> {
  const detail = await getDepositDetail(actor, depositId);

  const buffer = await new Promise<Buffer>((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48 });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(20).fillColor('#111827').text('AASHRYA HUB — SECURITY DEPOSIT STATEMENT');
    doc.moveDown(0.3);
    doc.fontSize(10).fillColor('#475569').text(`Deposit ID: ${detail.id}   |   Status: ${detail.status}   |   Classification: Liability`);
    doc.moveDown(1);

    doc.fontSize(11).fillColor('#111827');
    doc.text(`Property: ${detail.propertyName} (${detail.unitCode})`);
    doc.text(`Owner: ${detail.ownerName}`);
    doc.text(`Tenant: ${detail.tenantName}`);
    doc.text(`Expected Deposit: ${formatInrFromPaise(detail.expectedAmountPaise)}`);
    doc.text(`Total Received:   ${formatInrFromPaise(detail.heldAmountPaise)}`);
    doc.text(`Deductions:       ${formatInrFromPaise(detail.deductedAmountPaise)}`);
    doc.text(`Refunded:         ${formatInrFromPaise(detail.refundedAmountPaise)}`);
    doc.fontSize(12).fillColor('#0D9488').text(`Remaining Held Liability: ${formatInrFromPaise(detail.availableHeldPaise)}`);
    doc.moveDown(1);

    doc.fontSize(12).fillColor('#111827').text('Audited Ledger Transactions', { underline: true });
    doc.moveDown(0.5);
    for (const tx of detail.transactions) {
      doc.fontSize(10).text(`${tx.approvedAt.slice(0, 10)}  |  ${tx.transactionType}  |  ${formatInrFromPaise(tx.amountPaise)}  —  ${tx.description}`);
    }

    doc.end();
  });

  return { filename: `deposit-${detail.id}.pdf`, buffer };
}
