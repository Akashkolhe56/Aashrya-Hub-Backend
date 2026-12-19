import { z } from 'zod';
import { isValidIsoDate } from '../../utils/date.js';

const isoDateSchema = z.string().refine(isValidIsoDate, 'Date must be valid YYYY-MM-DD');

export const reportFilterQuerySchema = z.object({
  dateFrom: isoDateSchema.optional(),
  dateTo: isoDateSchema.optional(),
  propertyId: z.string().trim().min(3).optional(),
  paymentStatus: z
    .enum(['DRAFT', 'PUBLISHED', 'PARTIALLY_PAID', 'PAID', 'OVERDUE', 'CANCELLED'])
    .optional(),
  year: z.coerce.number().int().min(2020).max(2100).optional()
});

export const reportExportQuerySchema = reportFilterQuerySchema.extend({
  reportType: z.enum([
    'rent_collection',
    'property_revenue',
    'outstanding',
    'expenses',
    'deposit_liabilities',
    'occupancy',
    'lease_expiries',
    'move_out_settlements'
  ]),
  format: z.enum(['csv', 'pdf']).default('csv')
});
