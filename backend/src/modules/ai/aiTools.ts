import { getDb } from '../../config/database.js';
import { formatInrFromPaise } from '../../utils/money.js';
import { getExpenseSummary } from '../expenses/expenses.service.js';
import { getOwnerPortfolioOverview } from '../properties/properties.service.js';
import {
  getLeaseExpiryReport,
  getOutstandingAndOverdueReport,
  getPropertyRevenueReport
} from '../reports/reports.service.js';
import { listTenantBills } from '../bills/bills.service.js';
import { listTenantDeposits } from '../deposits/deposits.service.js';
import { listTenantTenancies } from '../tenancies/tenancies.service.js';

export interface AiActor {
  userId: string;
  role: 'OWNER' | 'TENANT';
}

export interface AiToolExecutionResult {
  toolName: string;
  data: Record<string, unknown>;
}

/**
 * Strictly permission-scoped read-only tools for the AI assistant.
 * Never accepts raw SQL and never crosses Owner or Tenant boundaries.
 */
export async function executeOwnerPortfolioTool(ownerId: string, query: string): Promise<{
  toolsCalled: string[];
  answer: string;
  structuredData: Record<string, unknown>;
  draftedAction?: {
    actionType: 'DRAFT_REMINDER' | 'DRAFT_MESSAGE';
    payload: Record<string, unknown>;
  };
}> {
  const q = query.toLowerCase();
  const db = await getDb();
  const toolsCalled: string[] = [];
  const structuredData: Record<string, unknown> = {};

  if (q.includes('draft') && (q.includes('reminder') || q.includes('message'))) {
    toolsCalled.push('get_outstanding_and_overdue');
    const out = await getOutstandingAndOverdueReport(ownerId, {});
    const target = out.items[0];
    const messageBody = target
      ? `Hello ${target.tenantName ?? 'Tenant'}, friendly reminder that bill ${target.billNumber} for ${target.propertyName} (${target.unitCode}) has an outstanding balance of ${formatInrFromPaise(target.balancePaise)} due on ${target.dueDate}.`
      : 'Hello, this is a courtesy rent reminder from Aashrya Hub.';

    structuredData.outstandingCount = out.items.length;
    structuredData.draftPreview = messageBody;

    return {
      toolsCalled,
      answer: target
        ? `Drafted a rent reminder for ${target.tenantName ?? 'the tenant'} (${target.billNumber}, balance ${formatInrFromPaise(target.balancePaise)}). Review and approve before sending.`
        : 'All published bills are settled; drafted a general message template for your review.',
      structuredData,
      draftedAction: {
        actionType: q.includes('reminder') ? 'DRAFT_REMINDER' : 'DRAFT_MESSAGE',
        payload: {
          billId: target?.billId ?? null,
          propertyName: target?.propertyName ?? null,
          unitCode: target?.unitCode ?? null,
          messageBody
        }
      }
    };
  }

  if (q.includes('vacant') || q.includes('shop') || q.includes('empty')) {
    toolsCalled.push('get_vacant_units');
    const res = await db.execute({
      sql: `SELECT p.name AS property_name, p.category, ru.id, ru.unit_code, ru.unit_category, ru.monthly_rent_paise, ru.area_value, ru.area_unit
            FROM rental_units ru
            JOIN properties p ON p.id = ru.property_id
            WHERE ru.owner_id = ? AND p.status = 'ACTIVE' AND ru.occupancy_status = 'VACANT'
            ORDER BY p.category, p.name, ru.unit_code;`,
      args: [ownerId]
    });
    const vacantUnits = res.rows.map((r) => ({
      unitId: String(r.id),
      propertyName: String(r.property_name),
      propertyCategory: String(r.category),
      unitCode: String(r.unit_code),
      monthlyRentPaise: Number(r.monthly_rent_paise),
      monthlyRentFormatted: formatInrFromPaise(Number(r.monthly_rent_paise)),
      areaValue: r.area_value !== null ? Number(r.area_value) : null,
      areaUnit: r.area_unit ? String(r.area_unit) : null
    }));
    structuredData.vacantUnits = vacantUnits;
    const summary =
      vacantUnits.length === 0
        ? 'You currently have no vacant rental units.'
        : `You have ${vacantUnits.length} vacant unit(s): ${vacantUnits.map((u) => `${u.propertyName} — ${u.unitCode} (${u.monthlyRentFormatted}/mo)`).join('; ')}.`;
    return { toolsCalled, answer: summary, structuredData };
  }

  if (q.includes('warehouse') || q.includes('godown') || q.includes('area')) {
    toolsCalled.push('get_warehouse_areas');
    const res = await db.execute({
      sql: `SELECT p.id, p.name, wd.total_area, wd.available_area, wd.leased_area, wd.measurement_unit
            FROM properties p
            JOIN warehouse_details wd ON wd.property_id = p.id
            WHERE p.owner_id = ? AND p.category = 'WAREHOUSE' AND p.status = 'ACTIVE';`,
      args: [ownerId]
    });
    const warehouses = res.rows.map((r) => ({
      propertyId: String(r.id),
      name: String(r.name),
      totalArea: Number(r.total_area),
      availableArea: Number(r.available_area),
      leasedArea: Number(r.leased_area),
      unit: String(r.measurement_unit)
    }));
    structuredData.warehouses = warehouses;
    const answer =
      warehouses.length === 0
        ? 'You do not have any active warehouse properties.'
        : warehouses
            .map((w) => `${w.name}: ${w.availableArea} ${w.unit} available out of ${w.totalArea} ${w.unit} (${w.leasedArea} ${w.unit} leased).`)
            .join(' ');
    return { toolsCalled, answer, structuredData };
  }

  if (q.includes('pending') || q.includes('partial') || q.includes('overdue') || q.includes('outstanding')) {
    toolsCalled.push('get_outstanding_and_overdue');
    const out = await getOutstandingAndOverdueReport(ownerId, {});
    structuredData.outstanding = out;
    const filtered = q.includes('partial') ? out.items.filter((i) => i.status === 'PARTIALLY_PAID') : out.items;
    const answer =
      filtered.length === 0
        ? 'No matching pending or partial payments were found.'
        : `${filtered.length} bill(s) totaling ${formatInrFromPaise(filtered.reduce((s, i) => s + i.balancePaise, 0))}: ${filtered.map((i) => `${i.tenantName ?? 'Tenant'} (${i.unitCode}, ${i.status}, balance ${formatInrFromPaise(i.balancePaise)})`).join('; ')}.`;
    return { toolsCalled, answer, structuredData };
  }

  if (q.includes('expire') || q.includes('expiry') || q.includes('agreement') || q.includes('lease')) {
    toolsCalled.push('get_lease_expiries');
    const exp = await getLeaseExpiryReport(ownerId, {});
    structuredData.leases = exp.items;
    const answer =
      exp.items.length === 0
        ? 'No active lease agreements with end dates found.'
        : `Found ${exp.items.length} lease agreement(s): ${exp.items.map((l) => `${l.agreementNumber} (${l.propertyName} ${l.unitCode}, ends ${l.endDate}, ${l.status})`).join('; ')}.`;
    return { toolsCalled, answer, structuredData };
  }

  if (q.includes('expense') || q.includes('maintenance')) {
    toolsCalled.push('get_expense_summary');
    const expSum = await getExpenseSummary(ownerId, {});
    structuredData.expenses = expSum;
    const answer = `Total recorded expenses: ${formatInrFromPaise(expSum.portfolioTotalPaise)} across ${expSum.byCategory.length} category(ies).`;
    return { toolsCalled, answer, structuredData };
  }

  if (q.includes('property-wise') || q.includes('revenue')) {
    toolsCalled.push('get_property_wise_revenue');
    const rev = await getPropertyRevenueReport(ownerId, {});
    structuredData.propertyRevenue = rev.properties;
    const answer =
      rev.properties.length === 0
        ? 'No properties found.'
        : rev.properties
            .map((p) => `${p.propertyName}: collected ${formatInrFromPaise(p.collectedPaise)}, expenses ${formatInrFromPaise(p.expensesPaise)}, net ${formatInrFromPaise(p.netOperatingPaise)}`)
            .join(' | ');
    return { toolsCalled, answer, structuredData };
  }

  // Default: consolidated portfolio & monthly financial performance summary
  toolsCalled.push('get_portfolio_overview', 'get_expense_summary');
  const [overview, expSum] = await Promise.all([
    getOwnerPortfolioOverview(ownerId, {}),
    getExpenseSummary(ownerId, {})
  ]);
  structuredData.portfolio = overview;
  structuredData.expenses = expSum;

  const answer = `Portfolio summary: ${overview.totalProperties} properties, ${overview.occupiedUnits}/${overview.totalUnits} units occupied. Collected ${formatInrFromPaise(overview.totalCollectedPaise)} out of ${formatInrFromPaise(overview.totalBilledPaise)} billed; outstanding ${formatInrFromPaise(overview.totalOutstandingPaise)}; recorded expenses ${formatInrFromPaise(expSum.portfolioTotalPaise)}.`;
  return { toolsCalled, answer, structuredData };
}

export async function executeTenantAssistantTool(tenantId: string, query: string): Promise<{
  toolsCalled: string[];
  answer: string;
  structuredData: Record<string, unknown>;
}> {
  const q = query.toLowerCase();
  const toolsCalled: string[] = [];
  const structuredData: Record<string, unknown> = {};

  if (q.includes('deposit')) {
    toolsCalled.push('get_my_deposits');
    const deposits = await listTenantDeposits(tenantId);
    structuredData.deposits = deposits;
    const answer =
      deposits.length === 0
        ? 'You do not have any security deposit records yet.'
        : deposits
            .map((d) => `${d.propertyName} (${d.unitCode}): held ${formatInrFromPaise(d.heldAmountPaise)}, available balance ${formatInrFromPaise(d.availableHeldPaise)} (${d.status}).`)
            .join(' ');
    return { toolsCalled, answer, structuredData };
  }

  if (q.includes('bill') || q.includes('due') || q.includes('rent') || q.includes('pay')) {
    toolsCalled.push('get_my_bills');
    const bills = await listTenantBills(tenantId);
    structuredData.bills = bills;
    const openBills = bills.filter((b) => b.balancePaise > 0);
    const answer =
      openBills.length === 0
        ? 'You have no pending rent bills.'
        : `You have ${openBills.length} open bill(s): ${openBills.map((b) => `${b.billNumber} (${b.propertyName} ${b.unitCode}, balance ${formatInrFromPaise(b.balancePaise)}, due ${b.dueDate})`).join('; ')}.`;
    return { toolsCalled, answer, structuredData };
  }

  toolsCalled.push('get_my_tenancies');
  const tenancies = await listTenantTenancies(tenantId);
  structuredData.tenancies = tenancies;
  const active = tenancies.find((t) => t.status === 'ACTIVE') ?? tenancies[0];
  const answer = active
    ? `Your tenancy at ${active.property.name} (${active.unit.unitCode}) is ${active.status}, monthly rent ${formatInrFromPaise(active.monthlyRentPaise)}, billing day ${active.billingDayOfMonth}.`
    : 'You do not have any active or past tenancies yet.';
  return { toolsCalled, answer, structuredData };
}
