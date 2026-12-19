import { z } from 'zod';
import { paginationQuerySchema } from '../../utils/pagination.js';

export const maintenanceStatusEnum = z.enum(['NEW', 'PENDING', 'IN_PROGRESS', 'RESOLVED', 'REJECTED']);
export const maintenancePriorityEnum = z.enum(['LOW', 'MEDIUM', 'HIGH', 'URGENT']);

export const createMaintenanceRequestSchema = z.object({
  tenancyId: z.string().trim().min(3),
  category: z.string().trim().min(2).max(60),
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().min(5).max(2000),
  priority: maintenancePriorityEnum.default('MEDIUM'),
  attachmentDocumentId: z.string().trim().min(3).optional()
});

export const updateMaintenanceRequestSchema = z.object({
  status: maintenanceStatusEnum.optional(),
  priority: maintenancePriorityEnum.optional(),
  assignedToName: z.string().trim().max(120).nullable().optional(),
  assignedToPhone: z.string().trim().max(30).nullable().optional(),
  resolutionNotes: z.string().trim().max(1000).nullable().optional()
});

export const addMaintenanceCommentSchema = z.object({
  message: z.string().trim().min(1).max(2000),
  attachmentDocumentId: z.string().trim().min(3).optional()
});

export const listMaintenanceQuerySchema = paginationQuerySchema.extend({
  propertyId: z.string().trim().min(3).optional(),
  status: maintenanceStatusEnum.optional(),
  priority: maintenancePriorityEnum.optional()
});

export const maintenanceIdParamsSchema = z.object({
  requestId: z.string().trim().min(3)
});
