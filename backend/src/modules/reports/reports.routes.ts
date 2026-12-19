import { Router } from 'express';
import { requireAuth, requireCsrfIfCookieAuth, requireRole } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  exportOwnerReport,
  getDepositLiabilitiesReport,
  getExpenseReport,
  getLeaseExpiryReport,
  getMoveOutSettlementsReport,
  getOccupancyReport,
  getOutstandingAndOverdueReport,
  getPropertyRevenueReport,
  getRentCollectionReport,
  getTenantPaymentHistoryReport
} from './reports.service.js';
import { reportExportQuerySchema, reportFilterQuerySchema } from './reports.validators.js';

export const reportsRouter = Router();

reportsRouter.use(requireAuth, requireCsrfIfCookieAuth, requireRole('OWNER'));

reportsRouter.get(
  '/rent-collection',
  validateRequest({ query: reportFilterQuerySchema }),
  asyncHandler(async (req, res) => {
    const data = await getRentCollectionReport(req.auth!.userId, req.query as never);
    res.status(200).json({ success: true, data });
  })
);

reportsRouter.get(
  '/property-revenue',
  validateRequest({ query: reportFilterQuerySchema }),
  asyncHandler(async (req, res) => {
    const data = await getPropertyRevenueReport(req.auth!.userId, req.query as never);
    res.status(200).json({ success: true, data });
  })
);

reportsRouter.get(
  '/tenant-payments',
  validateRequest({ query: reportFilterQuerySchema }),
  asyncHandler(async (req, res) => {
    const data = await getTenantPaymentHistoryReport(req.auth!.userId, req.query as never);
    res.status(200).json({ success: true, data });
  })
);

reportsRouter.get(
  '/outstanding',
  validateRequest({ query: reportFilterQuerySchema }),
  asyncHandler(async (req, res) => {
    const data = await getOutstandingAndOverdueReport(req.auth!.userId, req.query as never);
    res.status(200).json({ success: true, data });
  })
);

reportsRouter.get(
  '/expenses',
  validateRequest({ query: reportFilterQuerySchema }),
  asyncHandler(async (req, res) => {
    const data = await getExpenseReport(req.auth!.userId, req.query as never);
    res.status(200).json({ success: true, data });
  })
);

reportsRouter.get(
  '/deposit-liabilities',
  validateRequest({ query: reportFilterQuerySchema }),
  asyncHandler(async (req, res) => {
    const data = await getDepositLiabilitiesReport(req.auth!.userId, req.query as never);
    res.status(200).json({ success: true, data });
  })
);

reportsRouter.get(
  '/occupancy',
  validateRequest({ query: reportFilterQuerySchema }),
  asyncHandler(async (req, res) => {
    const data = await getOccupancyReport(req.auth!.userId, req.query as never);
    res.status(200).json({ success: true, data });
  })
);

reportsRouter.get(
  '/lease-expiries',
  validateRequest({ query: reportFilterQuerySchema }),
  asyncHandler(async (req, res) => {
    const data = await getLeaseExpiryReport(req.auth!.userId, req.query as never);
    res.status(200).json({ success: true, data });
  })
);

reportsRouter.get(
  '/move-out-settlements',
  validateRequest({ query: reportFilterQuerySchema }),
  asyncHandler(async (req, res) => {
    const data = await getMoveOutSettlementsReport(req.auth!.userId, req.query as never);
    res.status(200).json({ success: true, data });
  })
);

reportsRouter.get(
  '/export',
  validateRequest({ query: reportExportQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as {
      reportType: string;
      format: 'csv' | 'pdf';
      dateFrom?: string;
      dateTo?: string;
      propertyId?: string;
      paymentStatus?: string;
      year?: number;
    };
    const file = await exportOwnerReport(req.auth!.userId, query.reportType, query.format, query);
    res.setHeader('Content-Type', file.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.status(200).send(file.content);
  })
);
