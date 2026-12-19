import crypto from 'node:crypto';
import type { Transaction } from '@libsql/client';
import { getDb } from '../../config/database.js';
import { recordAuditLog } from '../../services/audit.service.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/appError.js';
import { extractBillingDay } from '../../utils/date.js';
import { buildPaginationMeta } from '../../utils/pagination.js';
import { generateInvitationCode } from '../units/units.service.js';

async function syncWarehouseAreaMetrics(tx: Transaction, propertyId: string): Promise<void> {
  const whRes = await tx.execute({
    sql: 'SELECT total_area FROM warehouse_details WHERE property_id = ? LIMIT 1;',
    args: [propertyId]
  });
  const wh = whRes.rows[0];
  if (!wh) return;

  const totalArea = Number(wh.total_area);
  const activeRes = await tx.execute({
    sql: `SELECT COALESCE(SUM(COALESCE(tr.leased_area_value, ru.area_value, 0)), 0) AS leased_sum
          FROM tenancy_records tr
          JOIN rental_units ru ON ru.id = tr.unit_id
          WHERE tr.property_id = ? AND tr.status IN ('ACTIVE', 'MOVING_OUT');`,
    args: [propertyId]
  });
  const leased = Number(activeRes.rows[0]?.leased_sum ?? 0);
  if (leased > totalArea) {
    throw new ConflictError(
      `Warehouse leased area (${leased}) exceeds total capacity (${totalArea}).`,
      undefined,
      'WAREHOUSE_CAPACITY_EXCEEDED'
    );
  }

  await tx.execute({
    sql: 'UPDATE warehouse_details SET leased_area = ?, available_area = ? WHERE property_id = ?;',
    args: [leased, Math.max(0, totalArea - leased), propertyId]
  });
}

async function assertWarehouseOverlapSafe(
  tx: Transaction,
  params: {
    propertyId: string;
    unitId: string;
    excludeTenancyId?: string;
    startDate: string;
    endDate: string | null;
    areaNeeded: number;
  }
): Promise<void> {
  const whRes = await tx.execute({
    sql: 'SELECT total_area FROM warehouse_details WHERE property_id = ? LIMIT 1;',
    args: [params.propertyId]
  });
  const wh = whRes.rows[0];
  if (!wh) return;

  const totalArea = Number(wh.total_area);
  const overlapRes = await tx.execute({
    sql: `SELECT COALESCE(SUM(COALESCE(tr.leased_area_value, ru.area_value, 0)), 0) AS overlapping_area
          FROM tenancy_records tr
          JOIN rental_units ru ON ru.id = tr.unit_id
          WHERE tr.property_id = ?
            AND tr.status IN ('ACTIVE', 'MOVING_OUT')
            AND (? IS NULL OR tr.id != ?)
            AND (
              ? IS NULL
              OR tr.lease_end_date IS NULL
              OR (tr.lease_start_date <= ? AND tr.lease_end_date >= ?)
            );`,
    args: [
      params.propertyId,
      params.excludeTenancyId ?? null,
      params.excludeTenancyId ?? null,
      params.endDate,
      params.endDate,
      params.startDate
    ]
  });
  const overlappingArea = Number(overlapRes.rows[0]?.overlapping_area ?? 0);

  if (overlappingArea + params.areaNeeded > totalArea) {
    throw new ConflictError(
      `Overlapping warehouse lease area (${overlappingArea + params.areaNeeded}) exceeds total warehouse capacity (${totalArea}).`,
      undefined,
      'WAREHOUSE_OVERLAP_EXCEEDED'
    );
  }
}

export async function listOwnerTenancies(
  ownerId: string,
  filters: {
    page: number;
    limit: number;
    sortBy?: string;
    sortOrder: 'asc' | 'desc';
    propertyId?: string;
    unitId?: string;
    status?: string;
  }
) {
  const db = await getDb();
  const conds = ['tr.owner_id = ?'];
  const args: Array<string | number> = [ownerId];

  if (filters.propertyId) {
    conds.push('tr.property_id = ?');
    args.push(filters.propertyId);
  }
  if (filters.unitId) {
    conds.push('tr.unit_id = ?');
    args.push(filters.unitId);
  }
  if (filters.status) {
    conds.push('tr.status = ?');
    args.push(filters.status);
  }

  const where = conds.join(' AND ');
  const countRes = await db.execute({
    sql: `SELECT COUNT(*) AS total FROM tenancy_records tr WHERE ${where};`,
    args
  });
  const total = Number(countRes.rows[0]?.total ?? 0);
  const offset = (filters.page - 1) * filters.limit;

  const rowsRes = await db.execute({
    sql: `SELECT tr.*, p.name AS property_name, p.category AS property_category,
                 ru.unit_code, tp.full_name AS tenant_name, u.email AS tenant_email, u.phone AS tenant_phone
          FROM tenancy_records tr
          JOIN properties p ON p.id = tr.property_id
          JOIN rental_units ru ON ru.id = tr.unit_id
          JOIN users u ON u.id = tr.tenant_id
          LEFT JOIN tenant_profiles tp ON tp.user_id = tr.tenant_id
          WHERE ${where}
          ORDER BY tr.created_at DESC
          LIMIT ? OFFSET ?;`,
    args: [...args, filters.limit, offset]
  });

  return {
    items: rowsRes.rows.map((r) => ({
      id: String(r.id),
      status: String(r.status),
      propertyId: String(r.property_id),
      propertyName: String(r.property_name),
      propertyCategory: String(r.property_category),
      unitId: String(r.unit_id),
      unitCode: String(r.unit_code),
      tenantId: String(r.tenant_id),
      tenantName: r.tenant_name ? String(r.tenant_name) : null,
      tenantEmail: r.tenant_email ? String(r.tenant_email) : null,
      tenantPhone: r.tenant_phone ? String(r.tenant_phone) : null,
      joiningDate: String(r.joining_date),
      leaseStartDate: String(r.lease_start_date),
      leaseEndDate: r.lease_end_date ? String(r.lease_end_date) : null,
      billingDayOfMonth: Number(r.billing_day_of_month),
      monthlyRentPaise: Number(r.monthly_rent_paise),
      securityDepositPaise: Number(r.security_deposit_paise),
      moveOutDate: r.move_out_date ? String(r.move_out_date) : null,
      createdAt: String(r.created_at)
    })),
    pagination: buildPaginationMeta(filters.page, filters.limit, total)
  };
}

export async function listTenantTenancies(tenantId: string) {
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT tr.*, p.name AS property_name, p.category AS property_category, p.address_line1, p.city, p.state,
                 ru.unit_code, ru.floor_label, op.full_name AS owner_name, op.business_name AS owner_business_name
          FROM tenancy_records tr
          JOIN properties p ON p.id = tr.property_id
          JOIN rental_units ru ON ru.id = tr.unit_id
          LEFT JOIN owner_profiles op ON op.user_id = tr.owner_id
          WHERE tr.tenant_id = ?
          ORDER BY tr.created_at DESC;`,
    args: [tenantId]
  });

  return res.rows.map((r) => ({
    id: String(r.id),
    status: String(r.status),
    property: {
      id: String(r.property_id),
      name: String(r.property_name),
      category: String(r.property_category),
      addressLine1: String(r.address_line1),
      city: String(r.city),
      state: String(r.state)
    },
    unit: {
      id: String(r.unit_id),
      unitCode: String(r.unit_code),
      floorLabel: r.floor_label ? String(r.floor_label) : null
    },
    ownerName: r.owner_name ? String(r.owner_name) : null,
    ownerBusinessName: r.owner_business_name ? String(r.owner_business_name) : null,
    joiningDate: String(r.joining_date),
    leaseStartDate: String(r.lease_start_date),
    leaseEndDate: r.lease_end_date ? String(r.lease_end_date) : null,
    billingDayOfMonth: Number(r.billing_day_of_month),
    monthlyRentPaise: Number(r.monthly_rent_paise),
    maintenanceChargePaise: Number(r.maintenance_charge_paise),
    electricityRatePaise: Number(r.electricity_rate_paise),
    securityDepositPaise: Number(r.security_deposit_paise),
    moveOutDate: r.move_out_date ? String(r.move_out_date) : null
  }));
}

export async function getTenancyDetail(
  actor: { userId: string; role: 'OWNER' | 'TENANT' | 'SUPER_ADMIN' },
  tenancyId: string
) {
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT tr.*, p.name AS property_name, p.category AS property_category, p.address_line1, p.city, p.state,
                 ru.unit_code, ru.floor_label, ru.area_value AS unit_area_value, ru.area_unit AS unit_area_unit,
                 tp.full_name AS tenant_name, tp.occupation, tp.emergency_contact_name, tp.emergency_contact_phone,
                 tu.email AS tenant_email, tu.phone AS tenant_phone,
                 op.full_name AS owner_name, op.business_name AS owner_business_name
          FROM tenancy_records tr
          JOIN properties p ON p.id = tr.property_id
          JOIN rental_units ru ON ru.id = tr.unit_id
          JOIN users tu ON tu.id = tr.tenant_id
          LEFT JOIN tenant_profiles tp ON tp.user_id = tr.tenant_id
          LEFT JOIN owner_profiles op ON op.user_id = tr.owner_id
          WHERE tr.id = ?
          LIMIT 1;`,
    args: [tenancyId]
  });

  const row = res.rows[0];
  if (!row) {
    throw new NotFoundError('Tenancy record not found', 'TENANCY_NOT_FOUND');
  }

  if (actor.role === 'OWNER' && String(row.owner_id) !== actor.userId) {
    throw new NotFoundError('Tenancy record not found', 'TENANCY_NOT_FOUND');
  }
  if (actor.role === 'TENANT' && String(row.tenant_id) !== actor.userId) {
    throw new ForbiddenError('You do not have access to this tenancy record', 'FORBIDDEN');
  }

  const [leaseRes, depRes, billsRes, paymentsRes, moveOutRes, revRes] = await Promise.all([
    db.execute({
      sql: 'SELECT * FROM lease_agreements WHERE tenancy_id = ? ORDER BY created_at DESC LIMIT 1;',
      args: [tenancyId]
    }),
    db.execute({
      sql: 'SELECT * FROM security_deposits WHERE tenancy_id = ? LIMIT 1;',
      args: [tenancyId]
    }),
    db.execute({
      sql: `SELECT id, bill_number, due_date, total_amount_paise, paid_amount_paise, balance_paise, status
            FROM bills WHERE tenancy_id = ? ORDER BY due_date DESC LIMIT 12;`,
      args: [tenancyId]
    }),
    db.execute({
      sql: `SELECT id, amount_paise, payment_method, payment_source, status, paid_at, receipt_number
            FROM payments WHERE tenancy_id = ? ORDER BY paid_at DESC LIMIT 12;`,
      args: [tenancyId]
    }),
    db.execute({
      sql: 'SELECT * FROM move_out_inspections WHERE tenancy_id = ? LIMIT 1;',
      args: [tenancyId]
    }),
    db.execute({
      sql: 'SELECT * FROM rent_revisions WHERE tenancy_id = ? ORDER BY effective_date DESC;',
      args: [tenancyId]
    })
  ]);

  const lease = leaseRes.rows[0];
  const deposit = depRes.rows[0];
  const moveOut = moveOutRes.rows[0];

  return {
    id: String(row.id),
    status: String(row.status),
    joiningDate: String(row.joining_date),
    leaseStartDate: String(row.lease_start_date),
    leaseEndDate: row.lease_end_date ? String(row.lease_end_date) : null,
    billingCycle: String(row.billing_cycle),
    billingDayOfMonth: Number(row.billing_day_of_month),
    monthlyRentPaise: Number(row.monthly_rent_paise),
    maintenanceChargePaise: Number(row.maintenance_charge_paise),
    electricityRatePaise: Number(row.electricity_rate_paise),
    securityDepositPaise: Number(row.security_deposit_paise),
    occupantsCount: Number(row.occupants_count),
    prorationEnabled: Number(row.proration_enabled) === 1,
    currency: String(row.currency),
    approvedAt: row.approved_at ? String(row.approved_at) : null,
    moveOutDate: row.move_out_date ? String(row.move_out_date) : null,
    closedAt: row.closed_at ? String(row.closed_at) : null,
    property: {
      id: String(row.property_id),
      name: String(row.property_name),
      category: String(row.property_category),
      addressLine1: String(row.address_line1),
      city: String(row.city),
      state: String(row.state)
    },
    unit: {
      id: String(row.unit_id),
      unitCode: String(row.unit_code),
      floorLabel: row.floor_label ? String(row.floor_label) : null,
      areaValue: row.unit_area_value !== null ? Number(row.unit_area_value) : null,
      areaUnit: row.unit_area_unit ? String(row.unit_area_unit) : null
    },
    tenant: {
      id: String(row.tenant_id),
      fullName: row.tenant_name ? String(row.tenant_name) : null,
      email: row.tenant_email ? String(row.tenant_email) : null,
      phone: row.tenant_phone ? String(row.tenant_phone) : null,
      occupation: row.occupation ? String(row.occupation) : null,
      emergencyContactName: row.emergency_contact_name ? String(row.emergency_contact_name) : null,
      emergencyContactPhone: row.emergency_contact_phone ? String(row.emergency_contact_phone) : null
    },
    owner: {
      id: String(row.owner_id),
      fullName: row.owner_name ? String(row.owner_name) : null,
      businessName: row.owner_business_name ? String(row.owner_business_name) : null
    },
    leaseAgreement: lease
      ? {
          id: String(lease.id),
          agreementNumber: String(lease.agreement_number),
          startDate: String(lease.start_date),
          endDate: lease.end_date ? String(lease.end_date) : null,
          status: String(lease.status),
          termsSummary: lease.terms_summary ? String(lease.terms_summary) : null
        }
      : null,
    deposit: deposit
      ? {
          id: String(deposit.id),
          expectedAmountPaise: Number(deposit.expected_amount_paise),
          heldAmountPaise: Number(deposit.held_amount_paise),
          deductedAmountPaise: Number(deposit.deducted_amount_paise),
          refundedAmountPaise: Number(deposit.refunded_amount_paise),
          status: String(deposit.status)
        }
      : null,
    moveOutSettlement: moveOut
      ? {
          moveOutDate: String(moveOut.move_out_date),
          finalMeterReading: moveOut.final_meter_reading !== null ? Number(moveOut.final_meter_reading) : null,
          pendingRentPaise: Number(moveOut.pending_rent_paise),
          extraChargesPaise: Number(moveOut.extra_charges_paise),
          damageChargesPaise: Number(moveOut.damage_charges_paise),
          depositDeductionPaise: Number(moveOut.deposit_deduction_paise),
          depositRefundPaise: Number(moveOut.deposit_refund_paise),
          finalSettlementPaise: Number(moveOut.final_settlement_paise),
          settlementNotes: moveOut.settlement_notes ? String(moveOut.settlement_notes) : null
        }
      : null,
    rentRevisions: revRes.rows.map((rv) => ({
      id: String(rv.id),
      previousRentPaise: Number(rv.previous_rent_paise),
      newRentPaise: Number(rv.new_rent_paise),
      effectiveDate: String(rv.effective_date),
      reason: rv.reason ? String(rv.reason) : null
    })),
    bills: billsRes.rows.map((b) => ({
      id: String(b.id),
      billNumber: String(b.bill_number),
      dueDate: String(b.due_date),
      totalAmountPaise: Number(b.total_amount_paise),
      paidAmountPaise: Number(b.paid_amount_paise),
      balancePaise: Number(b.balance_paise),
      status: String(b.status)
    })),
    payments: paymentsRes.rows.map((p) => ({
      id: String(p.id),
      amountPaise: Number(p.amount_paise),
      paymentMethod: String(p.payment_method),
      paymentSource: String(p.payment_source),
      status: String(p.status),
      paidAt: String(p.paid_at),
      receiptNumber: p.receipt_number ? String(p.receipt_number) : null
    }))
  };
}

export async function approveTenancyRequest(
  ownerId: string,
  tenancyId: string,
  input: {
    monthlyRentPaise?: number;
    securityDepositPaise?: number;
    leaseEndDate?: string;
    billingDayOfMonth?: number;
    prorationEnabled?: boolean;
    termsSummary?: string;
    initialMeterReading?: number;
    inspectionNotes?: string;
  }
) {
  const db = await getDb();
  const tx = await db.transaction('write');

  try {
    const tenRes = await tx.execute({
      sql: `SELECT tr.*, p.category AS property_category, ru.area_value AS unit_area_value
            FROM tenancy_records tr
            JOIN properties p ON p.id = tr.property_id
            JOIN rental_units ru ON ru.id = tr.unit_id
            WHERE tr.id = ? AND tr.owner_id = ?
            LIMIT 1;`,
      args: [tenancyId, ownerId]
    });

    const ten = tenRes.rows[0];
    if (!ten) {
      throw new NotFoundError('Tenancy request not found', 'TENANCY_NOT_FOUND');
    }
    if (String(ten.status) !== 'PENDING_APPROVAL') {
      throw new ConflictError(`Tenancy is already ${ten.status}`, undefined, 'INVALID_TENANCY_STATE');
    }

    const unitId = String(ten.unit_id);
    const propertyId = String(ten.property_id);
    const tenantId = String(ten.tenant_id);
    const leaseStart = String(ten.lease_start_date);
    const leaseEnd = input.leaseEndDate ?? (ten.lease_end_date ? String(ten.lease_end_date) : null);

    if (leaseEnd && leaseEnd < leaseStart) {
      throw new BadRequestError('leaseEndDate cannot precede leaseStartDate', undefined, 'INVALID_LEASE_DATES');
    }

    const conflictActive = await tx.execute({
      sql: `SELECT id FROM tenancy_records WHERE unit_id = ? AND status IN ('ACTIVE', 'MOVING_OUT') LIMIT 1;`,
      args: [unitId]
    });
    if (conflictActive.rows.length > 0) {
      throw new ConflictError('Unit already has an active tenancy', undefined, 'UNIT_ALREADY_OCCUPIED');
    }

    if (String(ten.property_category) === 'WAREHOUSE') {
      const areaNeeded = Number(ten.leased_area_value ?? ten.unit_area_value ?? 0);
      await assertWarehouseOverlapSafe(tx, {
        propertyId,
        unitId,
        excludeTenancyId: tenancyId,
        startDate: leaseStart,
        endDate: leaseEnd,
        areaNeeded
      });
    }

    const nowIso = new Date().toISOString();
    const monthlyRent = input.monthlyRentPaise ?? Number(ten.monthly_rent_paise);
    const depositAmount = input.securityDepositPaise ?? Number(ten.security_deposit_paise);
    const billingDay = input.billingDayOfMonth ?? Number(ten.billing_day_of_month);

    await tx.execute({
      sql: `UPDATE tenancy_records
            SET status = 'ACTIVE',
                monthly_rent_paise = ?,
                security_deposit_paise = ?,
                lease_end_date = ?,
                billing_day_of_month = ?,
                proration_enabled = COALESCE(?, proration_enabled),
                approved_at = ?,
                updated_at = ?
            WHERE id = ? AND owner_id = ?;`,
      args: [
        monthlyRent,
        depositAmount,
        leaseEnd,
        billingDay,
        input.prorationEnabled !== undefined ? (input.prorationEnabled ? 1 : 0) : null,
        nowIso,
        nowIso,
        tenancyId,
        ownerId
      ]
    });

    await tx.execute({
      sql: `UPDATE rental_units SET occupancy_status = 'OCCUPIED', updated_at = ? WHERE id = ? AND owner_id = ?;`,
      args: [nowIso, unitId, ownerId]
    });

    if (ten.invitation_id) {
      await tx.execute({
        sql: `UPDATE invitations SET status = 'ACCEPTED', updated_at = ? WHERE id = ?;`,
        args: [nowIso, String(ten.invitation_id)]
      });
    }

    // Create Security Deposit liability record (starts PENDING until received)
    await tx.execute({
      sql: `INSERT INTO security_deposits (id, owner_id, tenant_id, tenancy_id, expected_amount_paise, held_amount_paise, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, 0, 'PENDING', ?, ?);`,
      args: [`dep_${crypto.randomUUID()}`, ownerId, tenantId, tenancyId, depositAmount, nowIso, nowIso]
    });

    // Create Lease Agreement
    const agreementNo = `AGR-${new Date().getUTCFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    await tx.execute({
      sql: `INSERT INTO lease_agreements (id, owner_id, tenant_id, tenancy_id, agreement_number, start_date, end_date, monthly_rent_paise, security_deposit_paise, terms_summary, status, signed_by_owner_at, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?);`,
      args: [
        `agr_${crypto.randomUUID()}`,
        ownerId,
        tenantId,
        tenancyId,
        agreementNo,
        leaseStart,
        leaseEnd,
        monthlyRent,
        depositAmount,
        input.termsSummary ?? null,
        nowIso,
        nowIso,
        nowIso
      ]
    });

    if (input.initialMeterReading !== undefined || input.inspectionNotes !== undefined) {
      await tx.execute({
        sql: `INSERT INTO move_in_inspections (id, tenancy_id, owner_id, inspection_date, initial_meter_reading, notes)
              VALUES (?, ?, ?, ?, ?, ?);`,
        args: [
          `mii_${crypto.randomUUID()}`,
          tenancyId,
          ownerId,
          String(ten.joining_date),
          input.initialMeterReading ?? null,
          input.inspectionNotes ?? null
        ]
      });
    }

    if (String(ten.property_category) === 'WAREHOUSE') {
      await syncWarehouseAreaMetrics(tx, propertyId);
    }

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  await recordAuditLog({
    actorUserId: ownerId,
    actorRole: 'OWNER',
    ownerScopeId: ownerId,
    action: 'TENANCY_APPROVED',
    entityType: 'tenancy',
    entityId: tenancyId
  });

  return getTenancyDetail({ userId: ownerId, role: 'OWNER' }, tenancyId);
}

export async function rejectTenancyRequest(ownerId: string, tenancyId: string, reason: string) {
  const db = await getDb();
  const tx = await db.transaction('write');

  try {
    const tenRes = await tx.execute({
      sql: `SELECT id, unit_id, property_id, invitation_id, status FROM tenancy_records WHERE id = ? AND owner_id = ? LIMIT 1;`,
      args: [tenancyId, ownerId]
    });
    const ten = tenRes.rows[0];
    if (!ten) {
      throw new NotFoundError('Tenancy request not found', 'TENANCY_NOT_FOUND');
    }
    if (String(ten.status) !== 'PENDING_APPROVAL') {
      throw new ConflictError(`Cannot reject tenancy with status ${ten.status}`, undefined, 'INVALID_TENANCY_STATE');
    }

    const nowIso = new Date().toISOString();
    await tx.execute({
      sql: `UPDATE tenancy_records SET status = 'REJECTED', rejection_reason = ?, updated_at = ? WHERE id = ?;`,
      args: [reason, nowIso, tenancyId]
    });

    if (ten.invitation_id) {
      await tx.execute({
        sql: `UPDATE invitations SET status = 'REVOKED', updated_at = ? WHERE id = ?;`,
        args: [nowIso, String(ten.invitation_id)]
      });
    }

    // Issue a fresh ACTIVE invitation code for the still-vacant unit
    await tx.execute({
      sql: `INSERT INTO invitations (id, owner_id, property_id, unit_id, invitation_code, status, rotated_from_id, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?);`,
      args: [
        `inv_${crypto.randomUUID()}`,
        ownerId,
        String(ten.property_id),
        String(ten.unit_id),
        generateInvitationCode(),
        ten.invitation_id ? String(ten.invitation_id) : null,
        nowIso,
        nowIso
      ]
    });

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  return getTenancyDetail({ userId: ownerId, role: 'OWNER' }, tenancyId);
}

export async function assignDirectTenancy(
  ownerId: string,
  input: {
    unitId: string;
    tenantId: string;
    joiningDate: string;
    leaseEndDate?: string;
    monthlyRentPaise?: number;
    securityDepositPaise?: number;
    maintenanceChargePaise?: number;
    electricityRatePaise?: number;
    occupantsCount: number;
    prorationEnabled: boolean;
    termsSummary?: string;
  }
) {
  if (input.leaseEndDate && input.leaseEndDate < input.joiningDate) {
    throw new BadRequestError('leaseEndDate cannot precede joiningDate', undefined, 'INVALID_LEASE_DATES');
  }

  const db = await getDb();
  const tx = await db.transaction('write');
  const tenancyId = `ten_${crypto.randomUUID()}`;

  try {
    const unitRes = await tx.execute({
      sql: `SELECT ru.*, p.category AS property_category
            FROM rental_units ru
            JOIN properties p ON p.id = ru.property_id
            WHERE ru.id = ? AND ru.owner_id = ? LIMIT 1;`,
      args: [input.unitId, ownerId]
    });
    const unit = unitRes.rows[0];
    if (!unit) {
      throw new NotFoundError('Rental unit not found', 'UNIT_NOT_FOUND');
    }
    if (String(unit.occupancy_status) === 'ARCHIVED') {
      throw new BadRequestError('Cannot assign a tenant to an archived unit', undefined, 'UNIT_ARCHIVED');
    }

    const tenantRes = await tx.execute({
      sql: `SELECT id FROM users WHERE id = ? AND role = 'TENANT' AND status = 'ACTIVE' LIMIT 1;`,
      args: [input.tenantId]
    });
    if (tenantRes.rows.length === 0) {
      throw new NotFoundError('Active tenant user not found', 'TENANT_NOT_FOUND');
    }

    const activeTenRes = await tx.execute({
      sql: `SELECT id FROM tenancy_records WHERE unit_id = ? AND status IN ('ACTIVE', 'MOVING_OUT') LIMIT 1;`,
      args: [input.unitId]
    });
    if (activeTenRes.rows.length > 0) {
      throw new ConflictError('Unit already has an active tenancy', undefined, 'UNIT_ALREADY_OCCUPIED');
    }

    const propertyId = String(unit.property_id);
    if (String(unit.property_category) === 'WAREHOUSE') {
      await assertWarehouseOverlapSafe(tx, {
        propertyId,
        unitId: input.unitId,
        startDate: input.joiningDate,
        endDate: input.leaseEndDate ?? null,
        areaNeeded: Number(unit.area_value ?? 0)
      });
    }

    const nowIso = new Date().toISOString();
    const monthlyRent = input.monthlyRentPaise ?? Number(unit.monthly_rent_paise);
    const depositAmount = input.securityDepositPaise ?? Number(unit.security_deposit_paise);
    const maint = input.maintenanceChargePaise ?? Number(unit.maintenance_charge_paise);
    const elec = input.electricityRatePaise ?? Number(unit.electricity_rate_paise);
    const billingDay = extractBillingDay(input.joiningDate);

    await tx.execute({
      sql: `INSERT INTO tenancy_records
        (id, owner_id, tenant_id, property_id, unit_id, status, joining_date, lease_start_date, lease_end_date, billing_cycle, billing_day_of_month, monthly_rent_paise, maintenance_charge_paise, electricity_rate_paise, security_deposit_paise, leased_area_value, area_unit, occupants_count, proration_enabled, approved_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, 'MONTHLY', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      args: [
        tenancyId,
        ownerId,
        input.tenantId,
        propertyId,
        input.unitId,
        input.joiningDate,
        input.joiningDate,
        input.leaseEndDate ?? null,
        billingDay,
        monthlyRent,
        maint,
        elec,
        depositAmount,
        unit.area_value !== null ? Number(unit.area_value) : null,
        unit.area_unit ? String(unit.area_unit) : null,
        input.occupantsCount,
        input.prorationEnabled ? 1 : 0,
        nowIso,
        nowIso,
        nowIso
      ]
    });

    await tx.execute({
      sql: `UPDATE rental_units SET occupancy_status = 'OCCUPIED', updated_at = ? WHERE id = ?;`,
      args: [nowIso, input.unitId]
    });

    await tx.execute({
      sql: `UPDATE invitations SET status = 'REVOKED', updated_at = ? WHERE unit_id = ? AND status = 'ACTIVE';`,
      args: [nowIso, input.unitId]
    });

    await tx.execute({
      sql: `INSERT INTO security_deposits (id, owner_id, tenant_id, tenancy_id, expected_amount_paise, held_amount_paise, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, 0, 'PENDING', ?, ?);`,
      args: [`dep_${crypto.randomUUID()}`, ownerId, input.tenantId, tenancyId, depositAmount, nowIso, nowIso]
    });

    const agreementNo = `AGR-${new Date().getUTCFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
    await tx.execute({
      sql: `INSERT INTO lease_agreements (id, owner_id, tenant_id, tenancy_id, agreement_number, start_date, end_date, monthly_rent_paise, security_deposit_paise, terms_summary, status, signed_by_owner_at, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?);`,
      args: [
        `agr_${crypto.randomUUID()}`,
        ownerId,
        input.tenantId,
        tenancyId,
        agreementNo,
        input.joiningDate,
        input.leaseEndDate ?? null,
        monthlyRent,
        depositAmount,
        input.termsSummary ?? null,
        nowIso,
        nowIso,
        nowIso
      ]
    });

    if (String(unit.property_category) === 'WAREHOUSE') {
      await syncWarehouseAreaMetrics(tx, propertyId);
    }

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  return getTenancyDetail({ userId: ownerId, role: 'OWNER' }, tenancyId);
}

export async function createRentRevision(
  ownerId: string,
  tenancyId: string,
  input: {
    newMonthlyRentPaise: number;
    effectiveDate: string;
    billingDayOfMonth?: number;
    reason?: string;
  }
) {
  const db = await getDb();
  const tx = await db.transaction('write');

  try {
    const tenRes = await tx.execute({
      sql: `SELECT id, monthly_rent_paise, status FROM tenancy_records WHERE id = ? AND owner_id = ? LIMIT 1;`,
      args: [tenancyId, ownerId]
    });
    const ten = tenRes.rows[0];
    if (!ten) {
      throw new NotFoundError('Tenancy record not found', 'TENANCY_NOT_FOUND');
    }
    if (String(ten.status) !== 'ACTIVE') {
      throw new ConflictError('Rent revisions apply only to ACTIVE tenancies', undefined, 'INVALID_TENANCY_STATE');
    }

    const nowIso = new Date().toISOString();
    await tx.execute({
      sql: `INSERT INTO rent_revisions (id, tenancy_id, owner_id, previous_rent_paise, new_rent_paise, effective_date, reason, created_by_user_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
      args: [
        `rev_${crypto.randomUUID()}`,
        tenancyId,
        ownerId,
        Number(ten.monthly_rent_paise),
        input.newMonthlyRentPaise,
        input.effectiveDate,
        input.reason ?? null,
        ownerId
      ]
    });

    await tx.execute({
      sql: `UPDATE tenancy_records
            SET monthly_rent_paise = ?, billing_day_of_month = COALESCE(?, billing_day_of_month), updated_at = ?
            WHERE id = ?;`,
      args: [input.newMonthlyRentPaise, input.billingDayOfMonth ?? null, nowIso, tenancyId]
    });

    await tx.execute({
      sql: `UPDATE lease_agreements SET monthly_rent_paise = ?, updated_at = ? WHERE tenancy_id = ? AND status = 'ACTIVE';`,
      args: [input.newMonthlyRentPaise, nowIso, tenancyId]
    });

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  return getTenancyDetail({ userId: ownerId, role: 'OWNER' }, tenancyId);
}

export async function renewTenancyLease(
  ownerId: string,
  tenancyId: string,
  input: {
    newEndDate: string;
    newMonthlyRentPaise: number;
    renewalNotes?: string;
  }
) {
  const db = await getDb();
  const tx = await db.transaction('write');

  try {
    const res = await tx.execute({
      sql: `SELECT tr.id, tr.status, tr.lease_start_date, la.id AS lease_id, la.end_date AS prev_end_date
            FROM tenancy_records tr
            JOIN lease_agreements la ON la.tenancy_id = tr.id
            WHERE tr.id = ? AND tr.owner_id = ?
            ORDER BY la.created_at DESC LIMIT 1;`,
      args: [tenancyId, ownerId]
    });
    const row = res.rows[0];
    if (!row) {
      throw new NotFoundError('Active lease agreement not found for tenancy', 'LEASE_NOT_FOUND');
    }
    if (String(row.status) !== 'ACTIVE') {
      throw new ConflictError('Only ACTIVE tenancies can be renewed', undefined, 'INVALID_TENANCY_STATE');
    }
    if (input.newEndDate <= String(row.lease_start_date)) {
      throw new BadRequestError('newEndDate must be after lease_start_date', undefined, 'INVALID_LEASE_DATES');
    }

    const nowIso = new Date().toISOString();
    await tx.execute({
      sql: `INSERT INTO lease_renewals (id, lease_agreement_id, owner_id, previous_end_date, new_end_date, new_monthly_rent_paise, renewal_notes, approved_by_user_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?);`,
      args: [
        `ren_${crypto.randomUUID()}`,
        String(row.lease_id),
        ownerId,
        row.prev_end_date ? String(row.prev_end_date) : null,
        input.newEndDate,
        input.newMonthlyRentPaise,
        input.renewalNotes ?? null,
        ownerId
      ]
    });

    await tx.execute({
      sql: `UPDATE lease_agreements SET end_date = ?, monthly_rent_paise = ?, status = 'ACTIVE', updated_at = ? WHERE id = ?;`,
      args: [input.newEndDate, input.newMonthlyRentPaise, nowIso, String(row.lease_id)]
    });

    await tx.execute({
      sql: `UPDATE tenancy_records SET lease_end_date = ?, monthly_rent_paise = ?, updated_at = ? WHERE id = ?;`,
      args: [input.newEndDate, input.newMonthlyRentPaise, nowIso, tenancyId]
    });

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  return getTenancyDetail({ userId: ownerId, role: 'OWNER' }, tenancyId);
}

export async function processMoveOut(
  ownerId: string,
  tenancyId: string,
  input: {
    moveOutDate: string;
    finalMeterReading?: number;
    pendingRentPaise: number;
    extraChargesPaise: number;
    damageChargesPaise: number;
    depositDeductionPaise?: number;
    settlementNotes?: string;
  }
) {
  const db = await getDb();
  const tx = await db.transaction('write');

  try {
    const tenRes = await tx.execute({
      sql: `SELECT tr.*, p.category AS property_category
            FROM tenancy_records tr
            JOIN properties p ON p.id = tr.property_id
            WHERE tr.id = ? AND tr.owner_id = ? LIMIT 1;`,
      args: [tenancyId, ownerId]
    });
    const ten = tenRes.rows[0];
    if (!ten) {
      throw new NotFoundError('Tenancy record not found', 'TENANCY_NOT_FOUND');
    }
    if (String(ten.status) !== 'ACTIVE' && String(ten.status) !== 'MOVING_OUT') {
      throw new ConflictError(`Tenancy with status ${ten.status} cannot be moved out`, undefined, 'INVALID_TENANCY_STATE');
    }
    if (input.moveOutDate < String(ten.joining_date)) {
      throw new BadRequestError('moveOutDate cannot precede joining_date', undefined, 'INVALID_MOVEOUT_DATE');
    }

    const depRes = await tx.execute({
      sql: 'SELECT id, held_amount_paise FROM security_deposits WHERE tenancy_id = ? LIMIT 1;',
      args: [tenancyId]
    });
    const deposit = depRes.rows[0];
    const heldPaise = deposit ? Number(deposit.held_amount_paise) : 0;

    const totalDuesPaise = input.pendingRentPaise + input.extraChargesPaise + input.damageChargesPaise;
    const requestedDeduction = input.depositDeductionPaise ?? totalDuesPaise;
    const appliedDeductionPaise = Math.min(heldPaise, requestedDeduction);
    const depositRefundPaise = Math.max(0, heldPaise - appliedDeductionPaise);
    const netOwedByTenantPaise = Math.max(0, totalDuesPaise - appliedDeductionPaise);
    // Positive = refund to tenant, negative = balance owed by tenant
    const finalSettlementPaise = depositRefundPaise - netOwedByTenantPaise;

    const nowIso = new Date().toISOString();

    await tx.execute({
      sql: `INSERT INTO move_out_inspections
        (id, tenancy_id, owner_id, move_out_date, final_meter_reading, pending_rent_paise, extra_charges_paise, damage_charges_paise, deposit_deduction_paise, deposit_refund_paise, final_settlement_paise, settlement_notes, finalized_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      args: [
        `moi_${crypto.randomUUID()}`,
        tenancyId,
        ownerId,
        input.moveOutDate,
        input.finalMeterReading ?? null,
        input.pendingRentPaise,
        input.extraChargesPaise,
        input.damageChargesPaise,
        appliedDeductionPaise,
        depositRefundPaise,
        finalSettlementPaise,
        input.settlementNotes ?? null,
        nowIso
      ]
    });

    if (deposit) {
      const depositId = String(deposit.id);
      if (appliedDeductionPaise > 0) {
        await tx.execute({
          sql: `INSERT INTO deposit_transactions
            (id, deposit_id, owner_id, tenancy_id, transaction_type, amount_paise, description, approved_by_user_id, approved_at)
            VALUES (?, ?, ?, ?, 'DEDUCTION', ?, 'Final move-out dues & damage deduction', ?, ?);`,
          args: [`deptx_${crypto.randomUUID()}`, depositId, ownerId, tenancyId, appliedDeductionPaise, ownerId, nowIso]
        });
      }
      if (depositRefundPaise > 0) {
        await tx.execute({
          sql: `INSERT INTO deposit_transactions
            (id, deposit_id, owner_id, tenancy_id, transaction_type, amount_paise, description, approved_by_user_id, approved_at)
            VALUES (?, ?, ?, ?, 'REFUND', ?, 'Security deposit refund on move-out', ?, ?);`,
          args: [`deptx_${crypto.randomUUID()}`, depositId, ownerId, tenancyId, depositRefundPaise, ownerId, nowIso]
        });
      }

      await tx.execute({
        sql: `UPDATE security_deposits
              SET deducted_amount_paise = ?,
                  refunded_amount_paise = ?,
                  status = 'SETTLED',
                  settled_at = ?,
                  updated_at = ?
              WHERE id = ?;`,
        args: [appliedDeductionPaise, depositRefundPaise, nowIso, nowIso, depositId]
      });
    }

    // Close tenancy without overwriting/deleting any historical records
    await tx.execute({
      sql: `UPDATE tenancy_records
            SET status = 'CLOSED', move_out_date = ?, closed_at = ?, updated_at = ?
            WHERE id = ?;`,
      args: [input.moveOutDate, nowIso, nowIso, tenancyId]
    });

    await tx.execute({
      sql: `UPDATE lease_agreements SET status = 'TERMINATED', updated_at = ? WHERE tenancy_id = ? AND status = 'ACTIVE';`,
      args: [nowIso, tenancyId]
    });

    const unitId = String(ten.unit_id);
    const propertyId = String(ten.property_id);

    await tx.execute({
      sql: `UPDATE rental_units SET occupancy_status = 'VACANT', updated_at = ? WHERE id = ?;`,
      args: [nowIso, unitId]
    });

    if (String(ten.property_category) === 'WAREHOUSE') {
      await syncWarehouseAreaMetrics(tx, propertyId);
    }

    // Rotate a fresh ACTIVE invitation code so the unit can accept a new tenant cleanly
    await tx.execute({
      sql: `UPDATE invitations SET status = 'REVOKED', updated_at = ? WHERE unit_id = ? AND status = 'ACTIVE';`,
      args: [nowIso, unitId]
    });
    await tx.execute({
      sql: `INSERT INTO invitations (id, owner_id, property_id, unit_id, invitation_code, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?);`,
      args: [`inv_${crypto.randomUUID()}`, ownerId, propertyId, unitId, generateInvitationCode(), nowIso, nowIso]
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
    action: 'TENANCY_MOVEOUT_SETTLED',
    entityType: 'tenancy',
    entityId: tenancyId,
    metadata: { moveOutDate: input.moveOutDate }
  });

  return getTenancyDetail({ userId: ownerId, role: 'OWNER' }, tenancyId);
}
