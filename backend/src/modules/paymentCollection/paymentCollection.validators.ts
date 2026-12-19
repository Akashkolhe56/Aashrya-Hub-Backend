import { z } from 'zod';

export const setupPaymentCollectionSchema = z.object({
  accountHolderName: z.string().trim().min(2).max(120),
  bankAccountNumber: z
    .string()
    .trim()
    .regex(/^\d{6,18}$/, 'Bank account number must be 6 to 18 digits'),
  bankIfsc: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{4}0[A-Z0-9]{6}$/, 'Provide a valid 11-character Indian IFSC code'),
  bankName: z.string().trim().min(2).max(100),
  upiId: z
    .string()
    .trim()
    .regex(/^[\w.-]{2,}@[a-zA-Z]{2,}$/, 'Provide a valid UPI ID (e.g. name@bank)')
    .optional(),
  customUpiQrDocumentId: z.string().trim().min(3).optional()
});

export const adminUpdateGatewayStatusSchema = z.object({
  onboardingStatus: z.enum([
    'NOT_STARTED',
    'PENDING',
    'KYC_REQUIRED',
    'UNDER_REVIEW',
    'APPROVED',
    'REJECTED',
    'SUSPENDED'
  ]),
  settlementStatus: z.enum(['INACTIVE', 'ACTIVE', 'ON_HOLD']),
  notes: z.string().trim().max(500).optional()
});

export const gatewayAccountParamsSchema = z.object({
  accountId: z.string().trim().min(3)
});
