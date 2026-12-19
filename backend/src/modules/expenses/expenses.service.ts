import crypto from 'node:crypto';
import { getDb } from '../../config/database.js';
import { recordAuditLog } from '../../services/audit.service.js';
import { ConflictError, NotFoundError } from '../../utils/appError.js';
import { buildPaginationMeta } from '../../utils/pagination.js';

const SYSTEM_EXPENSE_CATEGORIES: Array<[string, string, string]> = [
  ['expcat_repairs', 'REPAIRS', 'Repairs'],
  ['expcat_maintenance', 'MAINTENANCE', 'Maintenance'],
  ['expcat_electricity', 'ELECTRICITY', 'Electricity'],
  ['expcat_water', 'WATER', 'Water'],
  ['expcat_tax', 'PROPERTY_TAX', 'Property Tax'],
  ['expcat_insurance', 'INSURANCE', 'Insurance'],
  ['expcat_cleaning', 'CLEANING', 'Cleaning'],
  ['expcat_staff', 'STAFF', 'Staff Expenses'],
  ['expcat_other', 'OTHER', 'Other Costs']
];

export async function listExpenseCategories(ownerId: string) {
  const db = await getDb();
  let res = await db.execute({
    sql: `SELECT * FROM expense_categories
          WHERE owner_id IS NULL OR owner_id = ?
          ORDER BY is_system DESC, name ASC;`,
    args: [ownerId]
  });

  if (res.rows.length === 0) {
    for (const [id, code, name] of SYSTEM_EXPENSE_CATEGORIES) {
      await db.execute({
        sql: `INSERT OR IGNORE INTO expense_categories (id, owner_id, code, name, is_system) VALUES (?, NULL, ?, ?, 1);`,
        args: [id, code, name]
      });
    }
    res = await db.execute({
      sql: `SELECT * FROM expense_categories
            WHERE owner_id IS NULL OR owner_id = ?
            ORDER BY is_system DESC, name ASC;`,
      args: [ownerId]
    });
  }

  return res.rows.map((r) => ({
    id: String(r.id),
    code: String(r.code),
    name: String(r.name),
    isSystem: Number(r.is_system) === 1
  }));
}

export async function createCustomExpenseCategory(ownerId: string, input: { code: string; name: string }) {
  const db = await getDb();
  const dup = await db.execute({
    sql: 'SELECT id FROM expense_categories WHERE (owner_id IS NULL OR owner_id = ?) AND code = ? LIMIT 1;',
    args: [ownerId, input.code]
  });
  if (dup.rows.length > 0) {
    throw new ConflictError(`Expense category code ${input.code} already exists`, undefined, 'CATEGORY_EXISTS');
  }

  const id = `expcat_${crypto.randomUUID()}`;
  await db.execute({
    sql: `INSERT INTO expense_categories (id, owner_id, code, name, is_system) VALUES (?, ?, ?, ?, 0);`,
    args: [id, ownerId, input.code, input.name]
  });
  return { id, code: input.code, name: input.name, isSystem: false };
}

export async function createExpense(
  ownerId: string,
  input: {
    propertyId?: string;
    unitId?: string;
    maintenanceRequestId?: string;
    categoryId: string;
    amountPaise: number;
    expenseDate: string;
    description: string;
    paymentMethod: string;
    receiptDocumentId?: string;
  }
) {
  const db = await getDb();

  const catRes = await db.execute({
    sql: 'SELECT id FROM expense_categories WHERE id = ? AND (owner_id IS NULL OR owner_id = ?) LIMIT 1;',
    args: [input.categoryId, ownerId]
  });
  if (catRes.rows.length === 0) {
    throw new NotFoundError('Expense category not found', 'EXPENSE_CATEGORY_NOT_FOUND');
  }

  let propertyId = input.propertyId ?? null;
  if (propertyId) {
    const p = await db.execute({
      sql: 'SELECT id FROM properties WHERE id = ? AND owner_id = ? LIMIT 1;',
      args: [propertyId, ownerId]
    });
    if (p.rows.length === 0) throw new NotFoundError('Property not found', 'PROPERTY_NOT_FOUND');
  }

  if (input.unitId) {
    const u = await db.execute({
      sql: 'SELECT property_id FROM rental_units WHERE id = ? AND owner_id = ? LIMIT 1;',
      args: [input.unitId, ownerId]
    });
    if (u.rows.length === 0) throw new NotFoundError('Unit not found', 'UNIT_NOT_FOUND');
    propertyId = propertyId ?? String(u.rows[0]!.property_id);
  }

  if (input.maintenanceRequestId) {
    const m = await db.execute({
      sql: 'SELECT property_id FROM maintenance_requests WHERE id = ? AND owner_id = ? LIMIT 1;',
      args: [input.maintenanceRequestId, ownerId]
    });
    if (m.rows.length === 0) throw new NotFoundError('Maintenance request not found', 'MAINTENANCE_NOT_FOUND');
    propertyId = propertyId ?? String(m.rows[0]!.property_id);
  }

  const expenseId = `exp_${crypto.randomUUID()}`;
  const nowIso = new Date().toISOString();

  await db.execute({
    sql: `INSERT INTO expenses
      (id, owner_id, property_id, unit_id, maintenance_request_id, category_id, amount_paise, currency, expense_date, description, payment_method, receipt_document_id, created_by_user_id, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'INR', ?, ?, ?, ?, ?, ?, ?);`,
    args: [
      expenseId,
      ownerId,
      propertyId,
      input.unitId ?? null,
      input.maintenanceRequestId ?? null,
      input.categoryId,
      input.amountPaise,
      input.expenseDate,
      input.description,
      input.paymentMethod,
      input.receiptDocumentId ?? null,
      ownerId,
      nowIso,
      nowIso
    ]
  });

  await recordAuditLog({
    actorUserId: ownerId,
    actorRole: 'OWNER',
    ownerScopeId: ownerId,
    action: 'EXPENSE_RECORDED',
    entityType: 'expense',
    entityId: expenseId,
    metadata: { amountPaise: input.amountPaise, propertyId }
  });

  return getExpenseDetail(ownerId, expenseId);
}

export async function getExpenseDetail(ownerId: string, expenseId: string) {
  const db = await getDb();
  const res = await db.execute({
    sql: `SELECT e.*, ec.code AS category_code, ec.name AS category_name, p.name AS property_name, ru.unit_code
          FROM expenses e
          JOIN expense_categories ec ON ec.id = e.category_id
          LEFT JOIN properties p ON p.id = e.property_id
          LEFT JOIN rental_units ru ON ru.id = e.unit_id
          WHERE e.id = ? AND e.owner_id = ? LIMIT 1;`,
    args: [expenseId, ownerId]
  });
  const r = res.rows[0];
  if (!r) {
    throw new NotFoundError('Expense record not found', 'EXPENSE_NOT_FOUND');
  }
  return {
    id: String(r.id),
    propertyId: r.property_id ? String(r.property_id) : null,
    propertyName: r.property_name ? String(r.property_name) : null,
    unitId: r.unit_id ? String(r.unit_id) : null,
    unitCode: r.unit_code ? String(r.unit_code) : null,
    maintenanceRequestId: r.maintenance_request_id ? String(r.maintenance_request_id) : null,
    categoryId: String(r.category_id),
    categoryCode: String(r.category_code),
    categoryName: String(r.category_name),
    amountPaise: Number(r.amount_paise),
    currency: String(r.currency),
    expenseDate: String(r.expense_date),
    description: String(r.description),
    paymentMethod: String(r.payment_method),
    receiptDocumentId: r.receipt_document_id ? String(r.receipt_document_id) : null,
    createdAt: String(r.created_at)
  };
}

export async function listOwnerExpenses(
  ownerId: string,
  filters: {
    page: number;
    limit: number;
    propertyId?: string;
    categoryId?: string;
    dateFrom?: string;
    dateTo?: string;
  }
) {
  const db = await getDb();
  const conds = ['e.owner_id = ?'];
  const args: Array<string | number> = [ownerId];

  if (filters.propertyId) {
    conds.push('e.property_id = ?');
    args.push(filters.propertyId);
  }
  if (filters.categoryId) {
    conds.push('e.category_id = ?');
    args.push(filters.categoryId);
  }
  if (filters.dateFrom) {
    conds.push('e.expense_date >= ?');
    args.push(filters.dateFrom);
  }
  if (filters.dateTo) {
    conds.push('e.expense_date <= ?');
    args.push(filters.dateTo);
  }

  const where = conds.join(' AND ');
  const countRes = await db.execute({
    sql: `SELECT COUNT(*) AS total, COALESCE(SUM(e.amount_paise), 0) AS total_amount_paise FROM expenses e WHERE ${where};`,
    args
  });
  const total = Number(countRes.rows[0]?.total ?? 0);
  const totalAmountPaise = Number(countRes.rows[0]?.total_amount_paise ?? 0);
  const offset = (filters.page - 1) * filters.limit;

  const rowsRes = await db.execute({
    sql: `SELECT e.*, ec.code AS category_code, ec.name AS category_name, p.name AS property_name, ru.unit_code
          FROM expenses e
          JOIN expense_categories ec ON ec.id = e.category_id
          LEFT JOIN properties p ON p.id = e.property_id
          LEFT JOIN rental_units ru ON ru.id = e.unit_id
          WHERE ${where}
          ORDER BY e.expense_date DESC, e.created_at DESC
          LIMIT ? OFFSET ?;`,
    args: [...args, filters.limit, offset]
  });

  return {
    totalAmountPaise,
    currency: 'INR',
    items: rowsRes.rows.map((r) => ({
      id: String(r.id),
      propertyId: r.property_id ? String(r.property_id) : null,
      propertyName: r.property_name ? String(r.property_name) : null,
      unitId: r.unit_id ? String(r.unit_id) : null,
      unitCode: r.unit_code ? String(r.unit_code) : null,
      categoryId: String(r.category_id),
      categoryCode: String(r.category_code),
      categoryName: String(r.category_name),
      amountPaise: Number(r.amount_paise),
      expenseDate: String(r.expense_date),
      description: String(r.description),
      paymentMethod: String(r.payment_method)
    })),
    pagination: buildPaginationMeta(filters.page, filters.limit, total)
  };
}

export async function getExpenseSummary(ownerId: string, filters: { dateFrom?: string; dateTo?: string }) {
  const db = await getDb();
  const conds = ['e.owner_id = ?'];
  const args: string[] = [ownerId];
  if (filters.dateFrom) {
    conds.push('e.expense_date >= ?');
    args.push(filters.dateFrom);
  }
  if (filters.dateTo) {
    conds.push('e.expense_date <= ?');
    args.push(filters.dateTo);
  }
  const where = conds.join(' AND ');

  const [byProp, byCat] = await Promise.all([
    db.execute({
      sql: `SELECT e.property_id, COALESCE(p.name, 'Portfolio / General') AS property_name, SUM(e.amount_paise) AS total_paise, COUNT(*) AS count
            FROM expenses e
            LEFT JOIN properties p ON p.id = e.property_id
            WHERE ${where}
            GROUP BY e.property_id, property_name
            ORDER BY total_paise DESC;`,
      args
    }),
    db.execute({
      sql: `SELECT ec.id AS category_id, ec.name AS category_name, SUM(e.amount_paise) AS total_paise, COUNT(*) AS count
            FROM expenses e
            JOIN expense_categories ec ON ec.id = e.category_id
            WHERE ${where}
            GROUP BY ec.id, ec.name
            ORDER BY total_paise DESC;`,
      args
    })
  ]);

  const portfolioTotalPaise = byCat.rows.reduce((sum, r) => sum + Number(r.total_paise), 0);

  return {
    currency: 'INR',
    portfolioTotalPaise,
    byProperty: byProp.rows.map((r) => ({
      propertyId: r.property_id ? String(r.property_id) : null,
      propertyName: String(r.property_name),
      totalPaise: Number(r.total_paise),
      count: Number(r.count)
    })),
    byCategory: byCat.rows.map((r) => ({
      categoryId: String(r.category_id),
      categoryName: String(r.category_name),
      totalPaise: Number(r.total_paise),
      count: Number(r.count)
    }))
  };
}

export async function updateExpense(ownerId: string, expenseId: string, input: Record<string, unknown>) {
  await getExpenseDetail(ownerId, expenseId);
  const db = await getDb();
  const nowIso = new Date().toISOString();

  await db.execute({
    sql: `UPDATE expenses SET
            category_id = COALESCE(?, category_id),
            amount_paise = COALESCE(?, amount_paise),
            expense_date = COALESCE(?, expense_date),
            description = COALESCE(?, description),
            payment_method = COALESCE(?, payment_method),
            updated_at = ?
          WHERE id = ? AND owner_id = ?;`,
    args: [
      (input.categoryId as string | undefined) ?? null,
      (input.amountPaise as number | undefined) ?? null,
      (input.expenseDate as string | undefined) ?? null,
      (input.description as string | undefined) ?? null,
      (input.paymentMethod as string | undefined) ?? null,
      nowIso,
      expenseId,
      ownerId
    ]
  });

  return getExpenseDetail(ownerId, expenseId);
}

export async function deleteExpense(ownerId: string, expenseId: string) {
  const db = await getDb();
  const res = await db.execute({
    sql: 'DELETE FROM expenses WHERE id = ? AND owner_id = ?;',
    args: [expenseId, ownerId]
  });
  if (res.rowsAffected === 0) {
    throw new NotFoundError('Expense record not found', 'EXPENSE_NOT_FOUND');
  }
}
