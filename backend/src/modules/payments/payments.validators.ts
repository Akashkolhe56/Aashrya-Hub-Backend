import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';

export const createRentOrderSchema = z.object({
  billId: z.string().trim().min(3),
  amountPaise: z.number().int().positive().optional(),
  paymentChannel: z.enum(['UPI_INTENT', 'UPI_QR', 'CHECKOUT']).default('UPI_INTENT')
});

export const providerParamsSchema = z.object({
  provider: z.enum(['demo', 'cashfree', 'razorpay'])
});

export const demoSimulateRentWebhookSchema = z.object({
  orderCode: z.string().trim().min(3),
  eventType: z.enum(['PAYMENT_PAID', 'PAYMENT_FAILED']),
  amountPaise: z.number().int().positive().optional(),
  currency: z.string().default('INR'),
  paymentMethod: z.enum(['UPI_INTENT', 'UPI_QR', 'CARD', 'NETBANKING']).default('UPI_INTENT'),
  tamperSignature: z.boolean().optional()
});

export const paymentIdParamsSchema = z.object({
  paymentId: z.string().trim().min(3)
});

export const orderIdParamsSchema = z.object({
  orderId: z.string().trim().min(3)
});

export const createRefundSchema = z.object({
  amountPaise: z.number().int().positive(),
  reason: z.string().trim().min(3).max(500)
});

export const listPaymentsQuerySchema = paginationQuerySchema.extend({
  billId: z.string().trim().min(3).optional(),
  status: z.enum(['PENDING_VERIFICATION', 'CONFIRMED', 'REJECTED', 'REFUNDED', 'PARTIALLY_REFUNDED']).optional()
});
