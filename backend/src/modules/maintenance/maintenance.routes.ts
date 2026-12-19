import { Router } from 'express';
import { requireAuth, requireCsrfIfCookieAuth, requireRole } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  addMaintenanceComment,
  createMaintenanceRequest,
  getMaintenanceDetail,
  listMaintenanceRequests,
  updateMaintenanceRequest
} from './maintenance.service.js';
import {
  addMaintenanceCommentSchema,
  createMaintenanceRequestSchema,
  listMaintenanceQuerySchema,
  maintenanceIdParamsSchema,
  updateMaintenanceRequestSchema
} from './maintenance.validators.js';

export const maintenanceRouter = Router();

maintenanceRouter.use(requireAuth, requireCsrfIfCookieAuth);

maintenanceRouter.get(
  '/',
  requireRole('OWNER', 'TENANT', 'SUPER_ADMIN'),
  validateRequest({ query: listMaintenanceQuerySchema }),
  asyncHandler(async (req, res) => {
    const data = await listMaintenanceRequests(
      { userId: req.auth!.userId, role: req.auth!.role },
      req.query as never
    );
    res.status(200).json({ success: true, data });
  })
);

maintenanceRouter.post(
  '/',
  requireRole('TENANT'),
  validateRequest({ body: createMaintenanceRequestSchema }),
  asyncHandler(async (req, res) => {
    const requestItem = await createMaintenanceRequest(req.auth!.userId, req.body);
    res.status(201).json({ success: true, data: { request: requestItem } });
  })
);

maintenanceRouter.get(
  '/:requestId',
  requireRole('OWNER', 'TENANT', 'SUPER_ADMIN'),
  validateRequest({ params: maintenanceIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const requestItem = await getMaintenanceDetail(
      { userId: req.auth!.userId, role: req.auth!.role },
      req.params.requestId!
    );
    res.status(200).json({ success: true, data: { request: requestItem } });
  })
);

maintenanceRouter.patch(
  '/:requestId',
  requireRole('OWNER'),
  validateRequest({ params: maintenanceIdParamsSchema, body: updateMaintenanceRequestSchema }),
  asyncHandler(async (req, res) => {
    const requestItem = await updateMaintenanceRequest(req.auth!.userId, req.params.requestId!, req.body);
    res.status(200).json({ success: true, data: { request: requestItem } });
  })
);

maintenanceRouter.post(
  '/:requestId/comments',
  requireRole('OWNER', 'TENANT'),
  validateRequest({ params: maintenanceIdParamsSchema, body: addMaintenanceCommentSchema }),
  asyncHandler(async (req, res) => {
    const requestItem = await addMaintenanceComment(
      { userId: req.auth!.userId, role: req.auth!.role },
      req.params.requestId!,
      req.body
    );
    res.status(201).json({ success: true, data: { request: requestItem } });
  })
);
