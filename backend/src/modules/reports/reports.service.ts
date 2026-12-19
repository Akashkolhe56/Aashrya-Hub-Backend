import { getDb } from '../../config/database.js';
import { formatInrFromPaise } from '../../utils/money.js';
import { renderReportPdf, rowsToCsv } from './reportExporters.js';

export interface ReportFilters {
  dateFrom?: string;
  dateTo?: string;
  propertyId?: string;
  paymentStatus?: string;
  year?: number;
}

export async function getRentCollectionReport(ownerId: string, filters: ReportFilters) {
  const db = await getDb();
  const conds = ["b.owner_id = ?", "b.status NOT IN ('DRAFT', 'CANCELLED')"];
  const args: string[] = [ownerId];

  if (filters.propertyId) {
    conds.push('b.property_id = ?');
    args.push(filters.propertyId);
  }
  if (filters.paymentStatus) {
    conds.push('b.status = ?');
    args.push(filters.paymentStatus);
  }
  if (filters.dateFrom) {
    conds.push('b.due_date >= ?');
    args.push(filters.dateFrom);
  }
  if (filters.dateTo) {
    conds.push('b.due_date <= ?');
    args.push(filters.dateTo);
  }
  if (filters.year) {
    conds.push("substr(b.due_date, 1, 4) = ?");
    args.push(String(filters.year));
  }

  const where = conds.join(' AND ');
  const monthlyRes = await db.execute({
    sql: `SELECT
            substr(b.due_date, 1, 7) AS month,
            COUNT(*) AS bills_count,
            COALESCE(SUM(b.total_amount_paise), 0) AS billed_paise,
            COALESCE(SUM(b.paid_amount_paise), 0) AS collected_paise,
            COALESCE(SUM(b.balance_paise), 0) AS outstanding_paise
          FROM bills b
          WHERE ${where}
          GROUP BY substr(b.due_date, 1, 7)
          ORDER BY month DESC;`,
    args
  });

  const annualRes = await db.execute({
    sql: `SELECT
            substr(b.due_date, 1, 4) AS year,
            COALESCE(SUM(b.total_amount_paise), 0) AS billed_paise,
            COALESCE(SUM(b.paid_amount_paise), 0) AS collected_paise,
            COALESCE(SUM(b.balance_paise), 0) AS outstanding_paise
          FROM bills b
          WHERE ${where}
          GROUP BY substr(b.due_date, 1, 4)
          ORDER BY year DESC;`,
    args
  });

  return {
    currency: 'INR',
    monthly: monthlyRes.rows.map((r) => ({
      month: String(r.month),
      billsCount: Number(r.bills_count),
      billedPaise: Number(r.billed_paise),
      collectedPaise: Number(r.collected_paise),
      outstandingPaise: Number(r.outstanding_paise)
    })),
    annual: annualRes.rows.map((r) => ({
      year: String(r.year),
      billedPaise: Number(r.billed_paise),
      collectedPaise: Number(r.collected_paise),
      outstandingPaise: Number(r.outstanding_paise)
    }))
  };
}

export async function getPropertyRevenueReport(ownerId: string, filters: ReportFilters) {
  const db = await getDb();
  const propConds = ['p.owner_id = ?'];
  const propArgs: string[] = [ownerId];
  if (filters.propertyId) {
    propConds.push('p.id = ?');
    propArgs.push(filters.propertyId);
  }

  const billDateConds: string[] = ["b.status NOT IN ('DRAFT', 'CANCELLED')"];
  const billArgs: string[] = [];
  if (filters.dateFrom) {
    billDateConds.push('b.due_date >= ?');
    billArgs.push(filters.dateFrom);
  }
  if (filters.dateTo) {
    billDateConds.push('b.due_date <= ?');
    billArgs.push(filters.dateTo);
  }

  const expDateConds: string[] = [];
  const expArgs: string[] = [];
  if (filters.dateFrom) {
    expDateConds.push('e.expense_date >= ?');
    expArgs.push(filters.dateFrom);
  }
  if (filters.dateTo) {
    expDateConds.push('e.expense_date <= ?');
    expArgs.push(filters.dateTo);
  }

  const propsRes = await db.execute({
    sql: `SELECT id, name, category FROM properties p WHERE ${propConds.join(' AND ')} ORDER BY p.name ASC;`,
    args: propArgs
  });

  const rows = [];
  for (const p of propsRes.rows) {
    const pid = String(p.id);
    const bRes = await db.execute({
      sql: `SELECT
              COALESCE(SUM(b.total_amount_paise), 0) AS billed_paise,
              COALESCE(SUM(b.paid_amount_paise), 0) AS collected_paise,
              COALESCE(SUM(b.balance_paise), 0) AS outstanding_paise
            FROM bills b
            WHERE b.property_id = ? AND b.owner_id = ? AND ${billDateConds.join(' AND ')};`,
      args: [pid, ownerId, ...billArgs]
    });

    const expWhere = ['e.property_id = ?', 'e.owner_id = ?', ...expDateConds].join(' AND ');
    const eRes = await db.execute({
      sql: `SELECT COALESCE(SUM(e.amount_paise), 0) AS expenses_paise FROM expenses e WHERE ${expWhere};`,
      args: [pid, ownerId, ...expArgs]
    });

    const billedPaise = Number(bRes.rows[0]?.billed_paise ?? 0);
    const collectedPaise = Number(bRes.rows[0]?.collected_paise ?? 0);
    const outstandingPaise = Number(bRes.rows[0]?.outstanding_paise ?? 0);
    const expensesPaise = Number(eRes.rows[0]?.expenses_paise ?? 0);

    rows.push({
      propertyId: pid,
      propertyName: String(p.name),
      category: String(p.category),
      billedPaise,
      collectedPaise,
      outstandingPaise,
      expensesPaise,
      netOperatingPaise: collectedPaise - expensesPaise
    });
  }

  return {
    currency: 'INR',
    note: 'Security deposits are accounted as liabilities and excluded from property revenue.',
    properties: rows
  };
}

export async function getTenantPaymentHistoryReport(ownerId: string, filters: ReportFilters) {
  const db = await getDb();
  const conds = ['pay.owner_id = ?'];
  const args: string[] = [ownerId];

  if (filters.propertyId) {
    conds.push('b.property_id = ?');
    args.push(filters.propertyId);
  }
  if (filters.dateFrom) {
    conds.push('substr(pay.paid_at, 1, 10) >= ?');
    args.push(filters.dateFrom);
  }
  if (filters.dateTo) {
    conds.push('substr(pay.paid_at, 1, 10) <= ?');
    args.push(filters.dateTo);
  }

  const res = await db.execute({
    sql: `SELECT pay.id, pay.amount_paise, pay.payment_source, pay.payment_method, pay.status, pay.paid_at, pay.receipt_number,
                 b.bill_number, p.name AS property_name, ru.unit_code, tp.full_name AS tenant_name
          FROM payments pay
          JOIN bills b ON b.id = pay.bill_id
          JOIN properties p ON p.id = b.property_id
          JOIN rental_units ru ON ru.id = b.unit_id
          LEFT JOIN tenant_profiles tp ON tp.user_id = pay.tenant_id
          WHERE ${conds.join(' AND ')}
          ORDER BY pay.paid_at DESC;`,
    args
  });

  return {
    currency: 'INR',
    items: res.rows.map((r) => ({
      paymentId: String(r.id),
      tenantName: r.tenant_name ? String(r.tenant_name) : null,
      propertyName: String(r.property_name),
      unitCode: String(r.unit_code),
      billNumber: String(r.bill_number),
      amountPaise: Number(r.amount_paise),
      paymentSource: String(r.payment_source),
      paymentMethod: String(r.payment_method),
      status: String(r.status),
      receiptNumber: r.receipt_number ? String(r.receipt_number) : null,
      paidAt: String(r.paid_at)
    }))
  };
}

export async function getOutstandingAndOverdueReport(ownerId: string, filters: ReportFilters) {
  const db = await getDb();
  const conds = ["b.owner_id = ?", "b.status IN ('PUBLISHED', 'PARTIALLY_PAID', 'OVERDUE')", 'b.balance_paise > 0'];
  const args: string[] = [ownerId];

  if (filters.propertyId) {
    conds.push('b.property_id = ?');
    args.push(filters.propertyId);
  }
  if (filters.paymentStatus) {
    conds.push('b.status = ?');
    args.push(filters.paymentStatus);
  }
  if (filters.dateFrom) {
    conds.push('b.due_date >= ?');
    args.push(filters.dateFrom);
  }
  if (filters.dateTo) {
    conds.push('b.due_date <= ?');
    args.push(filters.dateTo);
  }

  const res = await db.execute({
    sql: `SELECT b.id, b.bill_number, b.due_date, b.total_amount_paise, b.paid_amount_paise, b.balance_paise, b.status,
                 p.name AS property_name, ru.unit_code, tp.full_name AS tenant_name
          FROM bills b
          JOIN properties p ON p.id = b.property_id
          JOIN rental_units ru ON ru.id = b.unit_id
          LEFT JOIN tenant_profiles tp ON tp.user_id = b.tenant_id
          WHERE ${conds.join(' AND ')}
          ORDER BY b.due_date ASC;`,
    args
  });

  const items = res.rows.map((r) => ({
    billId: String(r.id),
    billNumber: String(r.bill_number),
    propertyName: String(r.property_name),
    unitCode: String(r.unit_code),
    tenantName: r.tenant_name ? String(r.tenant_name) : null,
    dueDate: String(r.due_date),
    totalAmountPaise: Number(r.total_amount_paise),
    paidAmountPaise: Number(r.paid_amount_paise),
    balancePaise: Number(r.balance_paise),
    status: String(r.status)
  }));

  return {
    currency: 'INR',
    totalOutstandingPaise: items.reduce((s, i) => s + i.balancePaise, 0),
    overdueCount: items.filter((i) => i.status === 'OVERDUE').length,
    partiallyPaidCount: items.filter((i) => i.status === 'PARTIALLY_PAID').length,
    items
  };
}

export async function getExpenseReport(ownerId: string, filters: ReportFilters) {
  const db = await getDb();
  const conds = ['e.owner_id = ?'];
  const args: string[] = [ownerId];

  if (filters.propertyId) {
    conds.push('e.property_id = ?');
    args.push(filters.propertyId);
  }
  if (filters.dateFrom) {
    conds.push('e.expense_date >= ?');
    args.push(filters.dateFrom);
  }
  if (filters.dateTo) {
    conds.push('e.expense_date <= ?');
    args.push(filters.dateTo);
  }

  const res = await db.execute({
    sql: `SELECT e.id, e.expense_date, e.amount_paise, e.description, e.payment_method,
                 ec.name AS category_name, COALESCE(p.name, 'Portfolio') AS property_name
          FROM expenses e
          JOIN expense_categories ec ON ec.id = e.category_id
          LEFT JOIN properties p ON p.id = e.property_id
          WHERE ${conds.join(' AND ')}
          ORDER BY e.expense_date DESC;`,
    args
  });

  const items = res.rows.map((r) => ({
    id: String(r.id),
    expenseDate: String(r.expense_date),
    propertyName: String(r.property_name),
    categoryName: String(r.category_name),
    amountPaise: Number(r.amount_paise),
    paymentMethod: String(r.payment_method),
    description: String(r.description)
  }));

  return {
    currency: 'INR',
    totalExpensesPaise: items.reduce((s, i) => s + i.amountPaise, 0),
    items
  };
}

export async function getDepositLiabilitiesReport(ownerId: string, filters: ReportFilters) {
  const db = await getDb();
  const conds = ['sd.owner_id = ?'];
  const args: string[] = [ownerId];
  if (filters.propertyId) {
    conds.push('tr.property_id = ?');
    args.push(filters.propertyId);
  }

  const res = await db.execute({
    sql: `SELECT sd.*, p.name AS property_name, ru.unit_code, tp.full_name AS tenant_name
          FROM security_deposits sd
          JOIN tenancy_records tr ON tr.id = sd.tenancy_id
          JOIN properties p ON p.id = tr.property_id
          JOIN rental_units ru ON ru.id = tr.unit_id
          LEFT JOIN tenant_profiles tp ON tp.user_id = sd.tenant_id
          WHERE ${conds.join(' AND ')}
          ORDER BY sd.created_at DESC;`,
    args
  });

  const items = res.rows.map((r) => {
    const held = Number(r.held_amount_paise);
    const deducted = Number(r.deducted_amount_paise);
    const refunded = Number(r.refunded_amount_paise);
    return {
      depositId: String(r.id),
      propertyName: String(r.property_name),
      unitCode: String(r.unit_code),
      tenantName: r.tenant_name ? String(r.tenant_name) : null,
      expectedPaise: Number(r.expected_amount_paise),
      heldPaise: held,
      deductedPaise: deducted,
      refundedPaise: refunded,
      netLiabilityPaise: Math.max(0, held - deducted - refunded),
      status: String(r.status)
    };
  });

  return {
    accountingClassification: 'LIABILITY',
    currency: 'INR',
    totalNetLiabilityPaise: items.reduce((s, i) => s + i.netLiabilityPaise, 0),
    items
  };
}

export async function getOccupancyReport(ownerId: string, filters: ReportFilters) {
  const db = await getDb();
  const conds = ["p.owner_id = ?", "p.status = 'ACTIVE'"];
  const args: string[] = [ownerId];
  if (filters.propertyId) {
    conds.push('p.id = ?');
    args.push(filters.propertyId);
  }

  const res = await db.execute({
    sql: `SELECT p.id, p.name, p.category,
                 COUNT(CASE WHEN ru.occupancy_status != 'ARCHIVED' THEN 1 END) AS total_units,
                 SUM(CASE WHEN ru.occupancy_status = 'OCCUPIED' THEN 1 ELSE 0 END) AS occupied_units,
                 SUM(CASE WHEN ru.occupancy_status = 'VACANT' THEN 1 ELSE 0 END) AS vacant_units,
                 wd.total_area, wd.leased_area, wd.available_area, wd.measurement_unit
          FROM properties p
          LEFT JOIN rental_units ru ON ru.property_id = p.id
          LEFT JOIN warehouse_details wd ON wd.property_id = p.id
          WHERE ${conds.join(' AND ')}
          GROUP BY p.id
          ORDER BY p.name ASC;`,
    args
  });

  const items = res.rows.map((r) => {
    const total = Number(r.total_units ?? 0);
    const occ = Number(r.occupied_units ?? 0);
    const rate = total > 0 ? Math.round((occ / total) * 10000) / 100 : 0;
    return {
      propertyId: String(r.id),
      propertyName: String(r.name),
      category: String(r.category),
      totalUnits: total,
      occupiedUnits: occ,
      vacantUnits: Number(r.vacant_units ?? 0),
      occupancyRatePercent: rate,
      warehouseTotalArea: r.total_area !== null ? Number(r.total_area) : null,
      warehouseLeasedArea: r.leased_area !== null ? Number(r.leased_area) : null,
      warehouseAvailableArea: r.available_area !== null ? Number(r.available_area) : null
    };
  });

  const sumTotal = items.reduce((s, i) => s + i.totalUnits, 0);
  const sumOcc = items.reduce((s, i) => s + i.occupiedUnits, 0);

  return {
    portfolioOccupancyPercent: sumTotal > 0 ? Math.round((sumOcc / sumTotal) * 10000) / 100 : 0,
    totalUnits: sumTotal,
    occupiedUnits: sumOcc,
    properties: items
  };
}

export async function getLeaseExpiryReport(ownerId: string, filters: ReportFilters) {
  const db = await getDb();
  const conds = ['la.owner_id = ?', 'la.end_date IS NOT NULL'];
  const args: string[] = [ownerId];
  if (filters.propertyId) {
    conds.push('tr.property_id = ?');
    args.push(filters.propertyId);
  }
  if (filters.dateFrom) {
    conds.push('la.end_date >= ?');
    args.push(filters.dateFrom);
  }
  if (filters.dateTo) {
    conds.push('la.end_date <= ?');
    args.push(filters.dateTo);
  }

  const res = await db.execute({
    sql: `SELECT la.id, la.agreement_number, la.start_date, la.end_date, la.status, la.monthly_rent_paise,
                 p.name AS property_name, ru.unit_code, tp.full_name AS tenant_name
          FROM lease_agreements la
          JOIN tenancy_records tr ON tr.id = la.tenancy_id
          JOIN properties p ON p.id = tr.property_id
          JOIN rental_units ru ON ru.id = tr.unit_id
          LEFT JOIN tenant_profiles tp ON tp.user_id = tr.tenant_id
          WHERE ${conds.join(' AND ')}
          ORDER BY la.end_date ASC;`,
    args
  });

  return {
    items: res.rows.map((r) => ({
      leaseId: String(r.id),
      agreementNumber: String(r.agreement_number),
      propertyName: String(r.property_name),
      unitCode: String(r.unit_code),
      tenantName: r.tenant_name ? String(r.tenant_name) : null,
      startDate: String(r.start_date),
      endDate: String(r.end_date),
      monthlyRentPaise: Number(r.monthly_rent_paise),
      status: String(r.status)
    }))
  };
}

export async function getMoveOutSettlementsReport(ownerId: string, filters: ReportFilters) {
  const db = await getDb();
  const conds = ['moi.owner_id = ?'];
  const args: string[] = [ownerId];
  if (filters.propertyId) {
    conds.push('tr.property_id = ?');
    args.push(filters.propertyId);
  }
  if (filters.dateFrom) {
    conds.push('moi.move_out_date >= ?');
    args.push(filters.dateFrom);
  }
  if (filters.dateTo) {
    conds.push('moi.move_out_date <= ?');
    args.push(filters.dateTo);
  }

  const res = await db.execute({
    sql: `SELECT moi.*, p.name AS property_name, ru.unit_code, tp.full_name AS tenant_name
          FROM move_out_inspections moi
          JOIN tenancy_records tr ON tr.id = moi.tenancy_id
          JOIN properties p ON p.id = tr.property_id
          JOIN rental_units ru ON ru.id = tr.unit_id
          LEFT JOIN tenant_profiles tp ON tp.user_id = tr.tenant_id
          WHERE ${conds.join(' AND ')}
          ORDER BY moi.move_out_date DESC;`,
    args
  });

  return {
    currency: 'INR',
    items: res.rows.map((r) => ({
      tenancyId: String(r.tenancy_id),
      propertyName: String(r.property_name),
      unitCode: String(r.unit_code),
      tenantName: r.tenant_name ? String(r.tenant_name) : null,
      moveOutDate: String(r.move_out_date),
      pendingRentPaise: Number(r.pending_rent_paise),
      extraChargesPaise: Number(r.extra_charges_paise),
      damageChargesPaise: Number(r.damage_charges_paise),
      depositDeductionPaise: Number(r.deposit_deduction_paise),
      depositRefundPaise: Number(r.deposit_refund_paise),
      finalSettlementPaise: Number(r.final_settlement_paise)
    }))
  };
}

export async function exportOwnerReport(
  ownerId: string,
  reportType: string,
  format: 'csv' | 'pdf',
  filters: ReportFilters
): Promise<{ filename: string; contentType: string; content: Buffer | string }> {
  let title = '';
  let headers: string[] = [];
  let rows: Array<Array<unknown>> = [];

  if (reportType === 'rent_collection') {
    title = 'Rent Collection Report';
    const d = await getRentCollectionReport(ownerId, filters);
    headers = ['Month', 'Bills', 'Billed', 'Collected', 'Outstanding'];
    rows = d.monthly.map((m) => [
      m.month,
      m.billsCount,
      formatInrFromPaise(m.billedPaise),
      formatInrFromPaise(m.collectedPaise),
      formatInrFromPaise(m.outstandingPaise)
    ]);
  } else if (reportType === 'property_revenue') {
    title = 'Property-Wise Revenue Report';
    const d = await getPropertyRevenueReport(ownerId, filters);
    headers = ['Property', 'Category', 'Billed', 'Collected', 'Expenses', 'Net Operating'];
    rows = d.properties.map((p) => [
      p.propertyName,
      p.category,
      formatInrFromPaise(p.billedPaise),
      formatInrFromPaise(p.collectedPaise),
      formatInrFromPaise(p.expensesPaise),
      formatInrFromPaise(p.netOperatingPaise)
    ]);
  } else if (reportType === 'outstanding') {
    title = 'Outstanding & Overdue Rent Report';
    const d = await getOutstandingAndOverdueReport(ownerId, filters);
    headers = ['Bill #', 'Property', 'Unit', 'Tenant', 'Due Date', 'Status', 'Balance'];
    rows = d.items.map((i) => [
      i.billNumber,
      i.propertyName,
      i.unitCode,
      i.tenantName ?? '-',
      i.dueDate,
      i.status,
      formatInrFromPaise(i.balancePaise)
    ]);
  } else if (reportType === 'expenses') {
    title = 'Expenses Report';
    const d = await getExpenseReport(ownerId, filters);
    headers = ['Date', 'Property', 'Category', 'Method', 'Amount', 'Description'];
    rows = d.items.map((e) => [
      e.expenseDate,
      e.propertyName,
      e.categoryName,
      e.paymentMethod,
      formatInrFromPaise(e.amountPaise),
      e.description
    ]);
  } else if (reportType === 'deposit_liabilities') {
    title = 'Security Deposit Liabilities Report';
    const d = await getDepositLiabilitiesReport(ownerId, filters);
    headers = ['Property', 'Unit', 'Tenant', 'Held', 'Deducted', 'Refunded', 'Net Liability', 'Status'];
    rows = d.items.map((i) => [
      i.propertyName,
      i.unitCode,
      i.tenantName ?? '-',
      formatInrFromPaise(i.heldPaise),
      formatInrFromPaise(i.deductedPaise),
      formatInrFromPaise(i.refundedPaise),
      formatInrFromPaise(i.netLiabilityPaise),
      i.status
    ]);
  } else if (reportType === 'occupancy') {
    title = 'Occupancy Rate Report';
    const d = await getOccupancyReport(ownerId, filters);
    headers = ['Property', 'Category', 'Total Units', 'Occupied', 'Vacant', 'Occupancy %'];
    rows = d.properties.map((p) => [p.propertyName, p.category, p.totalUnits, p.occupiedUnits, p.vacantUnits, `${p.occupancyRatePercent}%`]);
  } else if (reportType === 'lease_expiries') {
    title = 'Lease Expiry Report';
    const d = await getLeaseExpiryReport(ownerId, filters);
    headers = ['Agreement #', 'Property', 'Unit', 'Tenant', 'End Date', 'Status'];
    rows = d.items.map((i) => [i.agreementNumber, i.propertyName, i.unitCode, i.tenantName ?? '-', i.endDate, i.status]);
  } else {
    title = 'Move-Out Settlements Report';
    const d = await getMoveOutSettlementsReport(ownerId, filters);
    headers = ['Property', 'Unit', 'Tenant', 'Move-Out Date', 'Deduction', 'Refund', 'Net Settlement'];
    rows = d.items.map((i) => [
      i.propertyName,
      i.unitCode,
      i.tenantName ?? '-',
      i.moveOutDate,
      formatInrFromPaise(i.depositDeductionPaise),
      formatInrFromPaise(i.depositRefundPaise),
      formatInrFromPaise(i.finalSettlementPaise)
    ]);
  }

  if (format === 'csv') {
    return {
      filename: `aashrya-${reportType}.csv`,
      contentType: 'text/csv; charset=utf-8',
      content: rowsToCsv(headers, rows)
    };
  }

  const pdfBuffer = await renderReportPdf({
    title,
    subtitle: `Filters: ${filters.dateFrom ?? 'Start'} to ${filters.dateTo ?? 'Present'}`,
    headers,
    rows
  });

  return {
    filename: `aashrya-${reportType}.pdf`,
    contentType: 'application/pdf',
    content: pdfBuffer
  };
}

// ----------------------------------------------------------------------------
// Super Admin Platform & Subscription Reports (Flow A only)
// ----------------------------------------------------------------------------

export async function getAdminPlatformOverview() {
  const db = await getDb();

  const [usersRes, propsRes, unitsRes, subsRes, subRevRes, gwRes, ticketsRes] = await Promise.all([
    db.execute(`SELECT role, COUNT(*) AS cnt FROM users GROUP BY role;`),
    db.execute(`SELECT category, COUNT(*) AS cnt FROM properties WHERE status = 'ACTIVE' GROUP BY category;`),
    db.execute(`SELECT COUNT(*) AS cnt FROM rental_units WHERE occupancy_status != 'ARCHIVED';`),
    db.execute(`SELECT status, COUNT(*) AS cnt FROM subscriptions GROUP BY status;`),
    db.execute(`SELECT COALESCE(SUM(amount_paise), 0) AS total_rev_paise FROM subscription_payments WHERE status = 'CONFIRMED';`),
    db.execute(`SELECT onboarding_status, COUNT(*) AS cnt FROM gateway_accounts GROUP BY onboarding_status;`),
    db.execute(`SELECT status, COUNT(*) AS cnt FROM support_tickets GROUP BY status;`)
  ]);

  const roleCounts = new Map(usersRes.rows.map((r) => [String(r.role), Number(r.cnt)]));
  const propCounts = new Map(propsRes.rows.map((r) => [String(r.category), Number(r.cnt)]));
  const subCounts = new Map(subsRes.rows.map((r) => [String(r.status), Number(r.cnt)]));
  const gwCounts = Object.fromEntries(gwRes.rows.map((r) => [String(r.onboarding_status), Number(r.cnt)]));
  const ticketCounts = Object.fromEntries(ticketsRes.rows.map((r) => [String(r.status), Number(r.cnt)]));

  const residential = propCounts.get('RESIDENTIAL') ?? 0;
  const commercial = propCounts.get('COMMERCIAL') ?? 0;
  const warehouse = propCounts.get('WAREHOUSE') ?? 0;

  return {
    totalOwners: roleCounts.get('OWNER') ?? 0,
    totalTenants: roleCounts.get('TENANT') ?? 0,
    totalProperties: residential + commercial + warehouse,
    propertiesByCategory: { residential, commercial, warehouse },
    totalRentalUnits: Number(unitsRes.rows[0]?.cnt ?? 0),
    activeSubscriptions: subCounts.get('ACTIVE') ?? 0,
    expiredSubscriptions: subCounts.get('EXPIRED') ?? 0,
    platformSubscriptionRevenuePaise: Number(subRevRes.rows[0]?.total_rev_paise ?? 0),
    currency: 'INR',
    gatewayOnboardingStats: gwCounts,
    supportTicketsStats: ticketCounts
  };
}

export async function getAdminSubscriptionRevenueReport() {
  const db = await getDb();
  const res = await db.execute(
    `SELECT sp.code AS plan_code, sp.name AS plan_name,
            COUNT(pay.id) AS payments_count,
            COALESCE(SUM(pay.amount_paise), 0) AS revenue_paise
     FROM subscription_plans sp
     LEFT JOIN subscription_orders ord ON ord.plan_id = sp.id
     LEFT JOIN subscription_payments pay ON pay.subscription_order_id = ord.id AND pay.status = 'CONFIRMED'
     GROUP BY sp.id
     ORDER BY sp.sort_order ASC;`
  );

  return {
    currency: 'INR',
    byPlan: res.rows.map((r) => ({
      planCode: String(r.plan_code),
      planName: String(r.plan_name),
      paymentsCount: Number(r.payments_count),
      revenuePaise: Number(r.revenue_paise)
    }))
  };
}
