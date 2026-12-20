import crypto from 'node:crypto';
import type { Client, Transaction } from '@libsql/client';
import { getDb } from '../../config/database.js';
import { recordAuditLog } from '../../services/audit.service.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/appError.js';
import { buildPaginationMeta } from '../../utils/pagination.js';
import { getIstDateString } from '../../utils/date.js';
import { assertOwnerPlanLimit } from '../subscriptions/subscriptions.service.js';

export type PropertyCategory = 'RESIDENTIAL' | 'COMMERCIAL' | 'WAREHOUSE';

type SqlExecutor = Client | Transaction;

export async function syncOwnerSubscriptionUsage(executor: SqlExecutor, ownerId: string): Promise<void> {
  const countsRes = await executor.execute({
    sql: `SELECT
            (SELECT COUNT(*) FROM properties WHERE owner_id = ? AND status = 'ACTIVE') AS active_properties,
            (SELECT COUNT(*) FROM rental_units ru
             JOIN properties p ON p.id = ru.property_id
             WHERE ru.owner_id = ? AND p.status = 'ACTIVE' AND ru.occupancy_status != 'ARCHIVED') AS active_units;`,
    args: [ownerId, ownerId]
  });
  const row = countsRes.rows[0];
  const activeProperties = Number(row?.active_properties ?? 0);
  const activeUnits = Number(row?.active_units ?? 0);
  const nowIso = new Date().toISOString();

  await executor.execute({
    sql: `INSERT INTO subscription_usage (owner_id, active_properties_count, active_units_count, updated_at)
          VALUES (?, ?, ?, ?)
          ON CONFLICT(owner_id) DO UPDATE SET
            active_properties_count = excluded.active_properties_count,
            active_units_count = excluded.active_units_count,
            updated_at = excluded.updated_at;`,
    args: [ownerId, activeProperties, activeUnits, nowIso]
  });
}

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string') return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function getOwnedPropertyOrThrow(ownerId: string, propertyId: string) {
  const db = await getDb();
  const propRes = await db.execute({
    sql: `SELECT * FROM properties WHERE id = ? AND owner_id = ? LIMIT 1;`,
    args: [propertyId, ownerId]
  });
  const prop = propRes.rows[0];
  if (!prop) {
    throw new NotFoundError('Property not found', 'PROPERTY_NOT_FOUND');
  }
  return prop;
}

export async function createProperty(
  ownerId: string,
  input: {
    category: PropertyCategory;
    propertySubtype: string;
    name: string;
    description?: string;
    addressLine1: string;
    addressLine2?: string;
    city: string;
    state: string;
    postalCode: string;
    country: string;
    totalAreaValue?: number;
    totalAreaUnit?: 'SQFT' | 'SQM';
    ownershipInfo?: string;
    residentialDetails?: {
      buildingType?: string;
      totalFloors?: number;
      defaultElectricityRatePaise?: number;
      defaultMaintenancePaise?: number;
      houseRules?: string;
      requiredDocuments?: string[];
    };
    commercialDetails?: {
      buildingGrade?: string;
      defaultElectricityRatePaise?: number;
      defaultMaintenancePaise?: number;
      commercialRules?: string;
      requiredDocuments?: string[];
    };
    warehouseDetails?: {
      totalArea: number;
      measurementUnit: 'SQFT' | 'SQM';
      defaultRentRatePaise?: number;
      defaultSecurityDepositPaise?: number;
      powerAvailability?: string;
      loadingUnloadingFacilities?: string;
      accessDetails?: string;
      leaseConditions?: string;
      requiredDocuments?: string[];
    };
  }
) {
  const db = await getDb();
  const propertyId = `prop_${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();

  const warehouseTotalArea =
    input.category === 'WAREHOUSE'
      ? input.warehouseDetails?.totalArea ?? input.totalAreaValue
      : input.totalAreaValue;

  const warehouseUnit =
    input.category === 'WAREHOUSE'
      ? input.warehouseDetails?.measurementUnit ?? input.totalAreaUnit ?? 'SQFT'
      : input.totalAreaUnit ?? null;

  const tx = await db.transaction('write');
  try {
    await assertOwnerPlanLimit(tx, ownerId, 'PROPERTY');

    await tx.execute({
      sql: `INSERT INTO properties
        (id, owner_id, category, property_subtype, name, description, address_line1, address_line2, city, state, postal_code, country, total_area_value, total_area_unit, ownership_info, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'ACTIVE', ?, ?);`,
      args: [
        propertyId,
        ownerId,
        input.category,
        input.propertySubtype,
        input.name,
        input.description ?? null,
        input.addressLine1,
        input.addressLine2 ?? null,
        input.city,
        input.state,
        input.postalCode,
        input.country,
        warehouseTotalArea ?? null,
        warehouseUnit,
        input.ownershipInfo ?? null,
        nowIso,
        nowIso
      ]
    });

    if (input.category === 'RESIDENTIAL') {
      const rd = input.residentialDetails;
      await tx.execute({
        sql: `INSERT INTO residential_details
          (property_id, building_type, total_floors, default_electricity_rate_paise, default_maintenance_paise, house_rules, required_documents_json)
          VALUES (?, ?, ?, ?, ?, ?, ?);`,
        args: [
          propertyId,
          rd?.buildingType ?? null,
          rd?.totalFloors ?? null,
          rd?.defaultElectricityRatePaise ?? 0,
          rd?.defaultMaintenancePaise ?? 0,
          rd?.houseRules ?? null,
          JSON.stringify(rd?.requiredDocuments ?? ['AADHAAR', 'PAN'])
        ]
      });
    } else if (input.category === 'COMMERCIAL') {
      const cd = input.commercialDetails;
      await tx.execute({
        sql: `INSERT INTO commercial_details
          (property_id, building_grade, default_electricity_rate_paise, default_maintenance_paise, commercial_rules, required_documents_json)
          VALUES (?, ?, ?, ?, ?, ?);`,
        args: [
          propertyId,
          cd?.buildingGrade ?? null,
          cd?.defaultElectricityRatePaise ?? 0,
          cd?.defaultMaintenancePaise ?? 0,
          cd?.commercialRules ?? null,
          JSON.stringify(cd?.requiredDocuments ?? ['PAN', 'GST_CERTIFICATE', 'IDENTITY_PROOF'])
        ]
      });
    } else if (input.category === 'WAREHOUSE') {
      const wd = input.warehouseDetails;
      const totalArea = wd?.totalArea ?? input.totalAreaValue!;
      await tx.execute({
        sql: `INSERT INTO warehouse_details
          (property_id, total_area, measurement_unit, available_area, leased_area, default_rent_rate_paise, default_security_deposit_paise, power_availability, loading_unloading_facilities, access_details, lease_conditions, required_documents_json)
          VALUES (?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?);`,
        args: [
          propertyId,
          totalArea,
          wd?.measurementUnit ?? input.totalAreaUnit ?? 'SQFT',
          totalArea,
          wd?.defaultRentRatePaise ?? 0,
          wd?.defaultSecurityDepositPaise ?? 0,
          wd?.powerAvailability ?? null,
          wd?.loadingUnloadingFacilities ?? null,
          wd?.accessDetails ?? null,
          wd?.leaseConditions ?? null,
          JSON.stringify(wd?.requiredDocuments ?? ['PAN', 'GST_CERTIFICATE', 'COMPANY_REGISTRATION'])
        ]
      });
    }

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
    action: 'PROPERTY_CREATED',
    entityType: 'property',
    entityId: propertyId,
    metadata: { category: input.category, name: input.name }
  });

  return getPropertyDetail(ownerId, propertyId);
}

export async function listOwnerProperties(
  ownerId: string,
  filters: {
    page: number;
    limit: number;
    sortBy?: string;
    sortOrder: 'asc' | 'desc';
    category?: PropertyCategory;
    status: 'ACTIVE' | 'ARCHIVED' | 'ALL';
    city?: string;
    search?: string;
  }
) {
  const db = await getDb();
  const conditions: string[] = ['p.owner_id = ?'];
  const args: Array<string | number> = [ownerId];

  if (filters.category) {
    conditions.push('p.category = ?');
    args.push(filters.category);
  }
  if (filters.status !== 'ALL') {
    conditions.push('p.status = ?');
    args.push(filters.status);
  }
  if (filters.city) {
    conditions.push('LOWER(p.city) = LOWER(?)');
    args.push(filters.city);
  }
  if (filters.search) {
    conditions.push('(LOWER(p.name) LIKE LOWER(?) OR LOWER(p.city) LIKE LOWER(?) OR LOWER(p.address_line1) LIKE LOWER(?))');
    const q = `%${filters.search}%`;
    args.push(q, q, q);
  }

  const whereClause = conditions.join(' AND ');
  const sortColumns: Record<string, string> = {
    name: 'p.name',
    createdAt: 'p.created_at',
    city: 'p.city',
    category: 'p.category'
  };
  const sortExpr = sortColumns[filters.sortBy ?? 'createdAt'] ?? 'p.created_at';
  const dir = filters.sortOrder === 'asc' ? 'ASC' : 'DESC';

  const countRes = await db.execute({
    sql: `SELECT COUNT(*) AS total FROM properties p WHERE ${whereClause};`,
    args
  });
  const total = Number(countRes.rows[0]?.total ?? 0);
  const offset = (filters.page - 1) * filters.limit;

  const rowsRes = await db.execute({
    sql: `SELECT
            p.*,
            COUNT(CASE WHEN ru.occupancy_status != 'ARCHIVED' THEN 1 END) AS total_units,
            SUM(CASE WHEN ru.occupancy_status = 'OCCUPIED' THEN 1 ELSE 0 END) AS occupied_units,
            SUM(CASE WHEN ru.occupancy_status = 'VACANT' THEN 1 ELSE 0 END) AS vacant_units,
            wd.total_area AS wh_total_area,
            wd.available_area AS wh_available_area,
            wd.leased_area AS wh_leased_area,
            wd.measurement_unit AS wh_measurement_unit
          FROM properties p
          LEFT JOIN rental_units ru ON ru.property_id = p.id
          LEFT JOIN warehouse_details wd ON wd.property_id = p.id
          WHERE ${whereClause}
          GROUP BY p.id
          ORDER BY ${sortExpr} ${dir}
          LIMIT ? OFFSET ?;`,
    args: [...args, filters.limit, offset]
  });

  const items = rowsRes.rows.map((r) => ({
    id: String(r.id),
    category: String(r.category) as PropertyCategory,
    propertySubtype: String(r.property_subtype),
    name: String(r.name),
    description: r.description ? String(r.description) : null,
    addressLine1: String(r.address_line1),
    city: String(r.city),
    state: String(r.state),
    postalCode: String(r.postal_code),
    country: String(r.country),
    status: String(r.status),
    totalUnits: Number(r.total_units ?? 0),
    occupiedUnits: Number(r.occupied_units ?? 0),
    vacantUnits: Number(r.vacant_units ?? 0),
    warehouseSummary:
      String(r.category) === 'WAREHOUSE'
        ? {
            totalArea: Number(r.wh_total_area ?? 0),
            availableArea: Number(r.wh_available_area ?? 0),
            leasedArea: Number(r.wh_leased_area ?? 0),
            measurementUnit: String(r.wh_measurement_unit ?? 'SQFT')
          }
        : null,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at)
  }));

  return {
    items,
    pagination: buildPaginationMeta(filters.page, filters.limit, total)
  };
}

export async function getPropertyDetail(ownerId: string, propertyId: string) {
  const prop = await getOwnedPropertyOrThrow(ownerId, propertyId);
  const db = await getDb();
  const category = String(prop.category) as PropertyCategory;

  let categoryDetails: Record<string, unknown> | null = null;
  let facilities: Array<Record<string, unknown>> = [];

  if (category === 'RESIDENTIAL') {
    const rd = await db.execute({
      sql: 'SELECT * FROM residential_details WHERE property_id = ? LIMIT 1;',
      args: [propertyId]
    });
    const row = rd.rows[0];
    if (row) {
      categoryDetails = {
        buildingType: row.building_type ?? null,
        totalFloors: row.total_floors !== null ? Number(row.total_floors) : null,
        defaultElectricityRatePaise: Number(row.default_electricity_rate_paise),
        defaultMaintenancePaise: Number(row.default_maintenance_paise),
        houseRules: row.house_rules ?? null,
        requiredDocuments: safeJsonParse<string[]>(row.required_documents_json, [])
      };
    }
  } else if (category === 'COMMERCIAL') {
    const cd = await db.execute({
      sql: 'SELECT * FROM commercial_details WHERE property_id = ? LIMIT 1;',
      args: [propertyId]
    });
    const row = cd.rows[0];
    if (row) {
      categoryDetails = {
        buildingGrade: row.building_grade ?? null,
        defaultElectricityRatePaise: Number(row.default_electricity_rate_paise),
        defaultMaintenancePaise: Number(row.default_maintenance_paise),
        commercialRules: row.commercial_rules ?? null,
        requiredDocuments: safeJsonParse<string[]>(row.required_documents_json, [])
      };
    }
  } else if (category === 'WAREHOUSE') {
    const wd = await db.execute({
      sql: 'SELECT * FROM warehouse_details WHERE property_id = ? LIMIT 1;',
      args: [propertyId]
    });
    const row = wd.rows[0];
    if (row) {
      categoryDetails = {
        totalArea: Number(row.total_area),
        measurementUnit: String(row.measurement_unit),
        availableArea: Number(row.available_area),
        leasedArea: Number(row.leased_area),
        defaultRentRatePaise: Number(row.default_rent_rate_paise),
        defaultSecurityDepositPaise: Number(row.default_security_deposit_paise),
        powerAvailability: row.power_availability ?? null,
        loadingUnloadingFacilities: row.loading_unloading_facilities ?? null,
        accessDetails: row.access_details ?? null,
        leaseConditions: row.lease_conditions ?? null,
        requiredDocuments: safeJsonParse<string[]>(row.required_documents_json, [])
      };
    }

    const facRes = await db.execute({
      sql: 'SELECT id, facility_type, label, details, created_at FROM warehouse_facilities WHERE property_id = ? ORDER BY created_at ASC;',
      args: [propertyId]
    });
    facilities = facRes.rows.map((f) => ({
      id: String(f.id),
      facilityType: String(f.facility_type),
      label: String(f.label),
      details: f.details ? String(f.details) : null,
      createdAt: String(f.created_at)
    }));
  }

  return {
    id: String(prop.id),
    ownerId: String(prop.owner_id),
    category,
    propertySubtype: String(prop.property_subtype),
    name: String(prop.name),
    description: prop.description ? String(prop.description) : null,
    addressLine1: String(prop.address_line1),
    addressLine2: prop.address_line2 ? String(prop.address_line2) : null,
    city: String(prop.city),
    state: String(prop.state),
    postalCode: String(prop.postal_code),
    country: String(prop.country),
    totalAreaValue: prop.total_area_value !== null ? Number(prop.total_area_value) : null,
    totalAreaUnit: prop.total_area_unit ? String(prop.total_area_unit) : null,
    ownershipInfo: prop.ownership_info ? String(prop.ownership_info) : null,
    status: String(prop.status),
    categoryDetails,
    ...(category === 'WAREHOUSE' ? { facilities } : {}),
    createdAt: String(prop.created_at),
    updatedAt: String(prop.updated_at)
  };
}

export async function updateProperty(
  ownerId: string,
  propertyId: string,
  input: Record<string, unknown>
) {
  const existing = await getOwnedPropertyOrThrow(ownerId, propertyId);
  const db = await getDb();
  const nowIso = new Date().toISOString();
  const category = String(existing.category) as PropertyCategory;

  if (input.status === 'ARCHIVED') {
    const activeTenancy = await db.execute({
      sql: `SELECT COUNT(*) AS cnt FROM tenancy_records
            WHERE property_id = ? AND owner_id = ? AND status IN ('ACTIVE', 'MOVING_OUT');`,
      args: [propertyId, ownerId]
    });
    if (Number(activeTenancy.rows[0]?.cnt ?? 0) > 0) {
      throw new ConflictError(
        'Cannot archive property while active tenancies exist. Complete move-out first.',
        undefined,
        'ACTIVE_TENANCIES_EXIST'
      );
    }
  }

  const tx = await db.transaction('write');
  try {
    await assertOwnerPlanLimit(tx, ownerId, 'PROPERTY');

    await tx.execute({
      sql: `UPDATE properties SET
              property_subtype = COALESCE(?, property_subtype),
              name = COALESCE(?, name),
              description = CASE WHEN ? THEN ? ELSE description END,
              address_line1 = COALESCE(?, address_line1),
              address_line2 = CASE WHEN ? THEN ? ELSE address_line2 END,
              city = COALESCE(?, city),
              state = COALESCE(?, state),
              postal_code = COALESCE(?, postal_code),
              country = COALESCE(?, country),
              total_area_value = CASE WHEN ? THEN ? ELSE total_area_value END,
              total_area_unit = CASE WHEN ? THEN ? ELSE total_area_unit END,
              ownership_info = CASE WHEN ? THEN ? ELSE ownership_info END,
              status = COALESCE(?, status),
              updated_at = ?
            WHERE id = ? AND owner_id = ?;`,
      args: [
        (input.propertySubtype as string | undefined) ?? null,
        (input.name as string | undefined) ?? null,
        'description' in input ? 1 : 0,
        (input.description as string | null | undefined) ?? null,
        (input.addressLine1 as string | undefined) ?? null,
        'addressLine2' in input ? 1 : 0,
        (input.addressLine2 as string | null | undefined) ?? null,
        (input.city as string | undefined) ?? null,
        (input.state as string | undefined) ?? null,
        (input.postalCode as string | undefined) ?? null,
        (input.country as string | undefined) ?? null,
        'totalAreaValue' in input ? 1 : 0,
        (input.totalAreaValue as number | null | undefined) ?? null,
        'totalAreaUnit' in input ? 1 : 0,
        (input.totalAreaUnit as string | null | undefined) ?? null,
        'ownershipInfo' in input ? 1 : 0,
        (input.ownershipInfo as string | null | undefined) ?? null,
        (input.status as string | undefined) ?? null,
        nowIso,
        propertyId,
        ownerId
      ]
    });

    if (category === 'RESIDENTIAL' && input.residentialDetails) {
      const rd = input.residentialDetails as Record<string, unknown>;
      await tx.execute({
        sql: `UPDATE residential_details SET
                building_type = COALESCE(?, building_type),
                total_floors = COALESCE(?, total_floors),
                default_electricity_rate_paise = COALESCE(?, default_electricity_rate_paise),
                default_maintenance_paise = COALESCE(?, default_maintenance_paise),
                house_rules = COALESCE(?, house_rules),
                required_documents_json = COALESCE(?, required_documents_json)
              WHERE property_id = ?;`,
        args: [
          (rd.buildingType as string | undefined) ?? null,
          (rd.totalFloors as number | undefined) ?? null,
          (rd.defaultElectricityRatePaise as number | undefined) ?? null,
          (rd.defaultMaintenancePaise as number | undefined) ?? null,
          (rd.houseRules as string | undefined) ?? null,
          rd.requiredDocuments ? JSON.stringify(rd.requiredDocuments) : null,
          propertyId
        ]
      });
    } else if (category === 'COMMERCIAL' && input.commercialDetails) {
      const cd = input.commercialDetails as Record<string, unknown>;
      await tx.execute({
        sql: `UPDATE commercial_details SET
                building_grade = COALESCE(?, building_grade),
                default_electricity_rate_paise = COALESCE(?, default_electricity_rate_paise),
                default_maintenance_paise = COALESCE(?, default_maintenance_paise),
                commercial_rules = COALESCE(?, commercial_rules),
                required_documents_json = COALESCE(?, required_documents_json)
              WHERE property_id = ?;`,
        args: [
          (cd.buildingGrade as string | undefined) ?? null,
          (cd.defaultElectricityRatePaise as number | undefined) ?? null,
          (cd.defaultMaintenancePaise as number | undefined) ?? null,
          (cd.commercialRules as string | undefined) ?? null,
          cd.requiredDocuments ? JSON.stringify(cd.requiredDocuments) : null,
          propertyId
        ]
      });
    } else if (category === 'WAREHOUSE' && input.warehouseDetails) {
      const wd = input.warehouseDetails as Record<string, unknown>;
      if (typeof wd.totalArea === 'number') {
        const curWh = await tx.execute({
          sql: 'SELECT leased_area FROM warehouse_details WHERE property_id = ? LIMIT 1;',
          args: [propertyId]
        });
        const leased = Number(curWh.rows[0]?.leased_area ?? 0);
        if (wd.totalArea < leased) {
          throw new BadRequestError(
            `Warehouse total area (${wd.totalArea}) cannot be less than currently leased area (${leased}).`,
            undefined,
            'WAREHOUSE_AREA_BELOW_LEASED'
          );
        }
        await tx.execute({
          sql: `UPDATE warehouse_details SET
                  total_area = ?,
                  available_area = ? - leased_area
                WHERE property_id = ?;`,
          args: [wd.totalArea, wd.totalArea, propertyId]
        });
      }
      await tx.execute({
        sql: `UPDATE warehouse_details SET
                measurement_unit = COALESCE(?, measurement_unit),
                default_rent_rate_paise = COALESCE(?, default_rent_rate_paise),
                default_security_deposit_paise = COALESCE(?, default_security_deposit_paise),
                power_availability = COALESCE(?, power_availability),
                loading_unloading_facilities = COALESCE(?, loading_unloading_facilities),
                access_details = COALESCE(?, access_details),
                lease_conditions = COALESCE(?, lease_conditions),
                required_documents_json = COALESCE(?, required_documents_json)
              WHERE property_id = ?;`,
        args: [
          (wd.measurementUnit as string | undefined) ?? null,
          (wd.defaultRentRatePaise as number | undefined) ?? null,
          (wd.defaultSecurityDepositPaise as number | undefined) ?? null,
          (wd.powerAvailability as string | undefined) ?? null,
          (wd.loadingUnloadingFacilities as string | undefined) ?? null,
          (wd.accessDetails as string | undefined) ?? null,
          (wd.leaseConditions as string | undefined) ?? null,
          wd.requiredDocuments ? JSON.stringify(wd.requiredDocuments) : null,
          propertyId
        ]
      });
    }

    await syncOwnerSubscriptionUsage(tx, ownerId);
    await tx.commit();
  } catch (err) {
    await tx.rollback();
    throw err;
  }

  return getPropertyDetail(ownerId, propertyId);
}

export async function archiveProperty(ownerId: string, propertyId: string) {
  return updateProperty(ownerId, propertyId, { status: 'ARCHIVED' });
}

export async function addWarehouseFacility(
  ownerId: string,
  propertyId: string,
  input: { facilityType: string; label: string; details?: string }
) {
  const prop = await getOwnedPropertyOrThrow(ownerId, propertyId);
  if (String(prop.category) !== 'WAREHOUSE') {
    throw new BadRequestError('Facilities can only be added to warehouse properties', undefined, 'NOT_A_WAREHOUSE');
  }

  const db = await getDb();
  const id = `whf_${crypto.randomUUID()}`;
  await db.execute({
    sql: `INSERT INTO warehouse_facilities (id, property_id, facility_type, label, details)
          VALUES (?, ?, ?, ?, ?);`,
    args: [id, propertyId, input.facilityType, input.label, input.details ?? null]
  });

  return {
    id,
    propertyId,
    facilityType: input.facilityType,
    label: input.label,
    details: input.details ?? null
  };
}

export async function removeWarehouseFacility(ownerId: string, propertyId: string, facilityId: string) {
  await getOwnedPropertyOrThrow(ownerId, propertyId);
  const db = await getDb();
  const res = await db.execute({
    sql: 'DELETE FROM warehouse_facilities WHERE id = ? AND property_id = ?;',
    args: [facilityId, propertyId]
  });
  if (res.rowsAffected === 0) {
    throw new NotFoundError('Warehouse facility not found', 'FACILITY_NOT_FOUND');
  }
}

export async function getOwnerPortfolioOverview(
  ownerId: string,
  filters: {
    category?: PropertyCategory;
    propertyId?: string;
    dateFrom?: string;
    dateTo?: string;
  }
) {
  const db = await getDb();

  const propConds = ["p.owner_id = ?", "p.status = 'ACTIVE'"];
  const propArgs: Array<string> = [ownerId];
  if (filters.category) {
    propConds.push('p.category = ?');
    propArgs.push(filters.category);
  }
  if (filters.propertyId) {
    propConds.push('p.id = ?');
    propArgs.push(filters.propertyId);
  }
  const propWhere = propConds.join(' AND ');

  const summaryRes = await db.execute({
    sql: `SELECT
            COUNT(DISTINCT p.id) AS total_properties,
            COUNT(DISTINCT CASE WHEN ru.occupancy_status != 'ARCHIVED' THEN ru.id END) AS total_units,
            COUNT(DISTINCT CASE WHEN ru.occupancy_status = 'OCCUPIED' THEN ru.id END) AS occupied_units,
            COUNT(DISTINCT CASE WHEN ru.occupancy_status = 'VACANT' THEN ru.id END) AS vacant_units
          FROM properties p
          LEFT JOIN rental_units ru ON ru.property_id = p.id
          WHERE ${propWhere};`,
    args: propArgs
  });

  const tenantsRes = await db.execute({
    sql: `SELECT COUNT(DISTINCT tr.id) AS active_tenancies
          FROM tenancy_records tr
          JOIN properties p ON p.id = tr.property_id
          WHERE ${propWhere} AND tr.status IN ('ACTIVE', 'MOVING_OUT');`,
    args: propArgs
  });

  const billConds = ["b.owner_id = ?", "b.status != 'CANCELLED'", "b.status != 'DRAFT'"];
  const billArgs: Array<string> = [ownerId];
  if (filters.category) {
    billConds.push('p.category = ?');
    billArgs.push(filters.category);
  }
  if (filters.propertyId) {
    billConds.push('b.property_id = ?');
    billArgs.push(filters.propertyId);
  }
  if (filters.dateFrom) {
    billConds.push('b.due_date >= ?');
    billArgs.push(filters.dateFrom);
  }
  if (filters.dateTo) {
    billConds.push('b.due_date <= ?');
    billArgs.push(filters.dateTo);
  }
  const billWhere = billConds.join(' AND ');

  const billingRes = await db.execute({
    sql: `SELECT
            COALESCE(SUM(b.total_amount_paise), 0) AS total_billed_paise,
            COALESCE(SUM(b.paid_amount_paise), 0) AS total_collected_paise,
            COALESCE(SUM(b.balance_paise), 0) AS total_outstanding_paise,
            COALESCE(SUM(CASE WHEN b.status = 'OVERDUE' THEN b.balance_paise ELSE 0 END), 0) AS overdue_rent_paise,
            COALESCE(SUM(CASE WHEN b.status IN ('PUBLISHED', 'PARTIALLY_PAID') THEN b.balance_paise ELSE 0 END), 0) AS upcoming_due_paise,
            SUM(CASE WHEN b.status = 'PARTIALLY_PAID' THEN 1 ELSE 0 END) AS partially_paid_bills_count
          FROM bills b
          JOIN properties p ON p.id = b.property_id
          WHERE ${billWhere};`,
    args: billArgs
  });

  const nowMs = Date.now();
  const todayDate = getIstDateString(new Date(nowMs));
  const in30DaysDate = getIstDateString(new Date(nowMs + 30 * 86400 * 1000));

  const expiringRes = await db.execute({
    sql: `SELECT la.id, la.agreement_number, la.end_date, p.name AS property_name, ru.unit_code, tp.full_name AS tenant_name
          FROM lease_agreements la
          JOIN tenancy_records tr ON tr.id = la.tenancy_id
          JOIN properties p ON p.id = tr.property_id
          JOIN rental_units ru ON ru.id = tr.unit_id
          LEFT JOIN tenant_profiles tp ON tp.user_id = tr.tenant_id
          WHERE ${propWhere} AND la.status = 'ACTIVE' AND la.end_date IS NOT NULL AND la.end_date BETWEEN ? AND ?
          ORDER BY la.end_date ASC
          LIMIT 10;`,
    args: [...propArgs, todayDate, in30DaysDate]
  });

  const recentPaymentsRes = await db.execute({
    sql: `SELECT pay.id, pay.amount_paise, pay.payment_method, pay.payment_source, pay.status, pay.paid_at, pay.receipt_number,
                 p.name AS property_name, ru.unit_code, tp.full_name AS tenant_name
          FROM payments pay
          JOIN bills b ON b.id = pay.bill_id
          JOIN properties p ON p.id = b.property_id
          JOIN rental_units ru ON ru.id = b.unit_id
          LEFT JOIN tenant_profiles tp ON tp.user_id = pay.tenant_id
          WHERE ${propWhere}
          ORDER BY pay.paid_at DESC
          LIMIT 10;`,
    args: propArgs
  });

  const s = summaryRes.rows[0];
  const b = billingRes.rows[0];

  return {
    currency: 'INR',
    totalProperties: Number(s?.total_properties ?? 0),
    totalUnits: Number(s?.total_units ?? 0),
    occupiedUnits: Number(s?.occupied_units ?? 0),
    vacantUnits: Number(s?.vacant_units ?? 0),
    activeTenantsCount: Number(tenantsRes.rows[0]?.active_tenancies ?? 0),
    totalBilledPaise: Number(b?.total_billed_paise ?? 0),
    totalCollectedPaise: Number(b?.total_collected_paise ?? 0),
    totalOutstandingPaise: Number(b?.total_outstanding_paise ?? 0),
    overdueRentPaise: Number(b?.overdue_rent_paise ?? 0),
    upcomingDuePaise: Number(b?.upcoming_due_paise ?? 0),
    partiallyPaidBillsCount: Number(b?.partially_paid_bills_count ?? 0),
    upcomingLeaseExpiries: expiringRes.rows.map((r) => ({
      leaseId: String(r.id),
      agreementNumber: String(r.agreement_number),
      endDate: String(r.end_date),
      propertyName: String(r.property_name),
      unitCode: String(r.unit_code),
      tenantName: r.tenant_name ? String(r.tenant_name) : null
    })),
    recentPayments: recentPaymentsRes.rows.map((r) => ({
      id: String(r.id),
      amountPaise: Number(r.amount_paise),
      paymentMethod: String(r.payment_method),
      paymentSource: String(r.payment_source),
      status: String(r.status),
      paidAt: String(r.paid_at),
      receiptNumber: r.receipt_number ? String(r.receipt_number) : null,
      propertyName: String(r.property_name),
      unitCode: String(r.unit_code),
      tenantName: r.tenant_name ? String(r.tenant_name) : null
    }))
  };
}

export async function getPropertyDashboard(ownerId: string, propertyId: string) {
  const detail = await getPropertyDetail(ownerId, propertyId);
  const db = await getDb();

  const unitsRes = await db.execute({
    sql: `SELECT
            ru.*,
            tr.id AS active_tenancy_id,
            tr.tenant_id AS active_tenant_id,
            tp.full_name AS active_tenant_name,
            u.phone AS active_tenant_phone,
            inv.invitation_code AS active_invitation_code,
            (
              SELECT b.status FROM bills b
              WHERE b.unit_id = ru.id AND b.status NOT IN ('DRAFT', 'CANCELLED')
              ORDER BY b.due_date DESC LIMIT 1
            ) AS latest_bill_status,
            (
              SELECT COALESCE(SUM(b.balance_paise), 0) FROM bills b
              WHERE b.unit_id = ru.id AND b.status IN ('PUBLISHED', 'PARTIALLY_PAID', 'OVERDUE')
            ) AS unit_outstanding_paise,
            (
              SELECT b.due_date FROM bills b
              WHERE b.unit_id = ru.id AND b.status IN ('PUBLISHED', 'PARTIALLY_PAID', 'OVERDUE')
              ORDER BY b.due_date ASC LIMIT 1
            ) AS next_due_date
          FROM rental_units ru
          LEFT JOIN tenancy_records tr ON tr.unit_id = ru.id AND tr.status IN ('ACTIVE', 'MOVING_OUT')
          LEFT JOIN tenant_profiles tp ON tp.user_id = tr.tenant_id
          LEFT JOIN users u ON u.id = tr.tenant_id
          LEFT JOIN invitations inv ON inv.unit_id = ru.id AND inv.status = 'ACTIVE'
          WHERE ru.property_id = ? AND ru.owner_id = ? AND ru.occupancy_status != 'ARCHIVED'
          ORDER BY ru.unit_code ASC;`,
    args: [propertyId, ownerId]
  });

  const financialsRes = await db.execute({
    sql: `SELECT
            COALESCE(SUM(CASE WHEN status NOT IN ('DRAFT', 'CANCELLED') THEN total_amount_paise ELSE 0 END), 0) AS billed_paise,
            COALESCE(SUM(CASE WHEN status NOT IN ('DRAFT', 'CANCELLED') THEN paid_amount_paise ELSE 0 END), 0) AS collected_paise,
            COALESCE(SUM(CASE WHEN status IN ('PUBLISHED', 'PARTIALLY_PAID', 'OVERDUE') THEN balance_paise ELSE 0 END), 0) AS outstanding_paise
          FROM bills
          WHERE property_id = ? AND owner_id = ?;`,
    args: [propertyId, ownerId]
  });

  const expensesRes = await db.execute({
    sql: `SELECT COALESCE(SUM(amount_paise), 0) AS total_expenses_paise
          FROM expenses WHERE property_id = ? AND owner_id = ?;`,
    args: [propertyId, ownerId]
  });

  const paymentsRes = await db.execute({
    sql: `SELECT pay.id, pay.amount_paise, pay.payment_method, pay.status, pay.paid_at, pay.receipt_number, tp.full_name AS tenant_name
          FROM payments pay
          JOIN bills b ON b.id = pay.bill_id
          LEFT JOIN tenant_profiles tp ON tp.user_id = pay.tenant_id
          WHERE b.property_id = ? AND b.owner_id = ?
          ORDER BY pay.paid_at DESC
          LIMIT 10;`,
    args: [propertyId, ownerId]
  });

  const unitCards = unitsRes.rows.map((u) => ({
    id: String(u.id),
    unitCategory: String(u.unit_category),
    unitCode: String(u.unit_code),
    floorLabel: u.floor_label ? String(u.floor_label) : null,
    areaValue: u.area_value !== null ? Number(u.area_value) : null,
    areaUnit: u.area_unit ? String(u.area_unit) : null,
    monthlyRentPaise: Number(u.monthly_rent_paise),
    securityDepositPaise: Number(u.security_deposit_paise),
    occupancyStatus: String(u.occupancy_status),
    activeTenancyId: u.active_tenancy_id ? String(u.active_tenancy_id) : null,
    tenantName: u.active_tenant_name ? String(u.active_tenant_name) : null,
    tenantPhone: u.active_tenant_phone ? String(u.active_tenant_phone) : null,
    activeInvitationCode: u.active_invitation_code ? String(u.active_invitation_code) : null,
    latestBillStatus: u.latest_bill_status ? String(u.latest_bill_status) : null,
    outstandingBalancePaise: Number(u.unit_outstanding_paise ?? 0),
    nextDueDate: u.next_due_date ? String(u.next_due_date) : null
  }));

  const occupiedUnits = unitCards.filter((u) => u.occupancyStatus === 'OCCUPIED').length;
  const vacantUnits = unitCards.filter((u) => u.occupancyStatus === 'VACANT').length;
  const fin = financialsRes.rows[0];

  return {
    property: detail,
    stats: {
      totalUnits: unitCards.length,
      occupiedUnits,
      vacantUnits,
      totalBilledPaise: Number(fin?.billed_paise ?? 0),
      totalCollectedPaise: Number(fin?.collected_paise ?? 0),
      totalOutstandingPaise: Number(fin?.outstanding_paise ?? 0),
      totalExpensesPaise: Number(expensesRes.rows[0]?.total_expenses_paise ?? 0)
    },
    units: unitCards,
    recentPayments: paymentsRes.rows.map((r) => ({
      id: String(r.id),
      amountPaise: Number(r.amount_paise),
      paymentMethod: String(r.payment_method),
      status: String(r.status),
      paidAt: String(r.paid_at),
      receiptNumber: r.receipt_number ? String(r.receipt_number) : null,
      tenantName: r.tenant_name ? String(r.tenant_name) : null
    }))
  };
}
