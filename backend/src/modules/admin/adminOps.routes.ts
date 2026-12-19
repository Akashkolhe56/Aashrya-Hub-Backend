import { Router } from 'express';
import { requireAuth, requireCsrfIfCookieAuth, requireRole } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  adminGetPlatformSettings,
  adminListAllSupportTickets,
  adminListAuditLogs,
  adminListOwners,
  adminListTenants,
  adminSetUserStatus,
  adminUpdateSupportTicket,
  adminUpsertPlatformSetting,
  createSupportTicket,
  listUserSupportTickets
} from './adminOps.service.js';
import {
  adminListQuerySchema,
  createSupportTicketSchema,
  settingKeyParamsSchema,
  suspendUserSchema,
  ticketIdParamsSchema,
  updatePlatformSettingSchema,
  updateSupportTicketSchema,
  userIdParamsSchema
} from './adminOps.validators.js';

export const supportRouter = Router();
supportRouter.use(requireAuth, requireCsrfIfCookieAuth, requireRole('OWNER', 'TENANT'));

supportRouter.get(
  '/tickets',
  asyncHandler(async (req, res) => {
    const tickets = await listUserSupportTickets(req.auth!.userId);
    res.status(200).json({ success: true, data: { tickets } });
  })
);

supportRouter.post(
  '/tickets',
  validateRequest({ body: createSupportTicketSchema }),
  asyncHandler(async (req, res) => {
    const ticket = await createSupportTicket(req.auth!.userId, req.auth!.role, req.body);
    res.status(201).json({ success: true, data: { ticket } });
  })
);

export const adminOpsRouter = Router();
adminOpsRouter.use(requireAuth, requireCsrfIfCookieAuth, requireRole('SUPER_ADMIN'));

adminOpsRouter.get(
  '/owners',
  validateRequest({ query: adminListQuerySchema }),
  asyncHandler(async (req, res) => {
    const data = await adminListOwners(req.query as never);
    res.status(200).json({ success: true, data });
  })
);

adminOpsRouter.get(
  '/tenants',
  validateRequest({ query: adminListQuerySchema }),
  asyncHandler(async (req, res) => {
    const data = await adminListTenants(req.query as never);
    res.status(200).json({ success: true, data });
  })
);

adminOpsRouter.post(
  '/owners/:userId/suspend',
  validateRequest({ params: userIdParamsSchema, body: suspendUserSchema }),
  asyncHandler(async (req, res) => {
    const data = await adminSetUserStatus(req.auth!.userId, req.params.userId!, 'SUSPENDED', req.body.reason);
    res.status(200).json({ success: true, data });
  })
);

adminOpsRouter.post(
  '/owners/:userId/restore',
  validateRequest({ params: userIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const data = await adminSetUserStatus(req.auth!.userId, req.params.userId!, 'ACTIVE', 'Restored by Super Admin');
    res.status(200).json({ success: true, data });
  })
);

adminOpsRouter.get(
  '/audit-logs',
  validateRequest({ query: adminListQuerySchema }),
  asyncHandler(async (req, res) => {
    const q = req.query as unknown as { page: number; limit: number };
    const data = await adminListAuditLogs({ page: q.page, limit: q.limit });
    res.status(200).json({ success: true, data });
  })
);

adminOpsRouter.get(
  '/support/tickets',
  asyncHandler(async (_req, res) => {
    const tickets = await adminListAllSupportTickets();
    res.status(200).json({ success: true, data: { tickets } });
  })
);

adminOpsRouter.patch(
  '/support/tickets/:ticketId',
  validateRequest({ params: ticketIdParamsSchema, body: updateSupportTicketSchema }),
  asyncHandler(async (req, res) => {
    const data = await adminUpdateSupportTicket(req.auth!.userId, req.params.ticketId!, req.body);
    res.status(200).json({ success: true, data });
  })
);

adminOpsRouter.get(
  '/settings',
  asyncHandler(async (_req, res) => {
    const settings = await adminGetPlatformSettings();
    res.status(200).json({ success: true, data: { settings } });
  })
);

adminOpsRouter.put(
  '/settings/:key',
  validateRequest({ params: settingKeyParamsSchema, body: updatePlatformSettingSchema }),
  asyncHandler(async (req, res) => {
    const setting = await adminUpsertPlatformSetting(req.auth!.userId, req.params.key!, req.body.value);
    res.status(200).json({ success: true, data: { setting } });
  })
);
