import { Router } from 'express';
import { requireAuth, requireCsrfIfCookieAuth, requireRole } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { publishSyncEvent } from '../sync/sync.service.js';
import {
  approveTenancyRequest,
  assignDirectTenancy,
  createRentRevision,
  getTenancyDetail,
  listOwnerTenancies,
  listTenantTenancies,
  processMoveOut,
  rejectTenancyRequest,
  renewTenancyLease
} from './tenancies.service.js';
import {
  approveTenancySchema,
  assignDirectTenancySchema,
  leaseRenewalSchema,
  listTenanciesQuerySchema,
  moveOutSchema,
  rejectTenancySchema,
  rentRevisionSchema,
  tenancyIdParamsSchema
} from './tenancies.validators.js';

export const tenanciesRouter = Router();

tenanciesRouter.use(requireAuth, requireCsrfIfCookieAuth);

// Tenant read endpoint
tenanciesRouter.get(
  '/my',
  requireRole('TENANT'),
  asyncHandler(async (req, res) => {
    const tenancies = await listTenantTenancies(req.auth!.userId);
    res.status(200).json({ success: true, data: { tenancies } });
  })
);

// Owner list & direct assignment
tenanciesRouter.get(
  '/',
  requireRole('OWNER'),
  validateRequest({ query: listTenanciesQuerySchema }),
  asyncHandler(async (req, res) => {
    const result = await listOwnerTenancies(req.auth!.userId, req.query as never);
    res.status(200).json({ success: true, data: result });
  })
);

tenanciesRouter.post(
  '/assign',
  requireRole('OWNER'),
  validateRequest({ body: assignDirectTenancySchema }),
  asyncHandler(async (req, res) => {
    const tenancy = await assignDirectTenancy(req.auth!.userId, req.body);
    res.status(201).json({ success: true, data: { tenancy } });
  })
);

// Shared authorized detail (Owner of tenancy OR Tenant of tenancy)
tenanciesRouter.get(
  '/:tenancyId',
  requireRole('OWNER', 'TENANT', 'SUPER_ADMIN'),
  validateRequest({ params: tenancyIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const tenancy = await getTenancyDetail(
      { userId: req.auth!.userId, role: req.auth!.role },
      req.params.tenancyId!
    );
    res.status(200).json({ success: true, data: { tenancy } });
  })
);

tenanciesRouter.post(
  '/:tenancyId/approve',
  requireRole('OWNER'),
  validateRequest({ params: tenancyIdParamsSchema, body: approveTenancySchema }),
  asyncHandler(async (req, res) => {
    const tenancy = await approveTenancyRequest(req.auth!.userId, req.params.tenancyId!, req.body);
    publishSyncEvent({
      targetUserIds: [req.auth!.userId, String(tenancy.tenant?.id ?? '')],
      eventType: 'tenancy.updated',
      entityType: 'TENANCY',
      entityId: String(tenancy.id ?? req.params.tenancyId!)
    });
    res.status(200).json({ success: true, data: { tenancy } });
  })
);

tenanciesRouter.post(
  '/:tenancyId/reject',
  requireRole('OWNER'),
  validateRequest({ params: tenancyIdParamsSchema, body: rejectTenancySchema }),
  asyncHandler(async (req, res) => {
    const tenancy = await rejectTenancyRequest(req.auth!.userId, req.params.tenancyId!, req.body.reason);
    res.status(200).json({ success: true, data: { tenancy } });
  })
);

tenanciesRouter.post(
  '/:tenancyId/rent-revision',
  requireRole('OWNER'),
  validateRequest({ params: tenancyIdParamsSchema, body: rentRevisionSchema }),
  asyncHandler(async (req, res) => {
    const tenancy = await createRentRevision(req.auth!.userId, req.params.tenancyId!, req.body);
    res.status(200).json({ success: true, data: { tenancy } });
  })
);

tenanciesRouter.post(
  '/:tenancyId/lease-renewal',
  requireRole('OWNER'),
  validateRequest({ params: tenancyIdParamsSchema, body: leaseRenewalSchema }),
  asyncHandler(async (req, res) => {
    const tenancy = await renewTenancyLease(req.auth!.userId, req.params.tenancyId!, req.body);
    res.status(200).json({ success: true, data: { tenancy } });
  })
);

tenanciesRouter.post(
  '/:tenancyId/move-out',
  requireRole('OWNER'),
  validateRequest({ params: tenancyIdParamsSchema, body: moveOutSchema }),
  asyncHandler(async (req, res) => {
    const tenancy = await processMoveOut(req.auth!.userId, req.params.tenancyId!, req.body);
    res.status(200).json({ success: true, data: { tenancy } });
  })
);
