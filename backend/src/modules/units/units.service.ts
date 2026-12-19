import crypto from 'node:crypto';
import { getDb } from '../../config/database.js';
import { recordAuditLog } from '../../services/audit.service.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/appError.js';
import { buildPaginationMeta } from '../../utils/pagination.js';
import {
  getOwnedPropertyOrThrow,
  syncOwnerSubscriptionUsage,
  type PropertyCategory
} from '../properties/properties.service.js';
import { assertOwnerPlanLimit } from '../subscriptions/subscriptions.service.js';

export type UnitCategory = 'RESIDENTIAL_ROOM' | 'COMMERCIAL_UNIT' | 'WAREHOUSE_UNIT';

function categoryToUnitCategory(category: PropertyCategory): UnitCategory {
  if (category === 'RESIDENTIAL') return 'RESIDENTIAL_ROOM';
  if (category === 'COMMERCIAL') return 'COMMERCIAL_UNIT';
  return 'WAREHOUSE_UNIT';
}

export function generateInvitationCode(prefix = 'ASH'): string {
  const part1 = crypto.randomBytes(3).toString('hex').toUpperCase();
  const part2 = crypto.randomBytes(2).toString('hex').toUpperCase();
  return `${prefix}-${part1}-${part2}`;
}

function mapUnitRow(r: Record<string, unknown>) {
  let amenities: string[] = [];
  if (typeof r.amenities_json === 'string') {
    try {
      amenities = JSON.parse(r.amenities_json) as string[];
    } catch {
      amenities = [];
    }
  }
  return {
    id: String(r.id),
    propertyId: String(r.property_id),
    ownerId: String(r.owner_id),
    unitCategory: String(r.unit_category) as UnitCategory,
    unitCode: String(r.unit_code),
    floorLabel: r.floor_label ? String(r.floor_label) : null,
    areaValue: r.area_value !== null && r.area_value !== undefined ? Number(r.area_value) : null,
    areaUnit: r.area_unit ? String(r.area_unit) : null,
    monthlyRentPaise: Number(r.monthly_rent_paise),
    securityDepositPaise: Number(r.security_deposit_paise),
    electricityRatePaise: Number(r.electricity_rate_paise),
    maintenanceChargePaise: Number(r.maintenance_charge_paise),
    occupancyCapacity: Number(r.occupancy_capacity),
    commercialUsageCategory: r.commercial_usage_category ? String(r.commercial_usage_category) : null,
    amenities,
    description: r.description ? String(r.description) : null,
    isDivisible: Number(r.is_divisible) === 1,
    occupancyStatus: String(r.occupancy_status),
    currency: String(r.currency),
    activeInvitationCode: r.active_invitation_code ? String(r.active_invitation_code) : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at)
  };
}

export async function createUnit(
  ownerId: string,
  input: {
    propertyId: string;
    unitCode: string;
    floorLabel?: string;
    areaValue?: number;
    areaUnit?: 'SQFT' | 'SQM';
    monthlyRentPaise: number;
    securityDepositPaise: number;
    electricityRatePaise: number;
    maintenanceChargePaise: number;
    occupancyCapacity: number;
    commercialUsageCategory?: string;
    amenities: string[];
    description?: string;
    isDivisible: boolean;
  }
) {
  const prop = await getOwnedPropertyOrThrow(ownerId, input.propertyId);
  if (String(prop.status) === 'ARCHIVED') {
    throw new BadRequestError('Cannot add units to an archived property', undefined, 'PROPERTY_ARCHIVED');
  }

  const propCategory = String(prop.category) as PropertyCategory;
  const unitCategory = categoryToUnitCategory(propCategory);
  const db = await getDb();

  let areaValue = input.areaValue ?? null;
  let areaUnit = input.areaUnit ?? null;

  if (propCategory === 'WAREHOUSE') {
    const whRes = await db.execute({
      sql: 'SELECT total_area, measurement_unit FROM warehouse_details WHERE property_id = ? LIMIT 1;',
      args: [input.propertyId]
    });
    const wh = whRes.rows[0];
    const totalArea = Number(wh?.total_area ?? prop.total_area_value ?? 0);
    const defaultUnit = String(wh?.measurement_unit ?? 'SQFT');

    areaValue = input.areaValue ?? totalArea;
    areaUnit = (input.areaUnit ?? defaultUnit) as 'SQFT' | 'SQM';

    if (areaValue > totalArea) {
      throw new BadRequestError(
        `Warehouse unit area (${areaValue}) cannot exceed warehouse total area (${totalArea}).`,
        undefined,
        'WAREHOUSE_UNIT_EXCEEDS_TOTAL'
      );
    }

    // Sum of non-archived warehouse unit areas must not exceed total warehouse capacity when divisible
    const sumRes = await db.execute({
      sql: `SELECT COALESCE(SUM(area_value), 0) AS allocated
            FROM rental_units
            WHERE property_id = ? AND occupancy_status != 'ARCHIVED';`,
      args: [input.propertyId]
    });
    const allocated = Number(sumRes.rows[0]?.allocated ?? 0);
    if (allocated + areaValue > totalArea) {
      throw new ConflictError(
        `Total allocated warehouse unit area (${allocated + areaValue}) exceeds warehouse capacity (${totalArea}).`,
        undefined,
        'WAREHOUSE_AREA_CAPACITY_EXCEEDED'
      );
    }
  }

  const dupRes = await db.execute({
    sql: 'SELECT id FROM rental_units WHERE property_id = ? AND LOWER(unit_code) = LOWER(?) LIMIT 1;',
    args: [input.propertyId, input.unitCode]
  });
  if (dupRes.rows.length > 0) {
    throw new ConflictError(`Unit "${input.unitCode}" already exists in this property`, undefined, 'UNIT_CODE_EXISTS');
  }

  const unitId = `unit_${crypto.randomUUID()}`;
  const invitationId = `inv_${crypto.randomUUID()}`;
  const invitationCode = generateInvitationCode();
  const nowIso = new Date().toISOString();

  const tx = await db.transaction('write');
  try {
    await assertOwnerPlanLimit(tx, ownerId, 'UNIT');

    await tx.execute({
      sql: `INSERT INTO rental_units
        (id, property_id, owner_id, unit_category, unit_code, floor_label, area_value, area_unit, monthly_rent_paise, security_deposit_paise, electricity_rate_paise, maintenance_charge_paise, occupancy_capacity, commercial_usage_category, amenities_json, description, is_divisible, occupancy_status, currency, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'VACANT', 'INR', ?, ?);`,
      args: [
        unitId,
        input.propertyId,
        ownerId,
        unitCategory,
        input.unitCode,
        input.floorLabel ?? null,
        areaValue,
        areaUnit,
        input.monthlyRentPaise,
        input.securityDepositPaise,
        input.electricityRatePaise,
        input.maintenanceChargePaise,
        input.occupancyCapacity,
        input.commercialUsageCategory ?? null,
        JSON.stringify(input.amenities ?? []),
        input.description ?? null,
        input.isDivisible ? 1 : 0,
        nowIso,
        nowIso
      ]
    });

    await tx.execute({
      sql: `INSERT INTO invitations (id, owner_id, property_id, unit_id, invitation_code, status, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, 'ACTIVE', ?, ?);`,
      args: [invitationId, ownerId, input.propertyId, unitId, invitationCode, nowIso, nowIso]
    });

    await syncOwnerSubscriptionUsage(tx, ownerId);
    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  await recordAuditLog({
    actorUserId: ownerId,
    actorRole: 'OWNER',
    ownerScopeId: ownerId,
    action: 'UNIT_CREATED',
    entityType: 'rental_unit',
    entityId: unitId,
    metadata: { propertyId: input.propertyId, unitCode: input.unitCode, unitCategory }
  });

  return getUnitDetail(ownerId, unitId);
}

export async function listUnits(
  ownerId: string,
  filters: {
    page: number;
    limit: number;
    sortBy?: string;
    sortOrder: 'asc' | 'desc';
    propertyId?: string;
    category?: UnitCategory;
    occupancyStatus?: string;
    search?: string;
  }
) {
  const db = await getDb();
  const conds: string[] = ['ru.owner_id = ?'];
  const args: Array<string | number> = [ownerId];

  if (filters.propertyId) {
    conds.push('ru.property_id = ?');
    args.push(filters.propertyId);
  }
  if (filters.category) {
    conds.push('ru.unit_category = ?');
    args.push(filters.category);
  }
  if (filters.occupancyStatus) {
    conds.push('ru.occupancy_status = ?');
    args.push(filters.occupancyStatus);
  } else {
    conds.push("ru.occupancy_status != 'ARCHIVED'");
  }
  if (filters.search) {
    conds.push('(LOWER(ru.unit_code) LIKE LOWER(?) OR LOWER(p.name) LIKE LOWER(?))');
    const q = `%${filters.search}%`;
    args.push(q, q);
  }

  const where = conds.join(' AND ');
  const sortCols: Record<string, string> = {
    unitCode: 'ru.unit_code',
    monthlyRentPaise: 'ru.monthly_rent_paise',
    createdAt: 'ru.created_at'
  };
  const sortExpr = sortCols[filters.sortBy ?? 'unitCode'] ?? 'ru.unit_code';
  const dir = filters.sortOrder === 'desc' ? 'DESC' : 'ASC';

  const countRes = await db.execute({
    sql: `SELECT COUNT(*) AS total FROM rental_units ru JOIN properties p ON p.id = ru.property_id WHERE ${where};`,
    args
  });
  const total = Number(countRes.rows[0]?.total ?? 0);
  const offset = (filters.page - 1) * filters.limit;

  const rowsRes = await db.execute({
    sql: `SELECT ru.*, p.name AS property_name,
                 (SELECT i.invitation_code FROM invitations i WHERE i.unit_id = ru.id AND i.status = 'ACTIVE' ORDER BY i.created_at DESC LIMIT 1) AS active_invitation_code
          FROM rental_units ru
          JOIN properties p ON p.id = ru.property_id
          WHERE ${where}
          ORDER BY ${sortExpr} ${dir}
          LIMIT ? OFFSET ?;`,
    args: [...args, filters.limit, offset]
  });

  return {
    items: rowsRes.rows.map((r) => ({
      ...mapUnitRow(r),
      propertyName: String(r.property_name)
    })),
    pagination: buildPaginationMeta(filters.page, filters.limit, total)
  };
}

export async function getUnitDetail(ownerId: string, unitId: string) {
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT ru.*, p.name AS property_name, p.category AS property_category,
                 (SELECT i.invitation_code FROM invitations i WHERE i.unit_id = ru.id AND i.status = 'ACTIVE' ORDER BY i.created_at DESC LIMIT 1) AS active_invitation_code
          FROM rental_units ru
          JOIN properties p ON p.id = ru.property_id
          WHERE ru.id = ? AND ru.owner_id = ?
          LIMIT 1;`,
    args: [unitId, ownerId]
  });

  const row = res.rows[0];
  if (!row) {
    throw new NotFoundError('Rental unit not found', 'UNIT_NOT_FOUND');
  }

  const historyRes = await db.execute({
    sql: `SELECT tr.id, tr.status, tr.joining_date, tr.move_out_date, tr.monthly_rent_paise, tp.full_name AS tenant_name
          FROM tenancy_records tr
          LEFT JOIN tenant_profiles tp ON tp.user_id = tr.tenant_id
          WHERE tr.unit_id = ? AND tr.owner_id = ?
          ORDER BY tr.joining_date DESC;`,
    args: [unitId, ownerId]
  });

  return {
    ...mapUnitRow(row),
    propertyName: String(row.property_name),
    propertyCategory: String(row.property_category),
    tenancyHistory: historyRes.rows.map((h) => ({
      tenancyId: String(h.id),
      status: String(h.status),
      joiningDate: String(h.joining_date),
      moveOutDate: h.move_out_date ? String(h.move_out_date) : null,
      monthlyRentPaise: Number(h.monthly_rent_paise),
      tenantName: h.tenant_name ? String(h.tenant_name) : null
    }))
  };
}

export async function updateUnit(ownerId: string, unitId: string, input: Record<string, unknown>) {
  const db = await getDb();
  const existingRes = await db.execute({
    sql: `SELECT ru.*, p.category AS property_category
          FROM rental_units ru
          JOIN properties p ON p.id = ru.property_id
          WHERE ru.id = ? AND ru.owner_id = ? LIMIT 1;`,
    args: [unitId, ownerId]
  });
  const existing = existingRes.rows[0];
  if (!existing) {
    throw new NotFoundError('Rental unit not found', 'UNIT_NOT_FOUND');
  }

  if (input.occupancyStatus === 'ARCHIVED') {
    const activeTenancy = await db.execute({
      sql: `SELECT COUNT(*) AS cnt FROM tenancy_records
            WHERE unit_id = ? AND owner_id = ? AND status IN ('ACTIVE', 'MOVING_OUT');`,
      args: [unitId, ownerId]
    });
    if (Number(activeTenancy.rows[0]?.cnt ?? 0) > 0) {
      throw new ConflictError('Cannot archive a unit with an active tenancy', undefined, 'ACTIVE_TENANCY_EXISTS');
    }
  }

  if (String(existing.property_category) === 'WAREHOUSE' && typeof input.areaValue === 'number') {
    const whRes = await db.execute({
      sql: 'SELECT total_area FROM warehouse_details WHERE property_id = ? LIMIT 1;',
      args: [String(existing.property_id)]
    });
    const totalArea = Number(whRes.rows[0]?.total_area ?? 0);
    const otherRes = await db.execute({
      sql: `SELECT COALESCE(SUM(area_value), 0) AS other_allocated
            FROM rental_units
            WHERE property_id = ? AND id != ? AND occupancy_status != 'ARCHIVED';`,
      args: [String(existing.property_id), unitId]
    });
    const otherAllocated = Number(otherRes.rows[0]?.other_allocated ?? 0);
    if (otherAllocated + input.areaValue > totalArea) {
      throw new ConflictError(
        `Updated unit area exceeds warehouse capacity (${totalArea}).`,
        undefined,
        'WAREHOUSE_AREA_CAPACITY_EXCEEDED'
      );
    }
  }

  const nowIso = new Date().toISOString();
  const tx = await db.transaction('write');
  try {
    await assertOwnerPlanLimit(tx, ownerId, 'UNIT');

    await tx.execute({
      sql: `UPDATE rental_units SET
              unit_code = COALESCE(?, unit_code),
              floor_label = CASE WHEN ? THEN ? ELSE floor_label END,
              area_value = CASE WHEN ? THEN ? ELSE area_value END,
              area_unit = CASE WHEN ? THEN ? ELSE area_unit END,
              monthly_rent_paise = COALESCE(?, monthly_rent_paise),
              security_deposit_paise = COALESCE(?, security_deposit_paise),
              electricity_rate_paise = COALESCE(?, electricity_rate_paise),
              maintenance_charge_paise = COALESCE(?, maintenance_charge_paise),
              occupancy_capacity = COALESCE(?, occupancy_capacity),
              commercial_usage_category = CASE WHEN ? THEN ? ELSE commercial_usage_category END,
              amenities_json = COALESCE(?, amenities_json),
              description = CASE WHEN ? THEN ? ELSE description END,
              occupancy_status = COALESCE(?, occupancy_status),
              updated_at = ?
            WHERE id = ? AND owner_id = ?;`,
      args: [
        (input.unitCode as string | undefined) ?? null,
        'floorLabel' in input ? 1 : 0,
        (input.floorLabel as string | null | undefined) ?? null,
        'areaValue' in input ? 1 : 0,
        (input.areaValue as number | null | undefined) ?? null,
        'areaUnit' in input ? 1 : 0,
        (input.areaUnit as string | null | undefined) ?? null,
        (input.monthlyRentPaise as number | undefined) ?? null,
        (input.securityDepositPaise as number | undefined) ?? null,
        (input.electricityRatePaise as number | undefined) ?? null,
        (input.maintenanceChargePaise as number | undefined) ?? null,
        (input.occupancyCapacity as number | undefined) ?? null,
        'commercialUsageCategory' in input ? 1 : 0,
        (input.commercialUsageCategory as string | null | undefined) ?? null,
        input.amenities ? JSON.stringify(input.amenities) : null,
        'description' in input ? 1 : 0,
        (input.description as string | null | undefined) ?? null,
        (input.occupancyStatus as string | undefined) ?? null,
        nowIso,
        unitId,
        ownerId
      ]
    });

    await syncOwnerSubscriptionUsage(tx, ownerId);
    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  return getUnitDetail(ownerId, unitId);
}

export async function archiveUnit(ownerId: string, unitId: string) {
  return updateUnit(ownerId, unitId, { occupancyStatus: 'ARCHIVED' });
}
