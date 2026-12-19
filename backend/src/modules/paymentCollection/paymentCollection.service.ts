import crypto from 'node:crypto';
import { getDb } from '../../config/database.js';
import { env } from '../../config/env.js';
import { getRentGatewayAdapter } from '../../integrations/payments/gatewayFactory.js';
import { recordAuditLog } from '../../services/audit.service.js';
import { NotFoundError } from '../../utils/appError.js';

function mapGatewayAccountRow(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    ownerId: String(r.owner_id),
    provider: String(r.provider),
    vendorAccountId: r.vendor_account_id ? String(r.vendor_account_id) : null,
    accountHolderName: String(r.account_holder_name),
    bankAccountLast4: r.bank_account_last4 ? String(r.bank_account_last4) : null,
    bankIfsc: r.bank_ifsc ? String(r.bank_ifsc) : null,
    bankName: r.bank_name ? String(r.bank_name) : null,
    upiId: r.upi_id ? String(r.upi_id) : null,
    hasDirectUpiQr: Boolean(r.custom_upi_qr_document_id),
    customUpiQrDocumentId: r.custom_upi_qr_document_id ? String(r.custom_upi_qr_document_id) : null,
    onboardingStatus: String(r.onboarding_status),
    settlementStatus: String(r.settlement_status),
    isGatewayVerified: String(r.onboarding_status) === 'APPROVED' && String(r.settlement_status) === 'ACTIVE',
    approvedAt: r.approved_at ? String(r.approved_at) : null,
    updatedAt: String(r.updated_at)
  };
}

export async function getOwnerPaymentCollectionStatus(ownerId: string) {
  const db = await getDb();
  const provider = env.PAYMENT_RENT_PROVIDER.toUpperCase();
  const res = await db.execute({
    sql: `SELECT * FROM gateway_accounts WHERE owner_id = ? AND provider = ? LIMIT 1;`,
    args: [ownerId, provider]
  });

  const activeAccount = res.rows[0] ? mapGatewayAccountRow(res.rows[0] as Record<string, unknown>) : null;

  return {
    configuredProvider: provider,
    isDemoMode: env.PAYMENT_RENT_PROVIDER === 'demo',
    account: activeAccount,
    note:
      'Gateway-verified settlement routes Tenant UPI/QR rent directly to your approved vendor account. Optional uploaded UPI QRs are tracked separately as manual direct-UPI fallbacks.'
  };
}

export async function setupAndOnboardOwnerPaymentCollection(
  ownerId: string,
  input: {
    accountHolderName: string;
    bankAccountNumber: string;
    bankIfsc: string;
    bankName: string;
    upiId?: string;
    customUpiQrDocumentId?: string;
  }
) {
  const adapter = getRentGatewayAdapter();
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const last4 = input.bankAccountNumber.slice(-4);

  const onboarded = await adapter.createOrUpdateVendorAccount({
    ownerId,
    accountHolderName: input.accountHolderName,
    bankAccountNumber: input.bankAccountNumber,
    bankIfsc: input.bankIfsc,
    bankName: input.bankName,
    upiId: input.upiId
  });

  const existing = await db.execute({
    sql: 'SELECT id FROM gateway_accounts WHERE owner_id = ? AND provider = ? LIMIT 1;',
    args: [ownerId, adapter.provider]
  });

  const accountId = existing.rows[0]?.id ? String(existing.rows[0].id) : `gw_${crypto.randomUUID()}`;
  const approvedAt = onboarded.onboardingStatus === 'APPROVED' ? nowIso : null;

  if (existing.rows.length > 0) {
    await db.execute({
      sql: `UPDATE gateway_accounts
            SET vendor_account_id = ?,
                account_holder_name = ?,
                bank_account_last4 = ?,
                bank_ifsc = ?,
                bank_name = ?,
                upi_id = ?,
                custom_upi_qr_document_id = COALESCE(?, custom_upi_qr_document_id),
                onboarding_status = ?,
                settlement_status = ?,
                kyc_metadata_json = ?,
                approved_at = COALESCE(?, approved_at),
                updated_at = ?
            WHERE id = ? AND owner_id = ?;`,
      args: [
        onboarded.vendorAccountId,
        input.accountHolderName,
        last4,
        input.bankIfsc,
        input.bankName,
        input.upiId ?? null,
        input.customUpiQrDocumentId ?? null,
        onboarded.onboardingStatus,
        onboarded.settlementStatus,
        JSON.stringify(onboarded.kycMetadata),
        approvedAt,
        nowIso,
        accountId,
        ownerId
      ]
    });
  } else {
    await db.execute({
      sql: `INSERT INTO gateway_accounts
        (id, owner_id, provider, vendor_account_id, account_holder_name, bank_account_last4, bank_ifsc, bank_name, upi_id, custom_upi_qr_document_id, onboarding_status, settlement_status, kyc_metadata_json, approved_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      args: [
        accountId,
        ownerId,
        adapter.provider,
        onboarded.vendorAccountId,
        input.accountHolderName,
        last4,
        input.bankIfsc,
        input.bankName,
        input.upiId ?? null,
        input.customUpiQrDocumentId ?? null,
        onboarded.onboardingStatus,
        onboarded.settlementStatus,
        JSON.stringify(onboarded.kycMetadata),
        approvedAt,
        nowIso,
        nowIso
      ]
    });
  }

  await recordAuditLog({
    actorUserId: ownerId,
    actorRole: 'OWNER',
    ownerScopeId: ownerId,
    action: 'OWNER_GATEWAY_ONBOARDED',
    entityType: 'gateway_account',
    entityId: accountId,
    metadata: { provider: adapter.provider, onboardingStatus: onboarded.onboardingStatus }
  });

  return getOwnerPaymentCollectionStatus(ownerId);
}

export async function listOwnerSettlements(ownerId: string) {
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT sr.*, pay.receipt_number, pay.bill_id
          FROM settlement_records sr
          LEFT JOIN payments pay ON pay.id = sr.payment_id
          WHERE sr.owner_id = ?
          ORDER BY sr.created_at DESC
          LIMIT 50;`,
    args: [ownerId]
  });

  return res.rows.map((r) => ({
    id: String(r.id),
    paymentId: r.payment_id ? String(r.payment_id) : null,
    billId: r.bill_id ? String(r.bill_id) : null,
    receiptNumber: r.receipt_number ? String(r.receipt_number) : null,
    provider: String(r.provider),
    providerSettlementId: r.provider_settlement_id ? String(r.provider_settlement_id) : null,
    grossAmountPaise: Number(r.gross_amount_paise),
    feePaise: Number(r.fee_paise),
    taxPaise: Number(r.tax_paise),
    netAmountPaise: Number(r.net_amount_paise),
    currency: String(r.currency),
    status: String(r.status),
    settledAt: r.settled_at ? String(r.settled_at) : null,
    createdAt: String(r.created_at)
  }));
}

export async function adminUpdateGatewayAccountStatus(
  adminId: string,
  accountId: string,
  input: {
    onboardingStatus: string;
    settlementStatus: string;
    notes?: string;
  }
) {
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const res = await db.execute({
    sql: `UPDATE gateway_accounts
          SET onboarding_status = ?,
              settlement_status = ?,
              approved_at = CASE WHEN ? = 'APPROVED' THEN COALESCE(approved_at, ?) ELSE approved_at END,
              updated_at = ?
          WHERE id = ?;`,
    args: [input.onboardingStatus, input.settlementStatus, input.onboardingStatus, nowIso, nowIso, accountId]
  });

  if (res.rowsAffected === 0) {
    throw new NotFoundError('Gateway account not found', 'GATEWAY_ACCOUNT_NOT_FOUND');
  }

  await recordAuditLog({
    actorUserId: adminId,
    actorRole: 'SUPER_ADMIN',
    action: 'ADMIN_GATEWAY_STATUS_UPDATED',
    entityType: 'gateway_account',
    entityId: accountId,
    metadata: input
  });

  const updated = await db.execute({ sql: 'SELECT * FROM gateway_accounts WHERE id = ? LIMIT 1;', args: [accountId] });
  return mapGatewayAccountRow(updated.rows[0] as Record<string, unknown>);
}
