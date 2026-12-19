import { z } from 'zod';
import { isValidIsoDate } from '../../utils/date.js';
import { paginationQuerySchema } from '../../utils/pagination.js';

const isoDateSchema = z.string().refine(isValidIsoDate, 'Date must be valid YYYY-MM-DD');

export const createExpenseCategorySchema = z.object({
  code: z.string().trim().min(2).max(40).toUpperCase(),
  name: z.string().trim().min(2).max(80)
});

export const createExpenseSchema = z.object({
  propertyId: z.string().trim().min(3).optional(),
  unitId: z.string().trim().min(3).optional(),
  maintenanceRequestId: z.string().trim().min(3).optional(),
  categoryId: z.string().trim().min(3),
  amountPaise: z.number().int().positive(),
  expenseDate: isoDateSchema,
  description: z.string().trim().min(2).max(500),
  paymentMethod: z.string().trim().min(2).max(60),
  receiptDocumentId: z.string().trim().min(3).optional()
});

export const updateExpenseSchema = createExpenseSchema.partial();

export const expenseIdParamsSchema = z.object({
  expenseId: z.string().trim().min(3)
});

export const listExpensesQuerySchema = paginationQuerySchema.extend({
  propertyId: z.string().trim().min(3).optional(),
  categoryId: z.string().trim().min(3).optional(),
  dateFrom: isoDateSchema.optional(),
  dateTo: isoDateSchema.optional()
});
