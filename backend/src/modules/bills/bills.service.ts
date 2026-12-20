import crypto from 'node:crypto';
import type { Transaction } from '@libsql/client';
import { getDb } from '../../config/database.js';
import { dispatchMultiChannelNotification } from '../../integrations/notifications/channelDispatchers.js';
import { recordAuditLog } from '../../services/audit.service.js';
import { formatInrFromPaise } from '../../utils/money.js';
import {
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError
} from '../../utils/appError.js';
import { addDaysIso, addMonthsClamped, daysInUtcMonth } from '../../utils/date.js';
import { buildPaginationMeta } from '../../utils/pagination.js';
import { calculateBillTotals, calculateElectricityCharge } from './billingMath.js';
import { renderBillPdf, renderReceiptPdf } from './pdfGenerator.js';

function makeBillNumber(): string {
  const ym = new Date().toISOString().slice(0, 7).replace('-', '');
  return `ASH-${ym}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
}

export function makeReceiptNumber(): string {
  const year = new Date().getUTCFullYear();
  return `RCPT-${year}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
}

/**
 * Shared atomic ledger updater used by both offline verification (Milestone 7)
 * and verified payment gateway webhooks (Milestone 9).
 */
export async function applyConfirmedPaymentToBill(
  tx: Transaction,
  params: {
    billId: string;
    ownerId: string;
    amountPaise: number;
  }
): Promise<{
  newPaidAmountPaise: number;
  newBalancePaise: number;
  newBillStatus: 'PARTIALLY_PAID' | 'PAID';
  receiptNumber: string;
}> {
  const billRes = await tx.execute({
    sql: `SELECT id, owner_id, total_amount_paise, paid_amount_paise, balance_paise, status
          FROM bills
          WHERE id = ? AND owner_id = ?
          LIMIT 1;`,
    args: [params.billId, params.ownerId]
  });
  const bill = billRes.rows[0];
  if (!bill) {
    throw new NotFoundError('Bill not found', 'BILL_NOT_FOUND');
  }

  const status = String(bill.status);
  if (!['PUBLISHED', 'PARTIALLY_PAID', 'OVERDUE'].includes(status)) {
    throw new ConflictError(`Cannot apply payment to bill with status ${status}`, undefined, 'BILL_NOT_PAYABLE');
  }

  const totalPaise = Number(bill.total_amount_paise);
  const currentPaidPaise = Number(bill.paid_amount_paise);
  const currentBalancePaise = Number(bill.balance_paise);

  if (params.amountPaise <= 0) {
    throw new BadRequestError('Payment amount must be greater than zero', undefined, 'INVALID_AMOUNT');
  }
  if (params.amountPaise > currentBalancePaise) {
    throw new ConflictError(
      `Payment amount (${params.amountPaise} paise) exceeds remaining balance (${currentBalancePaise} paise).`,
      undefined,
      'OVERPAYMENT_NOT_ALLOWED'
    );
  }

  const newPaidAmountPaise = currentPaidPaise + params.amountPaise;
  const newBalancePaise = totalPaise - newPaidAmountPaise;
  const newBillStatus: 'PARTIALLY_PAID' | 'PAID' = newBalancePaise === 0 ? 'PAID' : 'PARTIALLY_PAID';
  const nowIso = new Date().toISOString();

  await tx.execute({
    sql: `UPDATE bills
          SET paid_amount_paise = ?,
              balance_paise = ?,
              status = ?,
              paid_at = CASE WHEN ? = 'PAID' THEN ? ELSE paid_at END,
              updated_at = ?
          WHERE id = ? AND owner_id = ?;`,
    args: [newPaidAmountPaise, newBalancePaise, newBillStatus, newBillStatus, nowIso, nowIso, params.billId, params.ownerId]
  });

  return {
    newPaidAmountPaise,
    newBalancePaise,
    newBillStatus,
    receiptNumber: makeReceiptNumber()
  };
}

// ----------------------------------------------------------------------------
// Electricity Meters & Readings
// ----------------------------------------------------------------------------

export async function createElectricityMeter(
  ownerId: string,
  input: { unitId: string; meterNumber: string; label: string; ratePerUnitPaise: number }
) {
  const db = await getDb();
  const unitRes = await db.execute({
    sql: 'SELECT id, property_id FROM rental_units WHERE id = ? AND owner_id = ? LIMIT 1;',
    args: [input.unitId, ownerId]
  });
  const unit = unitRes.rows[0];
  if (!unit) {
    throw new NotFoundError('Rental unit not found', 'UNIT_NOT_FOUND');
  }

  const dup = await db.execute({
    sql: 'SELECT id FROM electricity_meters WHERE property_id = ? AND meter_number = ? LIMIT 1;',
    args: [String(unit.property_id), input.meterNumber]
  });
  if (dup.rows.length > 0) {
    throw new ConflictError('A meter with this number already exists on this property', undefined, 'METER_EXISTS');
  }

  const id = `mtr_${crypto.randomUUID()}`;
  await db.execute({
    sql: `INSERT INTO electricity_meters (id, owner_id, property_id, unit_id, meter_number, label, rate_per_unit_paise)
          VALUES (?, ?, ?, ?, ?, ?, ?);`,
    args: [id, ownerId, String(unit.property_id), input.unitId, input.meterNumber, input.label, input.ratePerUnitPaise]
  });

  return {
    id,
    unitId: input.unitId,
    propertyId: String(unit.property_id),
    meterNumber: input.meterNumber,
    label: input.label,
    ratePerUnitPaise: input.ratePerUnitPaise
  };
}

export async function listElectricityMeters(ownerId: string, unitId?: string) {
  const db = await getDb();
  const conds = ['em.owner_id = ?'];
  const args: string[] = [ownerId];
  if (unitId) {
    conds.push('em.unit_id = ?');
    args.push(unitId);
  }
  const res = await db.execute({
    sql: `SELECT em.*, ru.unit_code, p.name AS property_name
          FROM electricity_meters em
          JOIN rental_units ru ON ru.id = em.unit_id
          JOIN properties p ON p.id = em.property_id
          WHERE ${conds.join(' AND ')}
          ORDER BY em.created_at DESC;`,
    args
  });
  return res.rows.map((r) => ({
    id: String(r.id),
    unitId: String(r.unit_id),
    unitCode: String(r.unit_code),
    propertyId: String(r.property_id),
    propertyName: String(r.property_name),
    meterNumber: String(r.meter_number),
    label: String(r.label),
    ratePerUnitPaise: Number(r.rate_per_unit_paise),
    isActive: Number(r.is_active) === 1
  }));
}

export async function recordElectricityReading(
  ownerId: string,
  meterId: string,
  input: {
    readingDate: string;
    previousReading: number;
    currentReading: number;
    ratePerUnitPaise?: number;
    tenancyId?: string;
  }
) {
  const db = await getDb();
  const meterRes = await db.execute({
    sql: 'SELECT * FROM electricity_meters WHERE id = ? AND owner_id = ? LIMIT 1;',
    args: [meterId, ownerId]
  });
  const meter = meterRes.rows[0];
  if (!meter) {
    throw new NotFoundError('Electricity meter not found', 'METER_NOT_FOUND');
  }

  const rate = input.ratePerUnitPaise ?? Number(meter.rate_per_unit_paise);
  const { unitsConsumed, chargePaise } = calculateElectricityCharge(
    input.previousReading,
    input.currentReading,
    rate
  );

  const id = `rd_${crypto.randomUUID()}`;
  await db.execute({
    sql: `INSERT INTO electricity_readings
      (id, meter_id, owner_id, unit_id, tenancy_id, reading_date, previous_reading, current_reading, units_consumed, rate_per_unit_paise, charge_paise, is_correction, recorded_by_user_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?);`,
    args: [
      id,
      meterId,
      ownerId,
      String(meter.unit_id),
      input.tenancyId ?? null,
      input.readingDate,
      input.previousReading,
      input.currentReading,
      unitsConsumed,
      rate,
      chargePaise,
      ownerId
    ]
  });

  return {
    id,
    meterId,
    unitId: String(meter.unit_id),
    readingDate: input.readingDate,
    previousReading: input.previousReading,
    currentReading: input.currentReading,
    unitsConsumed,
    ratePerUnitPaise: rate,
    chargePaise,
    isCorrection: false
  };
}

export async function correctElectricityReading(
  ownerId: string,
  meterId: string,
  readingId: string,
  input: {
    currentReading: number;
    previousReading?: number;
    ratePerUnitPaise?: number;
    correctionReason: string;
  }
) {
  const db = await getDb();
  const origRes = await db.execute({
    sql: `SELECT * FROM electricity_readings WHERE id = ? AND meter_id = ? AND owner_id = ? LIMIT 1;`,
    args: [readingId, meterId, ownerId]
  });
  const orig = origRes.rows[0];
  if (!orig) {
    throw new NotFoundError('Electricity reading not found', 'READING_NOT_FOUND');
  }

  const prev = input.previousReading ?? Number(orig.previous_reading);
  const rate = input.ratePerUnitPaise ?? Number(orig.rate_per_unit_paise);
  const { unitsConsumed, chargePaise } = calculateElectricityCharge(prev, input.currentReading, rate);

  const correctionId = `rd_${crypto.randomUUID()}`;
  await db.execute({
    sql: `INSERT INTO electricity_readings
      (id, meter_id, owner_id, unit_id, tenancy_id, reading_date, previous_reading, current_reading, units_consumed, rate_per_unit_paise, charge_paise, is_correction, corrected_from_id, correction_reason, recorded_by_user_id)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?);`,
    args: [
      correctionId,
      meterId,
      ownerId,
      String(orig.unit_id),
      orig.tenancy_id ? String(orig.tenancy_id) : null,
      String(orig.reading_date),
      prev,
      input.currentReading,
      unitsConsumed,
      rate,
      chargePaise,
      readingId,
      input.correctionReason,
      ownerId
    ]
  });

  await recordAuditLog({
    actorUserId: ownerId,
    actorRole: 'OWNER',
    ownerScopeId: ownerId,
    action: 'METER_READING_CORRECTED',
    entityType: 'electricity_reading',
    entityId: correctionId,
    metadata: { correctedFromId: readingId, reason: input.correctionReason }
  });

  return {
    id: correctionId,
    correctedFromId: readingId,
    meterId,
    previousReading: prev,
    currentReading: input.currentReading,
    unitsConsumed,
    ratePerUnitPaise: rate,
    chargePaise,
    isCorrection: true,
    correctionReason: input.correctionReason
  };
}

export async function listMeterReadings(ownerId: string, meterId: string) {
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT * FROM electricity_readings WHERE meter_id = ? AND owner_id = ? ORDER BY reading_date DESC, created_at DESC;`,
    args: [meterId, ownerId]
  });
  return res.rows.map((r) => ({
    id: String(r.id),
    meterId: String(r.meter_id),
    readingDate: String(r.reading_date),
    previousReading: Number(r.previous_reading),
    currentReading: Number(r.current_reading),
    unitsConsumed: Number(r.units_consumed),
    ratePerUnitPaise: Number(r.rate_per_unit_paise),
    chargePaise: Number(r.charge_paise),
    isCorrection: Number(r.is_correction) === 1,
    correctedFromId: r.corrected_from_id ? String(r.corrected_from_id) : null,
    correctionReason: r.correction_reason ? String(r.correction_reason) : null,
    billId: r.bill_id ? String(r.bill_id) : null
  }));
}

// ----------------------------------------------------------------------------
// Bill Generation, Editing, Publishing & Querying
// ----------------------------------------------------------------------------

export async function createBill(
  ownerId: string,
  input: {
    tenancyId: string;
    billingPeriodStart: string;
    billingPeriodEnd: string;
    dueDate: string;
    includeBaseRent: boolean;
    includeMaintenance: boolean;
    includePreviousOutstanding: boolean;
    electricityReadingIds: string[];
    extraItems: Array<{ itemType: string; description: string; quantity: number; unitRatePaise: number }>;
    taxPaise: number;
    discountPaise: number;
    publishImmediately: boolean;
  }
) {
  if (input.billingPeriodEnd < input.billingPeriodStart) {
    throw new BadRequestError('billingPeriodEnd cannot precede billingPeriodStart', undefined, 'INVALID_BILL_PERIOD');
  }

  const db = await getDb();
  const tenRes = await db.execute({
    sql: `SELECT tr.*, ru.unit_code, p.name AS property_name
          FROM tenancy_records tr
          JOIN rental_units ru ON ru.id = tr.unit_id
          JOIN properties p ON p.id = tr.property_id
          WHERE tr.id = ? AND tr.owner_id = ? LIMIT 1;`,
    args: [input.tenancyId, ownerId]
  });
  const ten = tenRes.rows[0];
  if (!ten) {
    throw new NotFoundError('Tenancy record not found', 'TENANCY_NOT_FOUND');
  }
  if (!['ACTIVE', 'MOVING_OUT'].includes(String(ten.status))) {
    throw new ConflictError('Bills can only be generated for ACTIVE or MOVING_OUT tenancies', undefined, 'INVALID_TENANCY_STATE');
  }

  const rawItems: Array<{ itemType: string; description: string; quantity: number; unitRatePaise: number }> = [];

  if (input.includeBaseRent) {
    rawItems.push({
      itemType: 'BASE_RENT',
      description: `Monthly Rent (${String(ten.unit_code)})`,
      quantity: 1,
      unitRatePaise: Number(ten.monthly_rent_paise)
    });
  }

  if (input.includeMaintenance && Number(ten.maintenance_charge_paise) > 0) {
    rawItems.push({
      itemType: 'MAINTENANCE',
      description: 'Monthly Maintenance Charge',
      quantity: 1,
      unitRatePaise: Number(ten.maintenance_charge_paise)
    });
  }

  // Attach electricity readings owned by this owner & matching this unit
  if (input.electricityReadingIds.length > 0) {
    for (const rid of input.electricityReadingIds) {
      const rdRes = await db.execute({
        sql: `SELECT er.*, em.label AS meter_label
              FROM electricity_readings er
              JOIN electricity_meters em ON em.id = er.meter_id
              WHERE er.id = ? AND er.owner_id = ? AND er.unit_id = ? LIMIT 1;`,
        args: [rid, ownerId, String(ten.unit_id)]
      });
      const rd = rdRes.rows[0];
      if (!rd) {
        throw new NotFoundError(`Electricity reading ${rid} not found for this unit`, 'READING_NOT_FOUND');
      }
      if (rd.bill_id) {
        throw new ConflictError(`Electricity reading ${rid} is already linked to a bill`, undefined, 'READING_ALREADY_BILLED');
      }
      rawItems.push({
        itemType: 'ELECTRICITY',
        description: `Electricity (${String(rd.meter_label)}: ${Number(rd.previous_reading)} -> ${Number(rd.current_reading)})`,
        quantity: Number(rd.units_consumed),
        unitRatePaise: Number(rd.rate_per_unit_paise)
      });
    }
  }

  for (const extra of input.extraItems) {
    rawItems.push(extra);
  }

  if (rawItems.length === 0) {
    throw new BadRequestError('A bill must contain at least one line item', undefined, 'EMPTY_BILL_ITEMS');
  }

  let previousOutstandingPaise = 0;
  if (input.includePreviousOutstanding) {
    const outRes = await db.execute({
      sql: `SELECT COALESCE(SUM(balance_paise), 0) AS prev_balance
            FROM bills
            WHERE tenancy_id = ? AND owner_id = ? AND status IN ('PUBLISHED', 'PARTIALLY_PAID', 'OVERDUE');`,
      args: [input.tenancyId, ownerId]
    });
    previousOutstandingPaise = Number(outRes.rows[0]?.prev_balance ?? 0);
  }

  const calc = calculateBillTotals({
    items: rawItems,
    previousOutstandingPaise,
    taxPaise: input.taxPaise,
    discountPaise: input.discountPaise
  });

  const billId = `bill_${crypto.randomUUID()}`;
  const billNumber = makeBillNumber();
  const nowIso = new Date().toISOString();
  const status = input.publishImmediately ? 'PUBLISHED' : 'DRAFT';

  const tx = await db.transaction('write');
  try {
    await tx.execute({
      sql: `INSERT INTO bills
        (id, owner_id, tenant_id, tenancy_id, property_id, unit_id, bill_number, billing_period_start, billing_period_end, due_date, subtotal_paise, tax_paise, discount_paise, previous_outstanding_paise, total_amount_paise, paid_amount_paise, balance_paise, currency, status, calculation_snapshot_json, approved_at, published_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, 'INR', ?, ?, ?, ?, ?, ?);`,
      args: [
        billId,
        ownerId,
        String(ten.tenant_id),
        input.tenancyId,
        String(ten.property_id),
        String(ten.unit_id),
        billNumber,
        input.billingPeriodStart,
        input.billingPeriodEnd,
        input.dueDate,
        calc.subtotalPaise,
        calc.taxPaise,
        calc.discountPaise,
        calc.previousOutstandingPaise,
        calc.totalAmountPaise,
        calc.totalAmountPaise,
        status,
        JSON.stringify(calc),
        input.publishImmediately ? nowIso : null,
        input.publishImmediately ? nowIso : null,
        nowIso,
        nowIso
      ]
    });

    for (let i = 0; i < calc.lines.length; i += 1) {
      const line = calc.lines[i]!;
      await tx.execute({
        sql: `INSERT INTO bill_items (id, bill_id, item_type, description, quantity, unit_rate_paise, amount_paise, sort_order)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
        args: [
          `bi_${crypto.randomUUID()}`,
          billId,
          line.itemType,
          line.description,
          line.quantity,
          line.unitRatePaise,
          line.amountPaise,
          i + 1
        ]
      });
    }

    for (const rid of input.electricityReadingIds) {
      await tx.execute({
        sql: 'UPDATE electricity_readings SET bill_id = ? WHERE id = ? AND owner_id = ?;',
        args: [billId, rid, ownerId]
      });
    }

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  return getBillDetail({ userId: ownerId, role: 'OWNER' }, billId);
}

export async function bulkGenerateMonthlyBills(
  ownerId: string,
  input: {
    propertyId?: string;
    billingYear: number;
    billingMonth: number;
    includeMaintenance: boolean;
    includePreviousOutstanding: boolean;
    publishImmediately: boolean;
  }
) {
  const db = await getDb();
  const conds = ["owner_id = ?", "status = 'ACTIVE'"];
  const args: string[] = [ownerId];
  if (input.propertyId) {
    conds.push('property_id = ?');
    args.push(input.propertyId);
  }

  const tenRes = await db.execute({
    sql: `SELECT id, billing_day_of_month FROM tenancy_records WHERE ${conds.join(' AND ')};`,
    args
  });

  const mm = String(input.billingMonth).padStart(2, '0');
  const maxDay = daysInUtcMonth(input.billingYear, input.billingMonth - 1);

  const createdBillIds: string[] = [];
  const skippedTenancyIds: string[] = [];

  for (const row of tenRes.rows) {
    const tenancyId = String(row.id);
    const billingDay = Math.min(Number(row.billing_day_of_month), maxDay);
    const dueDate = `${input.billingYear}-${mm}-${String(billingDay).padStart(2, '0')}`;
    const periodStart = addMonthsClamped(dueDate, -1, Number(row.billing_day_of_month));
    const periodEnd = addDaysIso(dueDate, -1);

    const existing = await db.execute({
      sql: `SELECT id FROM bills
            WHERE tenancy_id = ? AND billing_period_start = ? AND billing_period_end = ? AND status != 'CANCELLED'
            LIMIT 1;`,
      args: [tenancyId, periodStart, periodEnd]
    });

    if (existing.rows.length > 0) {
      skippedTenancyIds.push(tenancyId);
      continue;
    }

    const bill = await createBill(ownerId, {
      tenancyId,
      billingPeriodStart: periodStart,
      billingPeriodEnd: periodEnd,
      dueDate,
      includeBaseRent: true,
      includeMaintenance: input.includeMaintenance,
      includePreviousOutstanding: input.includePreviousOutstanding,
      electricityReadingIds: [],
      extraItems: [],
      taxPaise: 0,
      discountPaise: 0,
      publishImmediately: input.publishImmediately
    });

    createdBillIds.push(bill.id);
  }

  return {
    generatedCount: createdBillIds.length,
    skippedCount: skippedTenancyIds.length,
    createdBillIds,
    skippedTenancyIds
  };
}

/**
 * Generates DRAFT monthly bills automatically on or after each active tenancy's
 * joining-date-anchored billing day without duplicating existing cycle bills.
 */
export async function sweepDueRecurringBills(referenceDate?: string): Promise<{
  generatedCount: number;
  skippedCount: number;
}> {
  const db = await getDb();
  const refDate = referenceDate ?? new Date().toISOString().slice(0, 10);
  const parts = refDate.split('-').map(Number);
  const year = parts[0] || new Date().getUTCFullYear();
  const month = parts[1] || new Date().getUTCMonth() + 1;
  const mm = String(month).padStart(2, '0');
  const maxDay = daysInUtcMonth(year, month - 1);

  const tenRes = await db.execute(
    `SELECT id, owner_id, joining_date, billing_day_of_month
     FROM tenancy_records
     WHERE status = 'ACTIVE';`
  );

  let generatedCount = 0;
  let skippedCount = 0;

  for (const row of tenRes.rows) {
    const tenancyId = String(row.id);
    const ownerId = String(row.owner_id);
    const joiningDate = String(row.joining_date);
    const rawDay = Number(row.billing_day_of_month);
    const billingDay = Math.min(rawDay, maxDay);
    const dueDate = `${year}-${mm}-${String(billingDay).padStart(2, '0')}`;

    if (dueDate > refDate || dueDate <= joiningDate) {
      skippedCount += 1;
      continue;
    }

    const periodStart = addMonthsClamped(dueDate, -1, rawDay);
    const periodEnd = addDaysIso(dueDate, -1);

    const existing = await db.execute({
      sql: `SELECT id FROM bills
            WHERE tenancy_id = ? AND billing_period_start = ? AND billing_period_end = ? AND status != 'CANCELLED'
            LIMIT 1;`,
      args: [tenancyId, periodStart, periodEnd]
    });

    if (existing.rows.length > 0) {
      skippedCount += 1;
      continue;
    }

    try {
      await createBill(ownerId, {
        tenancyId,
        billingPeriodStart: periodStart,
        billingPeriodEnd: periodEnd,
        dueDate,
        includeBaseRent: true,
        includeMaintenance: true,
        includePreviousOutstanding: false,
        electricityReadingIds: [],
        extraItems: [],
        taxPaise: 0,
        discountPaise: 0,
        publishImmediately: false
      });
      generatedCount += 1;
    } catch {
      skippedCount += 1;
    }
  }

  return { generatedCount, skippedCount };
}

export async function updateDraftBill(
  ownerId: string,
  billId: string,
  input: {
    dueDate?: string;
    items?: Array<{ itemType: string; description: string; quantity: number; unitRatePaise: number }>;
    taxPaise?: number;
    discountPaise?: number;
    previousOutstandingPaise?: number;
  }
) {
  const db = await getDb();
  const billRes = await db.execute({
    sql: 'SELECT * FROM bills WHERE id = ? AND owner_id = ? LIMIT 1;',
    args: [billId, ownerId]
  });
  const bill = billRes.rows[0];
  if (!bill) {
    throw new NotFoundError('Bill not found', 'BILL_NOT_FOUND');
  }
  if (String(bill.status) !== 'DRAFT') {
    throw new ConflictError('Only DRAFT bills can be edited', undefined, 'BILL_NOT_DRAFT');
  }

  const existingItemsRes = await db.execute({
    sql: `SELECT item_type, description, quantity, unit_rate_paise
          FROM bill_items
          WHERE bill_id = ? AND item_type NOT IN ('PREVIOUS_OUTSTANDING', 'TAX', 'DISCOUNT')
          ORDER BY sort_order ASC;`,
    args: [billId]
  });

  const baseItems =
    input.items ??
    existingItemsRes.rows.map((r) => ({
      itemType: String(r.item_type),
      description: String(r.description),
      quantity: Number(r.quantity),
      unitRatePaise: Number(r.unit_rate_paise)
    }));

  const calc = calculateBillTotals({
    items: baseItems,
    previousOutstandingPaise: input.previousOutstandingPaise ?? Number(bill.previous_outstanding_paise),
    taxPaise: input.taxPaise ?? Number(bill.tax_paise),
    discountPaise: input.discountPaise ?? Number(bill.discount_paise)
  });

  const nowIso = new Date().toISOString();
  const tx = await db.transaction('write');
  try {
    await tx.execute({
      sql: `UPDATE bills
            SET due_date = COALESCE(?, due_date),
                subtotal_paise = ?,
                tax_paise = ?,
                discount_paise = ?,
                previous_outstanding_paise = ?,
                total_amount_paise = ?,
                balance_paise = ?,
                calculation_snapshot_json = ?,
                updated_at = ?
            WHERE id = ? AND owner_id = ?;`,
      args: [
        input.dueDate ?? null,
        calc.subtotalPaise,
        calc.taxPaise,
        calc.discountPaise,
        calc.previousOutstandingPaise,
        calc.totalAmountPaise,
        calc.totalAmountPaise,
        JSON.stringify(calc),
        nowIso,
        billId,
        ownerId
      ]
    });

    await tx.execute({ sql: 'DELETE FROM bill_items WHERE bill_id = ?;', args: [billId] });

    for (let i = 0; i < calc.lines.length; i += 1) {
      const line = calc.lines[i]!;
      await tx.execute({
        sql: `INSERT INTO bill_items (id, bill_id, item_type, description, quantity, unit_rate_paise, amount_paise, sort_order)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
        args: [
          `bi_${crypto.randomUUID()}`,
          billId,
          line.itemType,
          line.description,
          line.quantity,
          line.unitRatePaise,
          line.amountPaise,
          i + 1
        ]
      });
    }

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  return getBillDetail({ userId: ownerId, role: 'OWNER' }, billId);
}

export async function approveAndPublishBill(ownerId: string, billId: string) {
  const db = await getDb();
  const billRes = await db.execute({
    sql: 'SELECT status FROM bills WHERE id = ? AND owner_id = ? LIMIT 1;',
    args: [billId, ownerId]
  });
  const bill = billRes.rows[0];
  if (!bill) {
    throw new NotFoundError('Bill not found', 'BILL_NOT_FOUND');
  }
  if (String(bill.status) !== 'DRAFT') {
    throw new ConflictError(`Bill is already ${bill.status}`, undefined, 'INVALID_BILL_STATE');
  }

  const nowIso = new Date().toISOString();
  await db.execute({
    sql: `UPDATE bills SET status = 'PUBLISHED', approved_at = ?, published_at = ?, updated_at = ?
          WHERE id = ? AND owner_id = ?;`,
    args: [nowIso, nowIso, nowIso, billId, ownerId]
  });

  const detail = await getBillDetail({ userId: ownerId, role: 'OWNER' }, billId);
  await dispatchMultiChannelNotification({
    recipientUserId: detail.tenantId,
    ownerId,
    category: 'BILL_PUBLISHED',
    title: `New Rent Bill Published: ${detail.billNumber}`,
    body: `Amount ${formatInrFromPaise(detail.totalAmountPaise)} due on ${detail.dueDate}.`,
    entityType: 'bill',
    entityId: billId,
    channels: ['IN_APP', 'EMAIL', 'PUSH']
  });

  return detail;
}

export async function cancelBill(ownerId: string, billId: string) {
  const db = await getDb();
  const billRes = await db.execute({
    sql: 'SELECT status, paid_amount_paise FROM bills WHERE id = ? AND owner_id = ? LIMIT 1;',
    args: [billId, ownerId]
  });
  const bill = billRes.rows[0];
  if (!bill) {
    throw new NotFoundError('Bill not found', 'BILL_NOT_FOUND');
  }
  if (Number(bill.paid_amount_paise) > 0) {
    throw new ConflictError('Cannot cancel a bill that already has confirmed payments', undefined, 'BILL_HAS_PAYMENTS');
  }
  if (String(bill.status) === 'CANCELLED') {
    throw new ConflictError('Bill is already cancelled', undefined, 'BILL_ALREADY_CANCELLED');
  }

  await db.execute({
    sql: `UPDATE bills SET status = 'CANCELLED', updated_at = ? WHERE id = ? AND owner_id = ?;`,
    args: [new Date().toISOString(), billId, ownerId]
  });

  return getBillDetail({ userId: ownerId, role: 'OWNER' }, billId);
}

export async function sweepOverdueBills(ownerId?: string): Promise<number> {
  const db = await getDb();
  const today = new Date().toISOString().slice(0, 10);
  const nowIso = new Date().toISOString();

  if (ownerId) {
    const res = await db.execute({
      sql: `UPDATE bills
            SET status = 'OVERDUE', updated_at = ?
            WHERE owner_id = ? AND status IN ('PUBLISHED', 'PARTIALLY_PAID') AND due_date < ? AND balance_paise > 0;`,
      args: [nowIso, ownerId, today]
    });
    return res.rowsAffected;
  }

  const res = await db.execute({
    sql: `UPDATE bills
          SET status = 'OVERDUE', updated_at = ?
          WHERE status IN ('PUBLISHED', 'PARTIALLY_PAID') AND due_date < ? AND balance_paise > 0;`,
    args: [nowIso, today]
  });
  return res.rowsAffected;
}

export async function listOwnerBills(
  ownerId: string,
  filters: {
    page: number;
    limit: number;
    propertyId?: string;
    unitId?: string;
    tenancyId?: string;
    status?: string;
  }
) {
  const db = await getDb();
  const conds = ['b.owner_id = ?'];
  const args: Array<string | number> = [ownerId];

  if (filters.propertyId) {
    conds.push('b.property_id = ?');
    args.push(filters.propertyId);
  }
  if (filters.unitId) {
    conds.push('b.unit_id = ?');
    args.push(filters.unitId);
  }
  if (filters.tenancyId) {
    conds.push('b.tenancy_id = ?');
    args.push(filters.tenancyId);
  }
  if (filters.status) {
    conds.push('b.status = ?');
    args.push(filters.status);
  }

  const where = conds.join(' AND ');
  const countRes = await db.execute({
    sql: `SELECT COUNT(*) AS total FROM bills b WHERE ${where};`,
    args
  });
  const total = Number(countRes.rows[0]?.total ?? 0);
  const offset = (filters.page - 1) * filters.limit;

  const res = await db.execute({
    sql: `SELECT b.*, p.name AS property_name, ru.unit_code, tp.full_name AS tenant_name
          FROM bills b
          JOIN properties p ON p.id = b.property_id
          JOIN rental_units ru ON ru.id = b.unit_id
          LEFT JOIN tenant_profiles tp ON tp.user_id = b.tenant_id
          WHERE ${where}
          ORDER BY b.due_date DESC, b.created_at DESC
          LIMIT ? OFFSET ?;`,
    args: [...args, filters.limit, offset]
  });

  return {
    items: res.rows.map((r) => ({
      id: String(r.id),
      billNumber: String(r.bill_number),
      tenancyId: String(r.tenancy_id),
      propertyId: String(r.property_id),
      propertyName: String(r.property_name),
      unitId: String(r.unit_id),
      unitCode: String(r.unit_code),
      tenantId: String(r.tenant_id),
      tenantName: r.tenant_name ? String(r.tenant_name) : null,
      billingPeriodStart: String(r.billing_period_start),
      billingPeriodEnd: String(r.billing_period_end),
      dueDate: String(r.due_date),
      totalAmountPaise: Number(r.total_amount_paise),
      paidAmountPaise: Number(r.paid_amount_paise),
      balancePaise: Number(r.balance_paise),
      currency: String(r.currency),
      status: String(r.status)
    })),
    pagination: buildPaginationMeta(filters.page, filters.limit, total)
  };
}

export async function listTenantBills(tenantId: string) {
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT b.*, p.name AS property_name, ru.unit_code
          FROM bills b
          JOIN properties p ON p.id = b.property_id
          JOIN rental_units ru ON ru.id = b.unit_id
          WHERE b.tenant_id = ? AND b.status != 'DRAFT'
          ORDER BY b.due_date DESC, b.created_at DESC;`,
    args: [tenantId]
  });

  return res.rows.map((r) => ({
    id: String(r.id),
    billNumber: String(r.bill_number),
    tenancyId: String(r.tenancy_id),
    propertyName: String(r.property_name),
    unitCode: String(r.unit_code),
    billingPeriodStart: String(r.billing_period_start),
    billingPeriodEnd: String(r.billing_period_end),
    dueDate: String(r.due_date),
    totalAmountPaise: Number(r.total_amount_paise),
    paidAmountPaise: Number(r.paid_amount_paise),
    balancePaise: Number(r.balance_paise),
    currency: String(r.currency),
    status: String(r.status)
  }));
}

export async function getBillDetail(
  actor: { userId: string; role: 'OWNER' | 'TENANT' | 'SUPER_ADMIN' },
  billId: string
) {
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT b.*, p.name AS property_name, ru.unit_code,
                 op.full_name AS owner_name, tp.full_name AS tenant_name
          FROM bills b
          JOIN properties p ON p.id = b.property_id
          JOIN rental_units ru ON ru.id = b.unit_id
          LEFT JOIN owner_profiles op ON op.user_id = b.owner_id
          LEFT JOIN tenant_profiles tp ON tp.user_id = b.tenant_id
          WHERE b.id = ? LIMIT 1;`,
    args: [billId]
  });
  const bill = res.rows[0];
  if (!bill) {
    throw new NotFoundError('Bill not found', 'BILL_NOT_FOUND');
  }

  if (actor.role === 'OWNER' && String(bill.owner_id) !== actor.userId) {
    throw new NotFoundError('Bill not found', 'BILL_NOT_FOUND');
  }
  if (actor.role === 'TENANT') {
    if (String(bill.tenant_id) !== actor.userId) {
      throw new ForbiddenError('You do not have access to this bill', 'FORBIDDEN');
    }
    if (String(bill.status) === 'DRAFT') {
      throw new NotFoundError('Bill not found', 'BILL_NOT_FOUND');
    }
  }

  const [itemsRes, paymentsRes] = await Promise.all([
    db.execute({
      sql: 'SELECT * FROM bill_items WHERE bill_id = ? ORDER BY sort_order ASC;',
      args: [billId]
    }),
    db.execute({
      sql: 'SELECT * FROM payments WHERE bill_id = ? ORDER BY paid_at DESC, created_at DESC;',
      args: [billId]
    })
  ]);

  return {
    id: String(bill.id),
    billNumber: String(bill.bill_number),
    ownerId: String(bill.owner_id),
    ownerName: bill.owner_name ? String(bill.owner_name) : 'Property Owner',
    tenantId: String(bill.tenant_id),
    tenantName: bill.tenant_name ? String(bill.tenant_name) : 'Tenant',
    tenancyId: String(bill.tenancy_id),
    propertyId: String(bill.property_id),
    propertyName: String(bill.property_name),
    unitId: String(bill.unit_id),
    unitCode: String(bill.unit_code),
    billingPeriodStart: String(bill.billing_period_start),
    billingPeriodEnd: String(bill.billing_period_end),
    dueDate: String(bill.due_date),
    subtotalPaise: Number(bill.subtotal_paise),
    taxPaise: Number(bill.tax_paise),
    discountPaise: Number(bill.discount_paise),
    previousOutstandingPaise: Number(bill.previous_outstanding_paise),
    totalAmountPaise: Number(bill.total_amount_paise),
    paidAmountPaise: Number(bill.paid_amount_paise),
    balancePaise: Number(bill.balance_paise),
    currency: String(bill.currency),
    status: String(bill.status),
    approvedAt: bill.approved_at ? String(bill.approved_at) : null,
    publishedAt: bill.published_at ? String(bill.published_at) : null,
    paidAt: bill.paid_at ? String(bill.paid_at) : null,
    items: itemsRes.rows.map((i) => ({
      id: String(i.id),
      itemType: String(i.item_type),
      description: String(i.description),
      quantity: Number(i.quantity),
      unitRatePaise: Number(i.unit_rate_paise),
      amountPaise: Number(i.amount_paise)
    })),
    payments: paymentsRes.rows.map((p) => ({
      id: String(p.id),
      paymentSource: String(p.payment_source),
      paymentMethod: String(p.payment_method),
      provider: String(p.provider),
      amountPaise: Number(p.amount_paise),
      status: String(p.status),
      referenceNumber: p.reference_number ? String(p.reference_number) : null,
      transactionId: p.transaction_id ? String(p.transaction_id) : null,
      receiptNumber: p.receipt_number ? String(p.receipt_number) : null,
      paidAt: String(p.paid_at),
      verifiedAt: p.verified_at ? String(p.verified_at) : null,
      rejectionReason: p.rejection_reason ? String(p.rejection_reason) : null
    }))
  };
}

// ----------------------------------------------------------------------------
// Offline Payments & Verification + PDF Bills/Receipts
// ----------------------------------------------------------------------------

export async function reportOfflinePayment(
  tenantId: string,
  billId: string,
  input: {
    amountPaise: number;
    paymentMethod: 'CASH' | 'DIRECT_UPI' | 'BANK_TRANSFER' | 'OTHER';
    paidAt?: string;
    referenceNumber?: string;
    transactionId?: string;
    proofDocumentId?: string;
    notes?: string;
  }
) {
  const db = await getDb();
  const billRes = await db.execute({
    sql: 'SELECT * FROM bills WHERE id = ? LIMIT 1;',
    args: [billId]
  });
  const bill = billRes.rows[0];
  if (!bill) {
    throw new NotFoundError('Bill not found', 'BILL_NOT_FOUND');
  }
  if (String(bill.tenant_id) !== tenantId) {
    throw new ForbiddenError('You can only report payments for your own bills', 'FORBIDDEN');
  }
  if (!['PUBLISHED', 'PARTIALLY_PAID', 'OVERDUE'].includes(String(bill.status))) {
    throw new ConflictError(`Bill with status ${bill.status} is not open for payment`, undefined, 'BILL_NOT_PAYABLE');
  }
  if (input.amountPaise > Number(bill.balance_paise)) {
    throw new ConflictError('Reported amount exceeds remaining bill balance', undefined, 'OVERPAYMENT_NOT_ALLOWED');
  }

  const paymentId = `pay_${crypto.randomUUID()}`;
  const paidAt = input.paidAt ?? new Date().toISOString();

  const tx = await db.transaction('write');
  try {
    await tx.execute({
      sql: `INSERT INTO payments
        (id, owner_id, tenant_id, tenancy_id, bill_id, payment_source, payment_method, provider, amount_paise, currency, status, reference_number, transaction_id, proof_document_id, paid_at)
        VALUES (?, ?, ?, ?, ?, 'OFFLINE_REPORTED', ?, 'OFFLINE', ?, 'INR', 'PENDING_VERIFICATION', ?, ?, ?, ?);`,
      args: [
        paymentId,
        String(bill.owner_id),
        tenantId,
        String(bill.tenancy_id),
        billId,
        input.paymentMethod,
        input.amountPaise,
        input.referenceNumber ?? null,
        input.transactionId ?? null,
        input.proofDocumentId ?? null,
        paidAt
      ]
    });

    await tx.execute({
      sql: `INSERT INTO payment_verifications (id, payment_id, owner_id, action, acted_by_user_id, notes)
            VALUES (?, ?, ?, 'SUBMITTED', ?, ?);`,
      args: [`pv_${crypto.randomUUID()}`, paymentId, String(bill.owner_id), tenantId, input.notes ?? null]
    });

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  await dispatchMultiChannelNotification({
    recipientUserId: String(bill.owner_id),
    ownerId: String(bill.owner_id),
    category: 'OFFLINE_PAYMENT_REPORTED',
    title: `Offline Payment Reported (${String(bill.bill_number)})`,
    body: `Tenant reported ${formatInrFromPaise(input.amountPaise)} via ${input.paymentMethod}. Review and verify.`,
    entityType: 'payment',
    entityId: paymentId,
    channels: ['IN_APP', 'PUSH']
  });

  return {
    paymentId,
    billId,
    status: 'PENDING_VERIFICATION',
    paymentSource: 'OFFLINE_REPORTED',
    amountPaise: input.amountPaise
  };
}

export async function verifyOfflinePayment(
  ownerId: string,
  paymentId: string,
  input: { action: 'APPROVED' | 'REJECTED'; notes?: string }
) {
  const db = await getDb();
  const tx = await db.transaction('write');

  let billId = '';
  try {
    const payRes = await tx.execute({
      sql: 'SELECT * FROM payments WHERE id = ? AND owner_id = ? LIMIT 1;',
      args: [paymentId, ownerId]
    });
    const pay = payRes.rows[0];
    if (!pay) {
      throw new NotFoundError('Payment record not found', 'PAYMENT_NOT_FOUND');
    }
    if (String(pay.payment_source) !== 'OFFLINE_REPORTED') {
      throw new BadRequestError('Only offline reported payments require manual verification', undefined, 'NOT_OFFLINE_PAYMENT');
    }
    if (String(pay.status) !== 'PENDING_VERIFICATION') {
      throw new ConflictError(`Payment is already ${pay.status}`, undefined, 'PAYMENT_ALREADY_VERIFIED');
    }

    billId = String(pay.bill_id);
    const nowIso = new Date().toISOString();

    if (input.action === 'APPROVED') {
      const ledger = await applyConfirmedPaymentToBill(tx, {
        billId,
        ownerId,
        amountPaise: Number(pay.amount_paise)
      });

      await tx.execute({
        sql: `UPDATE payments
              SET status = 'CONFIRMED', verified_by_user_id = ?, verified_at = ?, receipt_number = ?, updated_at = ?
              WHERE id = ?;`,
        args: [ownerId, nowIso, ledger.receiptNumber, nowIso, paymentId]
      });
    } else {
      await tx.execute({
        sql: `UPDATE payments
              SET status = 'REJECTED', verified_by_user_id = ?, verified_at = ?, rejection_reason = ?, updated_at = ?
              WHERE id = ?;`,
        args: [ownerId, nowIso, input.notes ?? 'Rejected by owner', nowIso, paymentId]
      });
    }

    await tx.execute({
      sql: `INSERT INTO payment_verifications (id, payment_id, owner_id, action, acted_by_user_id, notes)
            VALUES (?, ?, ?, ?, ?, ?);`,
      args: [`pv_${crypto.randomUUID()}`, paymentId, ownerId, input.action, ownerId, input.notes ?? null]
    });

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  return getBillDetail({ userId: ownerId, role: 'OWNER' }, billId);
}

export async function recordDirectOfflinePayment(
  ownerId: string,
  billId: string,
  input: {
    amountPaise: number;
    paymentMethod: 'CASH' | 'DIRECT_UPI' | 'BANK_TRANSFER' | 'OTHER';
    paidAt?: string;
    referenceNumber?: string;
    transactionId?: string;
    notes?: string;
  }
) {
  const db = await getDb();
  const tx = await db.transaction('write');

  try {
    const billRes = await tx.execute({
      sql: 'SELECT tenant_id, tenancy_id FROM bills WHERE id = ? AND owner_id = ? LIMIT 1;',
      args: [billId, ownerId]
    });
    const bill = billRes.rows[0];
    if (!bill) {
      throw new NotFoundError('Bill not found', 'BILL_NOT_FOUND');
    }

    const ledger = await applyConfirmedPaymentToBill(tx, {
      billId,
      ownerId,
      amountPaise: input.amountPaise
    });

    const paymentId = `pay_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    const paidAt = input.paidAt ?? nowIso;

    await tx.execute({
      sql: `INSERT INTO payments
        (id, owner_id, tenant_id, tenancy_id, bill_id, payment_source, payment_method, provider, amount_paise, currency, status, reference_number, transaction_id, paid_at, verified_by_user_id, verified_at, receipt_number)
        VALUES (?, ?, ?, ?, ?, 'OFFLINE_REPORTED', ?, 'OFFLINE', ?, 'INR', 'CONFIRMED', ?, ?, ?, ?, ?, ?);`,
      args: [
        paymentId,
        ownerId,
        String(bill.tenant_id),
        String(bill.tenancy_id),
        billId,
        input.paymentMethod,
        input.amountPaise,
        input.referenceNumber ?? null,
        input.transactionId ?? null,
        paidAt,
        ownerId,
        nowIso,
        ledger.receiptNumber
      ]
    });

    await tx.execute({
      sql: `INSERT INTO payment_verifications (id, payment_id, owner_id, action, acted_by_user_id, notes)
            VALUES (?, ?, ?, 'APPROVED', ?, ?);`,
      args: [`pv_${crypto.randomUUID()}`, paymentId, ownerId, ownerId, input.notes ?? 'Direct owner entry']
    });

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  return getBillDetail({ userId: ownerId, role: 'OWNER' }, billId);
}

export async function generateBillPdfBuffer(
  actor: { userId: string; role: 'OWNER' | 'TENANT' | 'SUPER_ADMIN' },
  billId: string
): Promise<{ filename: string; buffer: Buffer }> {
  const bill = await getBillDetail(actor, billId);
  const buffer = await renderBillPdf({
    billNumber: bill.billNumber,
    status: bill.status,
    propertyName: bill.propertyName,
    unitCode: bill.unitCode,
    ownerName: bill.ownerName,
    tenantName: bill.tenantName,
    billingPeriodStart: bill.billingPeriodStart,
    billingPeriodEnd: bill.billingPeriodEnd,
    dueDate: bill.dueDate,
    totalAmountPaise: bill.totalAmountPaise,
    paidAmountPaise: bill.paidAmountPaise,
    balancePaise: bill.balancePaise,
    items: bill.items
  });

  return { filename: `${bill.billNumber}.pdf`, buffer };
}

export async function generateReceiptPdfBuffer(
  actor: { userId: string; role: 'OWNER' | 'TENANT' | 'SUPER_ADMIN' },
  paymentId: string
): Promise<{ filename: string; buffer: Buffer }> {
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT pay.*, b.bill_number, b.total_amount_paise, b.balance_paise,
                 p.name AS property_name, ru.unit_code,
                 op.full_name AS owner_name, tp.full_name AS tenant_name
          FROM payments pay
          JOIN bills b ON b.id = pay.bill_id
          JOIN properties p ON p.id = b.property_id
          JOIN rental_units ru ON ru.id = b.unit_id
          LEFT JOIN owner_profiles op ON op.user_id = pay.owner_id
          LEFT JOIN tenant_profiles tp ON tp.user_id = pay.tenant_id
          WHERE pay.id = ? LIMIT 1;`,
    args: [paymentId]
  });

  const row = res.rows[0];
  if (!row) {
    throw new NotFoundError('Payment record not found', 'PAYMENT_NOT_FOUND');
  }
  if (actor.role === 'OWNER' && String(row.owner_id) !== actor.userId) {
    throw new NotFoundError('Payment record not found', 'PAYMENT_NOT_FOUND');
  }
  if (actor.role === 'TENANT' && String(row.tenant_id) !== actor.userId) {
    throw new ForbiddenError('You do not have access to this receipt', 'FORBIDDEN');
  }
  if (String(row.status) !== 'CONFIRMED' || !row.receipt_number) {
    throw new ConflictError('Receipt is only available for confirmed payments', undefined, 'RECEIPT_NOT_AVAILABLE');
  }

  const receiptNumber = String(row.receipt_number);
  const buffer = await renderReceiptPdf({
    receiptNumber,
    billNumber: String(row.bill_number),
    propertyName: String(row.property_name),
    unitCode: String(row.unit_code),
    ownerName: row.owner_name ? String(row.owner_name) : 'Property Owner',
    tenantName: row.tenant_name ? String(row.tenant_name) : 'Tenant',
    paymentSource: String(row.payment_source),
    paymentMethod: String(row.payment_method),
    amountPaise: Number(row.amount_paise),
    paidAt: String(row.paid_at),
    referenceNumber: row.reference_number ? String(row.reference_number) : null,
    billTotalPaise: Number(row.total_amount_paise),
    billBalancePaise: Number(row.balance_paise)
  });

  return { filename: `${receiptNumber}.pdf`, buffer };
}
