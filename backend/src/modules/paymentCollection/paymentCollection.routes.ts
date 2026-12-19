import { Router } from 'express';
import { requireAuth, requireCsrfIfCookieAuth, requireRole } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  adminUpdateGatewayAccountStatus,
  getOwnerPaymentCollectionStatus,
  listOwnerSettlements,
  setupAndOnboardOwnerPaymentCollection
} from './paymentCollection.service.js';
import {
  adminUpdateGatewayStatusSchema,
  gatewayAccountParamsSchema,
  setupPaymentCollectionSchema
} from './paymentCollection.validators.js';

export const paymentCollectionRouter = Router();

paymentCollectionRouter.use(requireAuth, requireCsrfIfCookieAuth, requireRole('OWNER'));

paymentCollectionRouter.get(
  '/status',
  asyncHandler(async (req, res) => {
    const data = await getOwnerPaymentCollectionStatus(req.auth!.userId);
    res.status(200).json({ success: true, data });
  })
);

paymentCollectionRouter.post(
  '/setup',
  validateRequest({ body: setupPaymentCollectionSchema }),
  asyncHandler(async (req, res) => {
    const data = await setupAndOnboardOwnerPaymentCollection(req.auth!.userId, req.body);
    res.status(200).json({ success: true, data });
  })
);

paymentCollectionRouter.get(
  '/settlements',
  asyncHandler(async (req, res) => {
    const settlements = await listOwnerSettlements(req.auth!.userId);
    res.status(200).json({ success: true, data: { settlements } });
  })
);

export const adminPaymentCollectionRouter = Router();
adminPaymentCollectionRouter.use(requireAuth, requireCsrfIfCookieAuth, requireRole('SUPER_ADMIN'));

adminPaymentCollectionRouter.patch(
  '/gateway-accounts/:accountId/status',
  validateRequest({ params: gatewayAccountParamsSchema, body: adminUpdateGatewayStatusSchema }),
  asyncHandler(async (req, res) => {
    const account = await adminUpdateGatewayAccountStatus(req.auth!.userId, req.params.accountId!, req.body);
    res.status(200).json({ success: true, data: { account } });
  })
);
