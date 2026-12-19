import { Router } from 'express';
import { requireAuth, requireCsrfIfCookieAuth, requireRole } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  generateDepositStatementPdf,
  getDepositDetail,
  listOwnerDeposits,
  listTenantDeposits,
  recordDepositTransaction
} from './deposits.service.js';
import {
  depositIdParamsSchema,
  depositTransactionSchema,
  listDepositsQuerySchema
} from './deposits.validators.js';

export const depositsRouter = Router();

depositsRouter.use(requireAuth, requireCsrfIfCookieAuth);

depositsRouter.get(
  '/my',
  requireRole('TENANT'),
  asyncHandler(async (req, res) => {
    const deposits = await listTenantDeposits(req.auth!.userId);
    res.status(200).json({ success: true, data: { deposits } });
  })
);

depositsRouter.get(
  '/',
  requireRole('OWNER'),
  validateRequest({ query: listDepositsQuerySchema }),
  asyncHandler(async (req, res) => {
    const result = await listOwnerDeposits(req.auth!.userId, req.query as never);
    res.status(200).json({ success: true, data: result });
  })
);

depositsRouter.get(
  '/:depositId',
  requireRole('OWNER', 'TENANT', 'SUPER_ADMIN'),
  validateRequest({ params: depositIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const deposit = await getDepositDetail(
      { userId: req.auth!.userId, role: req.auth!.role },
      req.params.depositId!
    );
    res.status(200).json({ success: true, data: { deposit } });
  })
);

depositsRouter.post(
  '/:depositId/transactions',
  requireRole('OWNER'),
  validateRequest({ params: depositIdParamsSchema, body: depositTransactionSchema }),
  asyncHandler(async (req, res) => {
    const deposit = await recordDepositTransaction(req.auth!.userId, req.params.depositId!, req.body);
    res.status(201).json({ success: true, data: { deposit } });
  })
);

depositsRouter.get(
  '/:depositId/statement/pdf',
  requireRole('OWNER', 'TENANT', 'SUPER_ADMIN'),
  validateRequest({ params: depositIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { filename, buffer } = await generateDepositStatementPdf(
      { userId: req.auth!.userId, role: req.auth!.role },
      req.params.depositId!
    );
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.status(200).send(buffer);
  })
);
