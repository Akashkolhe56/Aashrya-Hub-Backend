import crypto from 'node:crypto';
import { getDb } from '../../config/database.js';
import { recordAuditLog } from '../../services/audit.service.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/appError.js';
import { extractBillingDay } from '../../utils/date.js';
import { generateInvitationCode } from '../units/units.service.js';

function safeJsonArray(raw: unknown): string[] {
  if (typeof raw !== 'string') return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(String) : [];
  } catch {
    return [];
  }
}

export async function listOwnerInvitations(
  ownerId: string,
  filters: { propertyId?: string; unitId?: string; status?: string }
) {
  const db = await getDb();
  const conds = ['i.owner_id = ?'];
  const args: string[] = [ownerId];

  if (filters.propertyId) {
    conds.push('i.property_id = ?');
    args.push(filters.propertyId);
  }
  if (filters.unitId) {
    conds.push('i.unit_id = ?');
    args.push(filters.unitId);
  }
  if (filters.status) {
    conds.push('i.status = ?');
    args.push(filters.status);
  }

  const res = await db.execute({
    sql: `SELECT i.*, p.name AS property_name, p.category AS property_category, ru.unit_code
          FROM invitations i
          JOIN properties p ON p.id = i.property_id
          JOIN rental_units ru ON ru.id = i.unit_id
          WHERE ${conds.join(' AND ')}
          ORDER BY i.created_at DESC;`,
    args
  });

  return res.rows.map((r) => ({
    id: String(r.id),
    propertyId: String(r.property_id),
    propertyName: String(r.property_name),
    propertyCategory: String(r.property_category),
    unitId: String(r.unit_id),
    unitCode: String(r.unit_code),
    invitationCode: String(r.invitation_code),
    status: String(r.status),
    proposedTenantId: r.proposed_tenant_id ? String(r.proposed_tenant_id) : null,
    customRentPaise: r.custom_rent_paise !== null ? Number(r.custom_rent_paise) : null,
    customDepositPaise: r.custom_deposit_paise !== null ? Number(r.custom_deposit_paise) : null,
    joiningDate: r.joining_date ? String(r.joining_date) : null,
    expiresAt: r.expires_at ? String(r.expires_at) : null,
    createdAt: String(r.created_at)
  }));
}

export async function rotateUnitInvitation(
  ownerId: string,
  input: {
    unitId: string;
    customRentPaise?: number;
    customDepositPaise?: number;
    joiningDate?: string;
    notes?: string;
    expiresAt?: string;
  }
) {
  const db = await getDb();
  const unitRes = await db.execute({
    sql: `SELECT id, property_id, occupancy_status FROM rental_units WHERE id = ? AND owner_id = ? LIMIT 1;`,
    args: [input.unitId, ownerId]
  });
  const unit = unitRes.rows[0];
  if (!unit) {
    throw new NotFoundError('Rental unit not found', 'UNIT_NOT_FOUND');
  }
  if (String(unit.occupancy_status) === 'ARCHIVED') {
    throw new BadRequestError('Cannot create invitation for an archived unit', undefined, 'UNIT_ARCHIVED');
  }

  const prevRes = await db.execute({
    sql: `SELECT id FROM invitations WHERE unit_id = ? AND owner_id = ? AND status = 'ACTIVE' ORDER BY created_at DESC LIMIT 1;`,
    args: [input.unitId, ownerId]
  });
  const prevId = prevRes.rows[0]?.id ? String(prevRes.rows[0].id) : null;

  const newId = `inv_${crypto.randomUUID()}`;
  const newCode = generateInvitationCode();
  const nowIso = new Date().toISOString();

  const tx = await db.transaction('write');
  try {
    await tx.execute({
      sql: `UPDATE invitations SET status = 'REVOKED', updated_at = ? WHERE unit_id = ? AND owner_id = ? AND status = 'ACTIVE';`,
      args: [nowIso, input.unitId, ownerId]
    });

    await tx.execute({
      sql: `INSERT INTO invitations
        (id, owner_id, property_id, unit_id, invitation_code, status, custom_rent_paise, custom_deposit_paise, joining_date, notes, expires_at, rotated_from_id, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?, ?, ?, ?, ?, ?, ?);`,
      args: [
        newId,
        ownerId,
        String(unit.property_id),
        input.unitId,
        newCode,
        input.customRentPaise ?? null,
        input.customDepositPaise ?? null,
        input.joiningDate ?? null,
        input.notes ?? null,
        input.expiresAt ?? null,
        prevId,
        nowIso,
        nowIso
      ]
    });

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  return {
    id: newId,
    unitId: input.unitId,
    propertyId: String(unit.property_id),
    invitationCode: newCode,
    status: 'ACTIVE',
    rotatedFromId: prevId
  };
}

export async function revokeInvitation(ownerId: string, invitationId: string) {
  const db = await getDb();
  const res = await db.execute({
    sql: `UPDATE invitations SET status = 'REVOKED', updated_at = ?
          WHERE id = ? AND owner_id = ? AND status IN ('ACTIVE', 'PENDING_APPROVAL');`,
    args: [new Date().toISOString(), invitationId, ownerId]
  });
  if (res.rowsAffected === 0) {
    throw new NotFoundError('Active invitation not found', 'INVITATION_NOT_FOUND');
  }
}

export async function previewInvitationForTenant(invitationCode: string) {
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT
            i.id AS invitation_id,
            i.invitation_code,
            i.status AS invitation_status,
            i.expires_at,
            i.custom_rent_paise,
            i.custom_deposit_paise,
            i.joining_date,
            p.id AS property_id,
            p.name AS property_name,
            p.category AS property_category,
            p.property_subtype,
            p.address_line1,
            p.city,
            p.state,
            ru.id AS unit_id,
            ru.unit_code,
            ru.unit_category,
            ru.floor_label,
            ru.area_value,
            ru.area_unit,
            ru.monthly_rent_paise,
            ru.security_deposit_paise,
            ru.maintenance_charge_paise,
            ru.electricity_rate_paise,
            ru.occupancy_capacity,
            ru.occupancy_status,
            rd.required_documents_json AS res_docs,
            cd.required_documents_json AS com_docs,
            wd.required_documents_json AS wh_docs
          FROM invitations i
          JOIN properties p ON p.id = i.property_id
          JOIN rental_units ru ON ru.id = i.unit_id
          LEFT JOIN residential_details rd ON rd.property_id = p.id
          LEFT JOIN commercial_details cd ON cd.property_id = p.id
          LEFT JOIN warehouse_details wd ON wd.property_id = p.id
          WHERE i.invitation_code = ?
          LIMIT 1;`,
    args: [invitationCode.trim()]
  });

  const r = res.rows[0];
  if (!r) {
    throw new NotFoundError('Invitation code is invalid', 'INVITATION_NOT_FOUND');
  }

  if (String(r.invitation_status) !== 'ACTIVE') {
    throw new ConflictError('This invitation code is no longer active', undefined, 'INVITATION_NOT_ACTIVE');
  }

  if (r.expires_at && String(r.expires_at) <= new Date().toISOString()) {
    throw new BadRequestError('This invitation code has expired', undefined, 'INVITATION_EXPIRED');
  }

  const requiredDocuments = safeJsonArray(r.res_docs ?? r.com_docs ?? r.wh_docs);

  return {
    invitationCode: String(r.invitation_code),
    property: {
      id: String(r.property_id),
      name: String(r.property_name),
      category: String(r.property_category),
      subtype: String(r.property_subtype),
      addressLine1: String(r.address_line1),
      city: String(r.city),
      state: String(r.state)
    },
    unit: {
      id: String(r.unit_id),
      unitCode: String(r.unit_code),
      unitCategory: String(r.unit_category),
      floorLabel: r.floor_label ? String(r.floor_label) : null,
      areaValue: r.area_value !== null ? Number(r.area_value) : null,
      areaUnit: r.area_unit ? String(r.area_unit) : null,
      monthlyRentPaise:
        r.custom_rent_paise !== null ? Number(r.custom_rent_paise) : Number(r.monthly_rent_paise),
      securityDepositPaise:
        r.custom_deposit_paise !== null ? Number(r.custom_deposit_paise) : Number(r.security_deposit_paise),
      maintenanceChargePaise: Number(r.maintenance_charge_paise),
      electricityRatePaise: Number(r.electricity_rate_paise),
      occupancyCapacity: Number(r.occupancy_capacity),
      occupancyStatus: String(r.occupancy_status)
    },
    suggestedJoiningDate: r.joining_date ? String(r.joining_date) : null,
    requiredDocuments
  };
}

export async function submitJoinRequestByInvitation(
  tenantUserId: string,
  input: {
    invitationCode: string;
    joiningDate: string;
    leaseEndDate?: string;
    occupantsCount: number;
    notes?: string;
  }
) {
  if (input.leaseEndDate && input.leaseEndDate < input.joiningDate) {
    throw new BadRequestError('leaseEndDate cannot be earlier than joiningDate', undefined, 'INVALID_LEASE_DATES');
  }

  const db = await getDb();
  const tx = await db.transaction('write');

  let tenancyId = '';
  let ownerId = '';
  let unitId = '';

  try {
    const invRes = await tx.execute({
      sql: `SELECT i.*, ru.monthly_rent_paise, ru.security_deposit_paise, ru.maintenance_charge_paise,
                   ru.electricity_rate_paise, ru.area_value, ru.area_unit, ru.occupancy_status
            FROM invitations i
            JOIN rental_units ru ON ru.id = i.unit_id
            WHERE i.invitation_code = ?
            LIMIT 1;`,
      args: [input.invitationCode.trim()]
    });

    const inv = invRes.rows[0];
    if (!inv) {
      throw new NotFoundError('Invitation code is invalid', 'INVITATION_NOT_FOUND');
    }

    if (String(inv.status) !== 'ACTIVE') {
      throw new ConflictError('This invitation code has already been used or revoked', undefined, 'INVITATION_NOT_ACTIVE');
    }

    if (inv.expires_at && String(inv.expires_at) <= new Date().toISOString()) {
      throw new BadRequestError('This invitation code has expired', undefined, 'INVITATION_EXPIRED');
    }

    ownerId = String(inv.owner_id);
    unitId = String(inv.unit_id);

    // Ensure unit does not currently have an active tenancy
    const activeTenRes = await tx.execute({
      sql: `SELECT id FROM tenancy_records WHERE unit_id = ? AND status IN ('ACTIVE', 'MOVING_OUT') LIMIT 1;`,
      args: [unitId]
    });
    if (activeTenRes.rows.length > 0) {
      throw new ConflictError('This rental unit is already occupied', undefined, 'UNIT_ALREADY_OCCUPIED');
    }

    tenancyId = `ten_${crypto.randomUUID()}`;
    const nowIso = new Date().toISOString();
    const monthlyRentPaise =
      inv.custom_rent_paise !== null ? Number(inv.custom_rent_paise) : Number(inv.monthly_rent_paise);
    const depositPaise =
      inv.custom_deposit_paise !== null ? Number(inv.custom_deposit_paise) : Number(inv.security_deposit_paise);
    const billingDay = extractBillingDay(input.joiningDate);

    await tx.execute({
      sql: `UPDATE invitations
            SET status = 'PENDING_APPROVAL', proposed_tenant_id = ?, updated_at = ?
            WHERE id = ? AND status = 'ACTIVE';`,
      args: [tenantUserId, nowIso, String(inv.id)]
    });

    await tx.execute({
      sql: `INSERT INTO tenancy_records
        (id, owner_id, tenant_id, property_id, unit_id, invitation_id, status, joining_date, lease_start_date, lease_end_date, billing_cycle, billing_day_of_month, monthly_rent_paise, maintenance_charge_paise, electricity_rate_paise, security_deposit_paise, leased_area_value, area_unit, occupants_count, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, 'PENDING_APPROVAL', ?, ?, ?, 'MONTHLY', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
      args: [
        tenancyId,
        ownerId,
        tenantUserId,
        String(inv.property_id),
        unitId,
        String(inv.id),
        input.joiningDate,
        input.joiningDate,
        input.leaseEndDate ?? null,
        billingDay,
        monthlyRentPaise,
        Number(inv.maintenance_charge_paise),
        Number(inv.electricity_rate_paise),
        depositPaise,
        inv.area_value !== null ? Number(inv.area_value) : null,
        inv.area_unit ? String(inv.area_unit) : null,
        input.occupantsCount,
        nowIso,
        nowIso
      ]
    });

    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  await recordAuditLog({
    actorUserId: tenantUserId,
    actorRole: 'TENANT',
    ownerScopeId: ownerId,
    action: 'TENANCY_JOIN_REQUESTED',
    entityType: 'tenancy',
    entityId: tenancyId,
    metadata: { unitId, joiningDate: input.joiningDate }
  });

  return {
    tenancyId,
    status: 'PENDING_APPROVAL',
    unitId,
    joiningDate: input.joiningDate
  };
}
