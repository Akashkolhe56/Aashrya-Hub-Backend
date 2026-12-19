import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';

export const userIdParamsSchema = z.object({
  userId: z.string().trim().min(3)
});

export const suspendUserSchema = z.object({
  reason: z.string().trim().min(3).max(500)
});

export const createSupportTicketSchema = z.object({
  subject: z.string().trim().min(3).max(160),
  category: z.string().trim().min(2).max(60),
  description: z.string().trim().min(5).max(2000),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).default('MEDIUM')
});

export const ticketIdParamsSchema = z.object({
  ticketId: z.string().trim().min(3)
});

export const updateSupportTicketSchema = z.object({
  status: z.enum(['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED']).optional(),
  priority: z.enum(['LOW', 'MEDIUM', 'HIGH']).optional(),
  assignToSelf: z.boolean().optional()
});

export const settingKeyParamsSchema = z.object({
  key: z.string().trim().min(2).max(80)
});

export const updatePlatformSettingSchema = z.object({
  value: z.record(z.string(), z.unknown())
});

export const adminListQuerySchema = paginationQuerySchema.extend({
  status: z.string().trim().optional(),
  search: z.string().trim().optional()
});
