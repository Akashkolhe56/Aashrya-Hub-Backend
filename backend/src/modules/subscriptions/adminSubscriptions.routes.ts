import { Router } from 'express';
import { requireAuth, requireCsrfIfCookieAuth, requireRole } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  adminCreateSubscriptionPlan,
  adminUpdateSubscriptionPlan,
  listSubscriptionPlans,
  sweepSubscriptionExpiries
} from './subscriptions.service.js';
import { createPlanSchema, planIdParamsSchema, updatePlanSchema } from './subscriptions.validators.js';

export const adminSubscriptionsRouter = Router();

adminSubscriptionsRouter.use(requireAuth, requireCsrfIfCookieAuth, requireRole('SUPER_ADMIN'));

adminSubscriptionsRouter.get(
  '/subscription-plans',
  asyncHandler(async (_req, res) => {
    const plans = await listSubscriptionPlans(true);
    res.status(200).json({ success: true, data: { plans } });
  })
);

adminSubscriptionsRouter.post(
  '/subscription-plans',
  validateRequest({ body: createPlanSchema }),
  asyncHandler(async (req, res) => {
    const plan = await adminCreateSubscriptionPlan(req.auth!.userId, req.body);
    res.status(201).json({ success: true, data: { plan } });
  })
);

adminSubscriptionsRouter.patch(
  '/subscription-plans/:planId',
  validateRequest({ params: planIdParamsSchema, body: updatePlanSchema }),
  asyncHandler(async (req, res) => {
    const plan = await adminUpdateSubscriptionPlan(req.auth!.userId, req.params.planId!, req.body);
    res.status(200).json({ success: true, data: { plan } });
  })
);

adminSubscriptionsRouter.post(
  '/subscriptions/sweep-expiry',
  asyncHandler(async (_req, res) => {
    const result = await sweepSubscriptionExpiries();
    res.status(200).json({ success: true, data: result });
  })
);
