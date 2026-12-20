import { Router } from 'express';
import { requireAuth, requireCsrfIfCookieAuth, requireRole } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  createTenantRentOrder,
  getRentPaymentOrderStatus,
  initiatePaymentRefund,
  listOwnerPayments,
  listTenantPayments,
  listWebhookEventsForAdmin,
  processRentGatewayWebhook,
  simulateDemoRentWebhook
} from './payments.service.js';
import {
  createRefundSchema,
  createRentOrderSchema,
  demoSimulateRentWebhookSchema,
  listPaymentsQuerySchema,
  orderIdParamsSchema,
  paymentIdParamsSchema,
  providerParamsSchema
} from './payments.validators.js';

export const paymentsRouter = Router();

// Signed gateway webhook endpoint (no user session auth; verified via provider HMAC signature)
paymentsRouter.post(
  '/webhooks/:provider',
  validateRequest({ params: providerParamsSchema }),
  asyncHandler(async (req, res) => {
    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}), 'utf8');
    const headers: Record<string, string | undefined> = {
      'x-demo-signature': req.header('x-demo-signature'),
      'x-webhook-signature': req.header('x-webhook-signature'),
      'x-webhook-timestamp': req.header('x-webhook-timestamp'),
      'x-razorpay-signature': req.header('x-razorpay-signature')
    };

    const result = await processRentGatewayWebhook({
      provider: req.params.provider!,
      rawBody,
      payload: (req.body ?? {}) as Record<string, unknown>,
      headers
    });

    res.status(200).json({ success: true, data: result });
  })
);

paymentsRouter.use(requireAuth, requireCsrfIfCookieAuth);

// Tenant checkout order & own payment history
paymentsRouter.post(
  '/rent/orders',
  requireRole('TENANT'),
  validateRequest({ body: createRentOrderSchema }),
  asyncHandler(async (req, res) => {
    const order = await createTenantRentOrder(req.auth!.userId, req.body);
    res.status(201).json({ success: true, data: order });
  })
);

paymentsRouter.get(
  '/rent/orders/:orderId',
  requireRole('TENANT', 'OWNER', 'SUPER_ADMIN'),
  validateRequest({ params: orderIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const order = await getRentPaymentOrderStatus(
      { userId: req.auth!.userId, role: req.auth!.role },
      req.params.orderId!
    );
    res.status(200).json({ success: true, data: { order } });
  })
);

paymentsRouter.get(
  '/my',
  requireRole('TENANT'),
  asyncHandler(async (req, res) => {
    const payments = await listTenantPayments(req.auth!.userId);
    res.status(200).json({ success: true, data: { payments } });
  })
);

// Non-production demo webhook simulator
paymentsRouter.post(
  '/demo-simulate-webhook',
  requireRole('OWNER', 'TENANT'),
  validateRequest({ body: demoSimulateRentWebhookSchema }),
  asyncHandler(async (req, res) => {
    const result = await simulateDemoRentWebhook(req.body);
    res.status(200).json({ success: true, data: { ...result, simulated: true } });
  })
);

// Owner payment list & refunds
paymentsRouter.get(
  '/',
  requireRole('OWNER'),
  validateRequest({ query: listPaymentsQuerySchema }),
  asyncHandler(async (req, res) => {
    const result = await listOwnerPayments(req.auth!.userId, req.query as never);
    res.status(200).json({ success: true, data: result });
  })
);

paymentsRouter.post(
  '/:paymentId/refunds',
  requireRole('OWNER'),
  validateRequest({ params: paymentIdParamsSchema, body: createRefundSchema }),
  asyncHandler(async (req, res) => {
    const refund = await initiatePaymentRefund(req.auth!.userId, req.params.paymentId!, req.body);
    res.status(201).json({ success: true, data: refund });
  })
);

export const adminPaymentsRouter = Router();
adminPaymentsRouter.use(requireAuth, requireCsrfIfCookieAuth, requireRole('SUPER_ADMIN'));

adminPaymentsRouter.get(
  '/webhooks/events',
  asyncHandler(async (_req, res) => {
    const events = await listWebhookEventsForAdmin();
    res.status(200).json({ success: true, data: { events } });
  })
);
