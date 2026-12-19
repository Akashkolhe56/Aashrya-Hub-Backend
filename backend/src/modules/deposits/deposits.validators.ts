import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';

export const depositIdParamsSchema = z.object({
  depositId: z.string().trim().min(3)
});

export const listDepositsQuerySchema = paginationQuerySchema.extend({
  propertyId: z.string().trim().min(3).optional(),
  status: z.enum(['PENDING', 'PARTIALLY_RECEIVED', 'HELD', 'SETTLED', 'REFUNDED']).optional()
});

export const depositTransactionSchema = z.object({
  transactionType: z.enum(['RECEIVED', 'DEDUCTION', 'DAMAGE_CHARGE', 'REFUND', 'ADJUSTMENT']),
  amountPaise: z.number().int().positive(),
  description: z.string().trim().min(3).max(500),
  paymentMethod: z.string().trim().max(60).optional(),
  referenceNumber: z.string().trim().max(120).optional()
});
