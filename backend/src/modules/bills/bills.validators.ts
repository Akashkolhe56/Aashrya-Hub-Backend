import { z } from 'zod';
import { isValidIsoDate } from '../../utils/date.js';
import { paginationQuerySchema } from '../../utils/pagination.js';

const isoDateSchema = z.string().refine(isValidIsoDate, 'Date must be valid YYYY-MM-DD');

export const billItemTypeEnum = z.enum([
  'BASE_RENT',
  'ELECTRICITY',
  'WATER',
  'MAINTENANCE',
  'PARKING',
  'OTHER_UTILITY',
  'EXTRA_CHARGE',
  'PREVIOUS_OUTSTANDING',
  'DISCOUNT',
  'TAX'
]);

export const billStatusEnum = z.enum([
  'DRAFT',
  'PUBLISHED',
  'PARTIALLY_PAID',
  'PAID',
  'OVERDUE',
  'CANCELLED'
]);

export const billItemInputSchema = z.object({
  itemType: billItemTypeEnum,
  description: z.string().trim().min(1).max(200),
  quantity: z.number().positive().default(1),
  unitRatePaise: z.number().int().min(0)
});

export const createMeterSchema = z.object({
  unitId: z.string().trim().min(3),
  meterNumber: z.string().trim().min(1).max(60),
  label: z.string().trim().min(1).max(80).default('Main Meter'),
  ratePerUnitPaise: z.number().int().min(0)
});

export const meterIdParamsSchema = z.object({
  meterId: z.string().trim().min(3)
});

export const recordReadingSchema = z.object({
  readingDate: isoDateSchema,
  previousReading: z.number().min(0),
  currentReading: z.number().min(0),
  ratePerUnitPaise: z.number().int().min(0).optional(),
  tenancyId: z.string().trim().min(3).optional()
});

export const correctReadingParamsSchema = z.object({
  meterId: z.string().trim().min(3),
  readingId: z.string().trim().min(3)
});

export const correctReadingSchema = z.object({
  currentReading: z.number().min(0),
  previousReading: z.number().min(0).optional(),
  ratePerUnitPaise: z.number().int().min(0).optional(),
  correctionReason: z.string().trim().min(3).max(500)
});

export const createBillSchema = z.object({
  tenancyId: z.string().trim().min(3),
  billingPeriodStart: isoDateSchema,
  billingPeriodEnd: isoDateSchema,
  dueDate: isoDateSchema,
  includeBaseRent: z.boolean().default(true),
  includeMaintenance: z.boolean().default(true),
  includePreviousOutstanding: z.boolean().default(false),
  electricityReadingIds: z.array(z.string().trim().min(3)).max(10).default([]),
  extraItems: z.array(billItemInputSchema).max(30).default([]),
  taxPaise: z.number().int().min(0).default(0),
  discountPaise: z.number().int().min(0).default(0),
  publishImmediately: z.boolean().default(false)
});

export const updateDraftBillSchema = z.object({
  dueDate: isoDateSchema.optional(),
  items: z.array(billItemInputSchema).min(1).max(40).optional(),
  taxPaise: z.number().int().min(0).optional(),
  discountPaise: z.number().int().min(0).optional(),
  previousOutstandingPaise: z.number().int().min(0).optional()
});

export const bulkGenerateBillsSchema = z.object({
  propertyId: z.string().trim().min(3).optional(),
  billingYear: z.number().int().min(2020).max(2100),
  billingMonth: z.number().int().min(1).max(12),
  includeMaintenance: z.boolean().default(true),
  includePreviousOutstanding: z.boolean().default(false),
  publishImmediately: z.boolean().default(false)
});

export const listBillsQuerySchema = paginationQuerySchema.extend({
  propertyId: z.string().trim().min(3).optional(),
  unitId: z.string().trim().min(3).optional(),
  tenancyId: z.string().trim().min(3).optional(),
  status: billStatusEnum.optional()
});

export const billIdParamsSchema = z.object({
  billId: z.string().trim().min(3)
});

export const paymentIdParamsSchema = z.object({
  paymentId: z.string().trim().min(3)
});

export const reportOfflinePaymentSchema = z.object({
  amountPaise: z.number().int().positive(),
  paymentMethod: z.enum(['CASH', 'DIRECT_UPI', 'BANK_TRANSFER', 'OTHER']),
  paidAt: z.string().datetime().optional(),
  referenceNumber: z.string().trim().max(120).optional(),
  transactionId: z.string().trim().max(120).optional(),
  proofDocumentId: z.string().trim().min(3).optional(),
  notes: z.string().trim().max(500).optional()
});

export const verifyOfflinePaymentSchema = z.object({
  action: z.enum(['APPROVED', 'REJECTED']),
  notes: z.string().trim().max(500).optional()
});

export const recordDirectOfflinePaymentSchema = z.object({
  amountPaise: z.number().int().positive(),
  paymentMethod: z.enum(['CASH', 'DIRECT_UPI', 'BANK_TRANSFER', 'OTHER']),
  paidAt: z.string().datetime().optional(),
  referenceNumber: z.string().trim().max(120).optional(),
  transactionId: z.string().trim().max(120).optional(),
  notes: z.string().trim().max(500).optional()
});
