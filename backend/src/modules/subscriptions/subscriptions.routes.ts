import { Router } from 'express';
import { env } from '../../config/env.js';
import { requireAuth, requireCsrfIfCookieAuth, requireRole } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { ForbiddenError } from '../../utils/appError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  cancelOwnerSubscription,
  createSubscriptionCheckout,
  getOwnerSubscriptionEligibility,
  getOwnerSubscriptionStatus,
  listSubscriptionPlans,
  processSubscriptionOrderOutcome
} from './subscriptions.service.js';
import {
  demoSimulateSubscriptionWebhookSchema,
  subscriptionCheckoutSchema
} from './subscriptions.validators.js';

export const subscriptionsRouter = Router();

// Public plan catalog (visible & active plans)
subscriptionsRouter.get(
  '/plans',
  asyncHandler(async (_req, res) => {
    const plans = await listSubscriptionPlans(false);
    res.status(200).json({ success: true, data: { plans } });
  })
);

// Owner-only subscription management
subscriptionsRouter.get(
  '/eligibility',
  requireAuth,
  requireRole('OWNER'),
  asyncHandler(async (req, res) => {
    const data = await getOwnerSubscriptionEligibility(req.auth!.userId);
    res.status(200).json({ success: true, data });
  })
);

subscriptionsRouter.get(
  '/me',
  requireAuth,
  requireRole('OWNER'),
  asyncHandler(async (req, res) => {
    const data = await getOwnerSubscriptionStatus(req.auth!.userId);
    res.status(200).json({ success: true, data });
  })
);

subscriptionsRouter.post(
  '/checkout',
  requireAuth,
  requireCsrfIfCookieAuth,
  requireRole('OWNER'),
  validateRequest({ body: subscriptionCheckoutSchema }),
  asyncHandler(async (req, res) => {
    const checkout = await createSubscriptionCheckout(req.auth!.userId, req.body);
    res.status(201).json({ success: true, data: checkout });
  })
);

subscriptionsRouter.post(
  '/cancel',
  requireAuth,
  requireCsrfIfCookieAuth,
  requireRole('OWNER'),
  asyncHandler(async (req, res) => {
    const data = await cancelOwnerSubscription(req.auth!.userId);
    res.status(200).json({ success: true, data });
  })
);

// Development/test demo webhook simulator (strictly blocked in production or non-demo provider mode)
subscriptionsRouter.post(
  '/demo-simulate-webhook',
  requireAuth,
  requireCsrfIfCookieAuth,
  requireRole('OWNER'),
  validateRequest({ body: demoSimulateSubscriptionWebhookSchema }),
  asyncHandler(async (req, res) => {
    if (env.NODE_ENV === 'production' || env.PAYMENT_SUBSCRIPTION_PROVIDER !== 'demo' || !env.PAYMENT_DEMO_MODE) {
      throw new ForbiddenError('Demo webhook simulator is disabled in live payment environments', 'DEMO_DISABLED');
    }
    const data = await processSubscriptionOrderOutcome({
      orderId: req.body.orderId,
      outcome: req.body.outcome
    });
    res.status(200).json({ success: true, data: { ...data, simulated: true } });
  })
);
