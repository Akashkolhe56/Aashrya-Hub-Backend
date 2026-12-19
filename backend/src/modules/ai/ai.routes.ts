import { Router } from 'express';
import { requireAuth, requireCsrfIfCookieAuth, requireRole } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { handleAiQuery, listAiInteractionLogs, reviewAiDraftedAction } from './ai.service.js';
import { aiApprovalSchema, aiInteractionParamsSchema, aiQuerySchema } from './ai.validators.js';

export const aiRouter = Router();

aiRouter.use(requireAuth, requireCsrfIfCookieAuth);

aiRouter.post(
  '/query',
  requireRole('OWNER', 'TENANT'),
  validateRequest({ body: aiQuerySchema }),
  asyncHandler(async (req, res) => {
    const result = await handleAiQuery(
      { userId: req.auth!.userId, role: req.auth!.role as 'OWNER' | 'TENANT' },
      req.body.prompt
    );
    res.status(200).json({ success: true, data: result });
  })
);

aiRouter.post(
  '/interactions/:interactionId/review',
  requireRole('OWNER'),
  validateRequest({ params: aiInteractionParamsSchema, body: aiApprovalSchema }),
  asyncHandler(async (req, res) => {
    const result = await reviewAiDraftedAction(req.auth!.userId, req.params.interactionId!, req.body);
    res.status(200).json({ success: true, data: result });
  })
);

aiRouter.get(
  '/logs',
  requireRole('OWNER', 'TENANT', 'SUPER_ADMIN'),
  asyncHandler(async (req, res) => {
    const logs = await listAiInteractionLogs({ userId: req.auth!.userId, role: req.auth!.role });
    res.status(200).json({ success: true, data: { logs } });
  })
);
