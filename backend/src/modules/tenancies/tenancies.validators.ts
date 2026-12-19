import { z } from 'zod';
import { isValidIsoDate } from '../../utils/date.js';
import { paginationQuerySchema } from '../../utils/pagination.js';

const isoDateSchema = z.string().refine(isValidIsoDate, 'Date must be valid YYYY-MM-DD');

export const tenancyIdParamsSchema = z.object({
  tenancyId: z.string().trim().min(3)
});

export const listTenanciesQuerySchema = paginationQuerySchema.extend({
  propertyId: z.string().trim().min(3).optional(),
  unitId: z.string().trim().min(3).optional(),
  status: z.enum(['PENDING_APPROVAL', 'ACTIVE', 'MOVING_OUT', 'CLOSED', 'REJECTED']).optional()
});

export const approveTenancySchema = z.object({
  monthlyRentPaise: z.number().int().min(0).optional(),
  securityDepositPaise: z.number().int().min(0).optional(),
  leaseEndDate: isoDateSchema.optional(),
  billingDayOfMonth: z.number().int().min(1).max(31).optional(),
  prorationEnabled: z.boolean().optional(),
  termsSummary: z.string().trim().max(2000).optional(),
  initialMeterReading: z.number().min(0).optional(),
  inspectionNotes: z.string().trim().max(1000).optional()
});

export const rejectTenancySchema = z.object({
  reason: z.string().trim().min(3).max(500)
});

export const assignDirectTenancySchema = z.object({
  unitId: z.string().trim().min(3),
  tenantId: z.string().trim().min(3),
  joiningDate: isoDateSchema,
  leaseEndDate: isoDateSchema.optional(),
  monthlyRentPaise: z.number().int().min(0).optional(),
  securityDepositPaise: z.number().int().min(0).optional(),
  maintenanceChargePaise: z.number().int().min(0).optional(),
  electricityRatePaise: z.number().int().min(0).optional(),
  occupantsCount: z.number().int().min(1).max(50).default(1),
  prorationEnabled: z.boolean().default(false),
  termsSummary: z.string().trim().max(2000).optional()
});

export const rentRevisionSchema = z.object({
  newMonthlyRentPaise: z.number().int().min(0),
  effectiveDate: isoDateSchema,
  billingDayOfMonth: z.number().int().min(1).max(31).optional(),
  reason: z.string().trim().max(500).optional()
});

export const leaseRenewalSchema = z.object({
  newEndDate: isoDateSchema,
  newMonthlyRentPaise: z.number().int().min(0),
  renewalNotes: z.string().trim().max(1000).optional()
});

export const moveOutSchema = z.object({
  moveOutDate: isoDateSchema,
  finalMeterReading: z.number().min(0).optional(),
  pendingRentPaise: z.number().int().min(0).default(0),
  extraChargesPaise: z.number().int().min(0).default(0),
  damageChargesPaise: z.number().int().min(0).default(0),
  depositDeductionPaise: z.number().int().min(0).optional(),
  settlementNotes: z.string().trim().max(1000).optional()
});
