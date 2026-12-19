import { Router } from 'express';
import { requireAuth, requireCsrfIfCookieAuth, requireRole } from '../../middleware/auth.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { getAdminPlatformOverview, getAdminSubscriptionRevenueReport } from './reports.service.js';

export const adminReportsRouter = Router();

adminReportsRouter.use(requireAuth, requireCsrfIfCookieAuth, requireRole('SUPER_ADMIN'));

adminReportsRouter.get(
  '/reports/overview',
  asyncHandler(async (_req, res) => {
    const data = await getAdminPlatformOverview();
    res.status(200).json({ success: true, data });
  })
);

adminReportsRouter.get(
  '/reports/subscriptions',
  asyncHandler(async (_req, res) => {
    const data = await getAdminSubscriptionRevenueReport();
    res.status(200).json({ success: true, data });
  })
);
