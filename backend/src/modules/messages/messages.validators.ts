import { z } from 'zod';

export const createConversationSchema = z.object({
  tenancyId: z.string().trim().min(3),
  subject: z.string().trim().max(160).optional()
});

export const conversationIdParamsSchema = z.object({
  conversationId: z.string().trim().min(3)
});

export const sendMessageSchema = z.object({
  body: z.string().trim().min(1).max(4000),
  attachmentDocumentId: z.string().trim().min(3).optional(),
  relatedBillId: z.string().trim().min(3).optional(),
  relatedMaintenanceId: z.string().trim().min(3).optional()
});
