-- ============================================================================
-- Aashrya Hub — Reusable Prepared Statement Queries (Reference Catalog)
-- ============================================================================

-- 1. Health & Schema Check
-- name: health_check
SELECT 1 AS ok, sqlite_version() AS sqlite_version;

-- 2. Owner Portfolio Summary (Strictly scoped by :owner_id)
-- name: get_owner_portfolio_summary
SELECT
  COUNT(DISTINCT p.id) AS total_properties,
  COUNT(DISTINCT ru.id) AS total_units,
  SUM(CASE WHEN ru.occupancy_status = 'OCCUPIED' THEN 1 ELSE 0 END) AS occupied_units,
  SUM(CASE WHEN ru.occupancy_status = 'VACANT' THEN 1 ELSE 0 END) AS vacant_units
FROM properties p
LEFT JOIN rental_units ru ON ru.property_id = p.id AND ru.occupancy_status != 'ARCHIVED'
WHERE p.owner_id = :owner_id AND p.status = 'ACTIVE';

-- 3. Warehouse Available Area Check (For serialized lease transaction)
-- name: get_warehouse_capacity_snapshot
SELECT
  wd.property_id,
  wd.total_area,
  wd.measurement_unit,
  COALESCE((
    SELECT SUM(COALESCE(tr.leased_area_value, ru.area_value, 0))
    FROM tenancy_records tr
    JOIN rental_units ru ON ru.id = tr.unit_id
    WHERE tr.property_id = wd.property_id
      AND tr.status IN ('ACTIVE', 'MOVING_OUT')
  ), 0) AS active_leased_area
FROM warehouse_details wd
JOIN properties p ON p.id = wd.property_id
WHERE wd.property_id = :property_id AND p.owner_id = :owner_id;

-- 4. Tenant Active Bills (Strictly scoped by :tenant_id)
-- name: get_tenant_bills
SELECT
  b.id,
  b.bill_number,
  b.due_date,
  b.total_amount_paise,
  b.paid_amount_paise,
  b.balance_paise,
  b.currency,
  b.status,
  p.name AS property_name,
  ru.unit_code
FROM bills b
JOIN properties p ON p.id = b.property_id
JOIN rental_units ru ON ru.id = b.unit_id
WHERE b.tenant_id = :tenant_id
ORDER BY b.due_date DESC;
