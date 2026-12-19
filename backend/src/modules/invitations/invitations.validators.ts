import { z } from 'zod';
import { isValidIsoDate } from '../../utils/date.js';

const isoDateSchema = z.string().refine(isValidIsoDate, 'Date must be valid YYYY-MM-DD');

export const rotateInvitationSchema = z.object({
  unitId: z.string().trim().min(3),
  customRentPaise: z.number().int().min(0).optional(),
  customDepositPaise: z.number().int().min(0).optional(),
  joiningDate: isoDateSchema.optional(),
  notes: z.string().trim().max(500).optional(),
  expiresAt: z.string().datetime().optional()
});

export const invitationCodeParamsSchema = z.object({
  invitationCode: z.string().trim().min(4).max(64)
});

export const invitationIdParamsSchema = z.object({
  invitationId: z.string().trim().min(3)
});

export const listInvitationsQuerySchema = z.object({
  propertyId: z.string().trim().min(3).optional(),
  unitId: z.string().trim().min(3).optional(),
  status: z.enum(['ACTIVE', 'PENDING_APPROVAL', 'ACCEPTED', 'REVOKED', 'EXPIRED']).optional()
});

export const joinByInvitationSchema = z.object({
  invitationCode: z.string().trim().min(4).max(64),
  joiningDate: isoDateSchema,
  leaseEndDate: isoDateSchema.optional(),
  occupantsCount: z.number().int().min(1).max(50).default(1),
  notes: z.string().trim().max(1000).optional()
});
