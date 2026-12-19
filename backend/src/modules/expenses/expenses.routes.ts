import { Router } from 'express';
import { requireAuth, requireCsrfIfCookieAuth, requireRole } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  createCustomExpenseCategory,
  createExpense,
  deleteExpense,
  getExpenseDetail,
  getExpenseSummary,
  listExpenseCategories,
  listOwnerExpenses,
  updateExpense
} from './expenses.service.js';
import {
  createExpenseCategorySchema,
  createExpenseSchema,
  expenseIdParamsSchema,
  listExpensesQuerySchema,
  updateExpenseSchema
} from './expenses.validators.js';

export const expensesRouter = Router();

expensesRouter.use(requireAuth, requireCsrfIfCookieAuth, requireRole('OWNER'));

expensesRouter.get(
  '/categories',
  asyncHandler(async (req, res) => {
    const categories = await listExpenseCategories(req.auth!.userId);
    res.status(200).json({ success: true, data: { categories } });
  })
);

expensesRouter.post(
  '/categories',
  validateRequest({ body: createExpenseCategorySchema }),
  asyncHandler(async (req, res) => {
    const category = await createCustomExpenseCategory(req.auth!.userId, req.body);
    res.status(201).json({ success: true, data: { category } });
  })
);

expensesRouter.get(
  '/summary',
  asyncHandler(async (req, res) => {
    const summary = await getExpenseSummary(req.auth!.userId, {
      dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
      dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined
    });
    res.status(200).json({ success: true, data: summary });
  })
);

expensesRouter.get(
  '/',
  validateRequest({ query: listExpensesQuerySchema }),
  asyncHandler(async (req, res) => {
    const result = await listOwnerExpenses(req.auth!.userId, req.query as never);
    res.status(200).json({ success: true, data: result });
  })
);

expensesRouter.post(
  '/',
  validateRequest({ body: createExpenseSchema }),
  asyncHandler(async (req, res) => {
    const expense = await createExpense(req.auth!.userId, req.body);
    res.status(201).json({ success: true, data: { expense } });
  })
);

expensesRouter.get(
  '/:expenseId',
  validateRequest({ params: expenseIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const expense = await getExpenseDetail(req.auth!.userId, req.params.expenseId!);
    res.status(200).json({ success: true, data: { expense } });
  })
);

expensesRouter.patch(
  '/:expenseId',
  validateRequest({ params: expenseIdParamsSchema, body: updateExpenseSchema }),
  asyncHandler(async (req, res) => {
    const expense = await updateExpense(req.auth!.userId, req.params.expenseId!, req.body);
    res.status(200).json({ success: true, data: { expense } });
  })
);

expensesRouter.delete(
  '/:expenseId',
  validateRequest({ params: expenseIdParamsSchema }),
  asyncHandler(async (req, res) => {
    await deleteExpense(req.auth!.userId, req.params.expenseId!);
    res.status(200).json({ success: true, data: { deleted: true } });
  })
);
