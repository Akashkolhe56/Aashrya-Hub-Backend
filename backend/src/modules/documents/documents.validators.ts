import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';

export const documentCategoryEnum = z.enum([
  'RENTAL_AGREEMENT',
  'TENANT_KYC',
  'PROPERTY_DOC',
  'BILL_PDF',
  'RECEIPT_PDF',
  'MOVE_IN_INSPECTION',
  'MOVE_OUT_INSPECTION',
  'MAINTENANCE_INVOICE',
  'EXPENSE_RECEIPT',
  'PAYMENT_PROOF',
  'UPI_QR_IMAGE',
  'OTHER'
]);

export const uploadDocumentBodySchema = z.object({
  category: documentCategoryEnum,
  propertyId: z.string().trim().min(3).optional(),
  unitId: z.string().trim().min(3).optional(),
  tenancyId: z.string().trim().min(3).optional(),
  tenantId: z.string().trim().min(3).optional(),
  isSensitive: z
    .union([z.boolean(), z.string()])
    .optional()
    .transform((v) => (v === true || v === 'true' || v === '1' ? true : undefined))
});

export const listDocumentsQuerySchema = paginationQuerySchema.extend({
  category: documentCategoryEnum.optional(),
  propertyId: z.string().trim().min(3).optional(),
  tenancyId: z.string().trim().min(3).optional(),
  isSensitive: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => (v === 'true' ? true : v === 'false' ? false : undefined))
});

export const documentIdParamsSchema = z.object({
  documentId: z.string().trim().min(3)
});

export const signedTokenParamsSchema = z.object({
  token: z.string().trim().min(10)
});
