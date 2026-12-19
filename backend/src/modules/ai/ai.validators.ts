import { z } from 'zod';

export const aiQuerySchema = z.object({
  prompt: z.string().trim().min(2).max(2000)
});

export const aiInteractionParamsSchema = z.object({
  interactionId: z.string().trim().min(3)
});

export const aiApprovalSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  editedBody: z.string().trim().min(1).max(2000).optional()
});
