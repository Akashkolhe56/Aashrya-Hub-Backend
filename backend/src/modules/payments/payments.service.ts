import crypto from 'node:crypto';
import { getDb } from '../../config/database.js';
import { env } from '../../config/env.js';
import { signDemoWebhookPayload } from '../../integrations/payments/demoGateway.adapter.js';
import { getRentGatewayAdapter } from '../../integrations/payments/gatewayFactory.js';
import { recordAuditLog } from '../../services/audit.service.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError
} from '../../utils/appError.js';
import { buildPaginationMeta } from '../../utils/pagination.js';
import { applyConfirmedPaymentToBill } from '../bills/bills.service.js';
import { publishSyncEvent } from '../sync/sync.service.js';

export async function createTenantRentOrder(
  tenantId: string,
  input: {
    billId: string;
    amountPaise?: number;
    paymentChannel: 'UPI_INTENT' | 'UPI_QR' | 'CHECKOUT';
  }
) {
  const db = await getDb();
  const billRes = await db.execute({
    sql: `SELECT b.*, u.email AS tenant_email, u.phone AS tenant_phone
          FROM bills b
          JOIN users u ON u.id = b.tenant_id
          WHERE b.id = ? LIMIT 1;`,
    args: [input.billId]
  });
  const bill = billRes.rows[0];
  if (!bill) {
    throw new NotFoundError('Bill not found', 'BILL_NOT_FOUND');
  }
  if (String(bill.tenant_id) !== tenantId) {
    throw new ForbiddenError('You can only pay your own bills', 'FORBIDDEN');
  }
  if (!['PUBLISHED', 'PARTIALLY_PAID', 'OVERDUE'].includes(String(bill.status))) {
    throw new ConflictError(`Bill with status ${bill.status} is not payable`, undefined, 'BILL_NOT_PAYABLE');
  }

  const remainingPaise = Number(bill.balance_paise);
  const amountPaise = input.amountPaise ?? remainingPaise;
  if (amountPaise <= 0 || amountPaise > remainingPaise) {
    throw new ConflictError(
      `Requested payment (${amountPaise} paise) exceeds remaining balance (${remainingPaise} paise).`,
      undefined,
      'OVERPAYMENT_NOT_ALLOWED'
    );
  }

  const ownerId = String(bill.owner_id);
  const adapter = getRentGatewayAdapter();

  const gwRes = await db.execute({
    sql: `SELECT * FROM gateway_accounts
          WHERE owner_id = ? AND provider = ? AND onboarding_status = 'APPROVED' AND settlement_status = 'ACTIVE'
          LIMIT 1;`,
    args: [ownerId, adapter.provider]
  });
  const gw = gwRes.rows[0];
  if (!gw || !gw.vendor_account_id) {
    throw new ConflictError(
      'Property Owner has not completed approved rent collection gateway setup for this provider.',
      undefined,
      'OWNER_GATEWAY_NOT_READY'
    );
  }

  const orderId = `ord_${crypto.randomUUID()}`;
  const orderCode = `RENT-${new Date().getUTCFullYear()}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;

  const gatewayOrder = await adapter.createRentOrder({
    orderCode,
    vendorAccountId: String(gw.vendor_account_id),
    amountPaise,
    currency: 'INR',
    paymentChannel: input.paymentChannel,
    customerEmail: bill.tenant_email ? String(bill.tenant_email) : null,
    customerPhone: bill.tenant_phone ? String(bill.tenant_phone) : null,
    billNumber: String(bill.bill_number)
  });

  const nowIso = new Date().toISOString();
  await db.execute({
    sql: `INSERT INTO payment_orders
      (id, order_code, owner_id, tenant_id, bill_id, gateway_account_id, provider, provider_order_id, amount_paise, currency, payment_channel, status, checkout_payload_json, expires_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'INR', ?, 'PENDING', ?, ?, ?, ?);`,
    args: [
      orderId,
      orderCode,
      ownerId,
      tenantId,
      input.billId,
      String(gw.id),
      adapter.provider,
      gatewayOrder.providerOrderId,
      amountPaise,
      input.paymentChannel,
      JSON.stringify(gatewayOrder.checkoutPayload),
      gatewayOrder.checkoutPayload.expiresAt,
      nowIso,
      nowIso
    ]
  });

  return {
    orderId,
    orderCode,
    billId: input.billId,
    ownerId,
    gatewayAccountId: String(gw.id),
    provider: adapter.provider,
    amountPaise,
    currency: 'INR',
    status: 'PENDING',
    checkout: gatewayOrder.checkoutPayload
  };
}

export async function processRentGatewayWebhook(params: {
  provider: string;
  rawBody: Buffer;
  payload: Record<string, unknown>;
  headers: Record<string, string | undefined>;
}) {
  const adapter = getRentGatewayAdapter(params.provider);
  const db = await getDb();

  const signatureValid = adapter.verifyWebhookSignature(params.rawBody, params.headers);
  if (!signatureValid) {
    await db.execute({
      sql: `INSERT INTO payment_webhook_events
        (id, provider, event_id, event_type, signature_valid, idempotency_key, payload_json, processing_status, error_message)
        VALUES (?, ?, ?, 'SIGNATURE_FAILED', 0, ?, ?, 'FAILED', 'Invalid webhook signature');`,
      args: [
        `wh_${crypto.randomUUID()}`,
        adapter.provider,
        String(params.payload.eventId ?? 'unknown'),
        `invalid_${adapter.provider}_${crypto.randomUUID()}`,
        params.rawBody.toString('utf8')
      ]
    });
    throw new UnauthorizedError('Invalid payment webhook signature', 'INVALID_WEBHOOK_SIGNATURE');
  }

  const parsed = adapter.parseWebhookEvent(params.payload);
  const idempotencyKey = `${adapter.provider}:${parsed.eventId}:${parsed.eventType}`;

  const existingEvent = await db.execute({
    sql: `SELECT id, processing_status FROM payment_webhook_events WHERE idempotency_key = ? LIMIT 1;`,
    args: [idempotencyKey]
  });
  if (existingEvent.rows.length > 0 && String(existingEvent.rows[0]?.processing_status) === 'PROCESSED') {
    return {
      received: true,
      duplicate: true,
      idempotencyKey
    };
  }

  const webhookRowId = `wh_${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();

  const tx = await db.transaction('write');
  try {
    if (existingEvent.rows.length === 0) {
      await tx.execute({
        sql: `INSERT INTO payment_webhook_events
          (id, provider, event_id, event_type, signature_valid, idempotency_key, payload_json, processing_status)
          VALUES (?, ?, ?, ?, 1, ?, ?, 'RECEIVED');`,
        args: [
          webhookRowId,
          adapter.provider,
          parsed.eventId,
          parsed.eventType,
          idempotencyKey,
          params.rawBody.toString('utf8')
        ]
      });
    }

    const orderRes = await tx.execute({
      sql: 'SELECT * FROM payment_orders WHERE order_code = ? AND provider = ? LIMIT 1;',
      args: [parsed.orderCode, adapter.provider]
    });
    const order = orderRes.rows[0];
    if (!order) {
      throw new NotFoundError(`Payment order ${parsed.orderCode} not found`, 'PAYMENT_ORDER_NOT_FOUND');
    }

    if (parsed.currency.toUpperCase() !== String(order.currency).toUpperCase()) {
      throw new BadRequestError('Webhook currency mismatch', undefined, 'CURRENCY_MISMATCH');
    }
    if (parsed.amountPaise !== Number(order.amount_paise)) {
      throw new BadRequestError(
        `Webhook amount (${parsed.amountPaise}) does not match order amount (${order.amount_paise})`,
        undefined,
        'AMOUNT_MISMATCH'
      );
    }

    const activeWhId = existingEvent.rows[0]?.id ? String(existingEvent.rows[0].id) : webhookRowId;

    if (parsed.eventType === 'PAYMENT_FAILED') {
      await tx.execute({
        sql: `UPDATE payment_orders SET status = 'FAILED', updated_at = ? WHERE id = ?;`,
        args: [nowIso, String(order.id)]
      });
      await tx.execute({
        sql: `UPDATE payment_webhook_events SET processing_status = 'PROCESSED', processed_at = ? WHERE id = ?;`,
        args: [nowIso, activeWhId]
      });
      await tx.commit();
      return { received: true, duplicate: false, status: 'FAILED', orderCode: parsed.orderCode };
    }

    if (parsed.eventType !== 'PAYMENT_PAID') {
      await tx.execute({
        sql: `UPDATE payment_webhook_events SET processing_status = 'IGNORED', processed_at = ? WHERE id = ?;`,
        args: [nowIso, activeWhId]
      });
      await tx.commit();
      return { received: true, duplicate: false, status: 'IGNORED', orderCode: parsed.orderCode };
    }

    if (String(order.status) === 'PAID') {
      await tx.execute({
        sql: `UPDATE payment_webhook_events SET processing_status = 'PROCESSED', processed_at = ? WHERE id = ?;`,
        args: [nowIso, activeWhId]
      });
      await tx.commit();
      return { received: true, duplicate: true, orderCode: parsed.orderCode };
    }

    const billId = String(order.bill_id);
    const ownerId = String(order.owner_id);
    const tenantId = String(order.tenant_id);

    const billRowRes = await tx.execute({
      sql: 'SELECT tenancy_id FROM bills WHERE id = ? AND owner_id = ? LIMIT 1;',
      args: [billId, ownerId]
    });
    const billRow = billRowRes.rows[0];
    if (!billRow) {
      throw new NotFoundError('Bill for payment order not found', 'BILL_NOT_FOUND');
    }

    const ledger = await applyConfirmedPaymentToBill(tx, {
      billId,
      ownerId,
      amountPaise: parsed.amountPaise
    });

    const paymentId = `pay_${crypto.randomUUID()}`;
    await tx.execute({
      sql: `INSERT INTO payments
        (id, owner_id, tenant_id, tenancy_id, bill_id, payment_order_id, gateway_account_id, payment_source, payment_method, provider, provider_payment_id, amount_paise, currency, status, paid_at, verified_at, receipt_number)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'GATEWAY', ?, ?, ?, ?, 'INR', 'CONFIRMED', ?, ?, ?);`,
      args: [
        paymentId,
        ownerId,
        tenantId,
        String(billRow.tenancy_id),
        billId,
        String(order.id),
        order.gateway_account_id ? String(order.gateway_account_id) : null,
        parsed.paymentMethod ?? 'UPI_INTENT',
        adapter.provider,
        parsed.providerPaymentId ?? null,
        parsed.amountPaise,
        nowIso,
        nowIso,
        ledger.receiptNumber
      ]
    });

    const feePaise = parsed.feePaise ?? 0;
    const taxPaise = parsed.taxPaise ?? 0;
    const netAmountPaise = Math.max(0, parsed.amountPaise - feePaise - taxPaise);

    if (order.gateway_account_id) {
      await tx.execute({
        sql: `INSERT INTO settlement_records
          (id, owner_id, gateway_account_id, payment_id, provider, provider_settlement_id, gross_amount_paise, fee_paise, tax_paise, net_amount_paise, currency, status, settled_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'INR', ?, ?);`,
        args: [
          `stl_${crypto.randomUUID()}`,
          ownerId,
          String(order.gateway_account_id),
          paymentId,
          adapter.provider,
          parsed.providerSettlementId ?? `stl_${adapter.provider}_${crypto.randomBytes(4).toString('hex')}`,
          parsed.amountPaise,
          feePaise,
          taxPaise,
          netAmountPaise,
          adapter.provider === 'DEMO' ? 'SETTLED' : 'PENDING',
          adapter.provider === 'DEMO' ? nowIso : null
        ]
      });
    }

    await tx.execute({
      sql: `UPDATE payment_orders SET status = 'PAID', updated_at = ? WHERE id = ?;`,
      args: [nowIso, String(order.id)]
    });

    await tx.execute({
      sql: `UPDATE payment_webhook_events SET processing_status = 'PROCESSED', processed_at = ? WHERE id = ?;`,
      args: [nowIso, activeWhId]
    });

    await tx.commit();

    publishSyncEvent({
      targetUserIds: [ownerId, tenantId],
      eventType: 'payment.updated',
      entityType: 'PAYMENT',
      entityId: paymentId
    });

    return {
      received: true,
      duplicate: false,
      status: 'CONFIRMED',
      orderCode: parsed.orderCode,
      paymentId,
      receiptNumber: ledger.receiptNumber,
      billStatus: ledger.newBillStatus,
      remainingBalancePaise: ledger.newBalancePaise
    };
  } catch (err) {
    await tx.rollback();
    throw err;
  }
}

export async function simulateDemoRentWebhook(input: {
  orderCode: string;
  eventType: 'PAYMENT_PAID' | 'PAYMENT_FAILED';
  amountPaise?: number;
  currency: string;
  paymentMethod: 'UPI_INTENT' | 'UPI_QR' | 'CARD' | 'NETBANKING';
  tamperSignature?: boolean;
}) {
  if (env.NODE_ENV === 'production' || env.PAYMENT_RENT_PROVIDER !== 'demo' || !env.PAYMENT_DEMO_MODE) {
    throw new ForbiddenError('Demo rent webhook simulator is disabled in live environments', 'DEMO_DISABLED');
  }

  const db = await getDb();
  const orderRes = await db.execute({
    sql: 'SELECT amount_paise FROM payment_orders WHERE order_code = ? LIMIT 1;',
    args: [input.orderCode]
  });
  const order = orderRes.rows[0];
  if (!order) {
    throw new NotFoundError('Payment order not found', 'PAYMENT_ORDER_NOT_FOUND');
  }

  const payload = {
    eventId: `demo_evt_${crypto.randomUUID()}`,
    eventType: input.eventType,
    orderCode: input.orderCode,
    amountPaise: input.amountPaise ?? Number(order.amount_paise),
    currency: input.currency,
    paymentMethod: input.paymentMethod
  };
  const rawBody = Buffer.from(JSON.stringify(payload), 'utf8');
  const signature = input.tamperSignature ? 'tampered-invalid-signature' : signDemoWebhookPayload(rawBody);

  return processRentGatewayWebhook({
    provider: 'demo',
    rawBody,
    payload,
    headers: { 'x-demo-signature': signature }
  });
}

export async function initiatePaymentRefund(
  ownerId: string,
  paymentId: string,
  input: { amountPaise: number; reason: string }
) {
  const db = await getDb();
  const payRes = await db.execute({
    sql: 'SELECT * FROM payments WHERE id = ? AND owner_id = ? LIMIT 1;',
    args: [paymentId, ownerId]
  });
  const pay = payRes.rows[0];
  if (!pay) {
    throw new NotFoundError('Payment not found', 'PAYMENT_NOT_FOUND');
  }
  if (String(pay.payment_source) !== 'GATEWAY') {
    throw new BadRequestError('Gateway refunds apply only to gateway-processed payments', undefined, 'NOT_GATEWAY_PAYMENT');
  }
  if (!['CONFIRMED', 'PARTIALLY_REFUNDED'].includes(String(pay.status))) {
    throw new ConflictError(`Cannot refund payment with status ${pay.status}`, undefined, 'PAYMENT_NOT_REFUNDABLE');
  }

  const refundedRes = await db.execute({
    sql: `SELECT COALESCE(SUM(amount_paise), 0) AS refunded_sum
          FROM payment_refunds
          WHERE payment_id = ? AND status IN ('REQUESTED', 'PENDING', 'PROCESSED');`,
    args: [paymentId]
  });
  const alreadyRefunded = Number(refundedRes.rows[0]?.refunded_sum ?? 0);
  const paymentAmount = Number(pay.amount_paise);

  if (alreadyRefunded + input.amountPaise > paymentAmount) {
    throw new ConflictError(
      `Refund amount exceeds remaining refundable amount (${paymentAmount - alreadyRefunded} paise).`,
      undefined,
      'REFUND_EXCEEDS_PAYMENT'
    );
  }

  const adapter = getRentGatewayAdapter(String(pay.provider));
  const gwRefund = await adapter.initiateRefund({
    providerPaymentId: String(pay.provider_payment_id ?? paymentId),
    amountPaise: input.amountPaise,
    reason: input.reason
  });

  const refundId = `rfnd_${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();
  const newPaymentStatus =
    alreadyRefunded + input.amountPaise === paymentAmount ? 'REFUNDED' : 'PARTIALLY_REFUNDED';

  const tx = await db.transaction('write');
  try {
    await tx.execute({
      sql: `INSERT INTO payment_refunds
        (id, payment_id, owner_id, provider_refund_id, amount_paise, currency, reason, status, initiated_by_user_id, processed_at)
        VALUES (?, ?, ?, ?, ?, 'INR', ?, ?, ?, ?);`,
      args: [
        refundId,
        paymentId,
        ownerId,
        gwRefund.providerRefundId,
        input.amountPaise,
        input.reason,
        gwRefund.status,
        ownerId,
        gwRefund.status === 'PROCESSED' ? nowIso : null
      ]
    });

    await tx.execute({
      sql: `UPDATE payments SET status = ?, updated_at = ? WHERE id = ?;`,
      args: [newPaymentStatus, nowIso, paymentId]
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
    action: 'PAYMENT_REFUND_INITIATED',
    entityType: 'payment_refund',
    entityId: refundId,
    metadata: { paymentId, amountPaise: input.amountPaise, status: gwRefund.status }
  });

  return {
    refundId,
    paymentId,
    providerRefundId: gwRefund.providerRefundId,
    amountPaise: input.amountPaise,
    status: gwRefund.status,
    paymentStatus: newPaymentStatus
  };
}

export async function listOwnerPayments(
  ownerId: string,
  filters: { page: number; limit: number; billId?: string; status?: string }
) {
  const db = await getDb();
  const conds = ['pay.owner_id = ?'];
  const args: Array<string | number> = [ownerId];

  if (filters.billId) {
    conds.push('pay.bill_id = ?');
    args.push(filters.billId);
  }
  if (filters.status) {
    conds.push('pay.status = ?');
    args.push(filters.status);
  }

  const where = conds.join(' AND ');
  const countRes = await db.execute({ sql: `SELECT COUNT(*) AS total FROM payments pay WHERE ${where};`, args });
  const total = Number(countRes.rows[0]?.total ?? 0);
  const offset = (filters.page - 1) * filters.limit;

  const rowsRes = await db.execute({
    sql: `SELECT pay.*, b.bill_number, p.name AS property_name, ru.unit_code, tp.full_name AS tenant_name
          FROM payments pay
          JOIN bills b ON b.id = pay.bill_id
          JOIN properties p ON p.id = b.property_id
          JOIN rental_units ru ON ru.id = b.unit_id
          LEFT JOIN tenant_profiles tp ON tp.user_id = pay.tenant_id
          WHERE ${where}
          ORDER BY pay.paid_at DESC, pay.created_at DESC
          LIMIT ? OFFSET ?;`,
    args: [...args, filters.limit, offset]
  });

  return {
    items: rowsRes.rows.map((r) => ({
      id: String(r.id),
      billId: String(r.bill_id),
      billNumber: String(r.bill_number),
      propertyName: String(r.property_name),
      unitCode: String(r.unit_code),
      tenantName: r.tenant_name ? String(r.tenant_name) : null,
      paymentSource: String(r.payment_source),
      paymentMethod: String(r.payment_method),
      provider: String(r.provider),
      amountPaise: Number(r.amount_paise),
      status: String(r.status),
      receiptNumber: r.receipt_number ? String(r.receipt_number) : null,
      paidAt: String(r.paid_at)
    })),
    pagination: buildPaginationMeta(filters.page, filters.limit, total)
  };
}

export async function listTenantPayments(tenantId: string) {
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT pay.*, b.bill_number, p.name AS property_name, ru.unit_code
          FROM payments pay
          JOIN bills b ON b.id = pay.bill_id
          JOIN properties p ON p.id = b.property_id
          JOIN rental_units ru ON ru.id = b.unit_id
          WHERE pay.tenant_id = ?
          ORDER BY pay.paid_at DESC, pay.created_at DESC;`,
    args: [tenantId]
  });

  return res.rows.map((r) => ({
    id: String(r.id),
    billId: String(r.bill_id),
    billNumber: String(r.bill_number),
    propertyName: String(r.property_name),
    unitCode: String(r.unit_code),
    paymentSource: String(r.payment_source),
    paymentMethod: String(r.payment_method),
    provider: String(r.provider),
    amountPaise: Number(r.amount_paise),
    status: String(r.status),
    receiptNumber: r.receipt_number ? String(r.receipt_number) : null,
    paidAt: String(r.paid_at)
  }));
}

export async function listWebhookEventsForAdmin() {
  const db = await getDb();
  const res = await db.execute(
    `SELECT id, provider, event_id, event_type, signature_valid, idempotency_key, processing_status, error_message, processed_at, created_at
     FROM payment_webhook_events
     ORDER BY created_at DESC
     LIMIT 100;`
  );
  return res.rows.map((r) => ({
    id: String(r.id),
    provider: String(r.provider),
    eventId: String(r.event_id),
    eventType: String(r.event_type),
    signatureValid: Number(r.signature_valid) === 1,
    idempotencyKey: String(r.idempotency_key),
    processingStatus: String(r.processing_status),
    errorMessage: r.error_message ? String(r.error_message) : null,
    processedAt: r.processed_at ? String(r.processed_at) : null,
    createdAt: String(r.created_at)
  }));
}

export async function getRentPaymentOrderStatus(
  actor: { userId: string; role: 'OWNER' | 'TENANT' | 'SUPER_ADMIN' },
  orderId: string
) {
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT po.*, b.bill_number, b.status AS bill_status,
                 b.total_amount_paise AS bill_total_paise,
                 b.paid_amount_paise AS bill_paid_paise,
                 b.balance_paise AS bill_balance_paise
          FROM payment_orders po
          JOIN bills b ON b.id = po.bill_id
          WHERE po.id = ?
          LIMIT 1;`,
    args: [orderId]
  });

  const row = res.rows[0];
  if (!row) {
    throw new NotFoundError('Payment order not found', 'PAYMENT_ORDER_NOT_FOUND');
  }
  if (actor.role === 'TENANT' && String(row.tenant_id) !== actor.userId) {
    throw new ForbiddenError('You do not have access to this payment order', 'FORBIDDEN');
  }
  if (actor.role === 'OWNER' && String(row.owner_id) !== actor.userId) {
    throw new NotFoundError('Payment order not found', 'PAYMENT_ORDER_NOT_FOUND');
  }

  return {
    id: String(row.id),
    orderCode: String(row.order_code),
    billId: String(row.bill_id),
    billNumber: String(row.bill_number),
    billStatus: String(row.bill_status),
    billTotalAmountPaise: Number(row.bill_total_paise),
    billPaidAmountPaise: Number(row.bill_paid_paise),
    billBalancePaise: Number(row.bill_balance_paise),
    provider: String(row.provider),
    amountPaise: Number(row.amount_paise),
    currency: String(row.currency),
    paymentChannel: String(row.payment_channel),
    status: String(row.status),
    expiresAt: String(row.expires_at),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at)
  };
}
