import { Router } from 'express';
import { requireAuth, requireCsrfIfCookieAuth, requireRole } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { publishSyncEvent } from '../sync/sync.service.js';
import {
  addWarehouseFacility,
  archiveProperty,
  createProperty,
  getOwnerPortfolioOverview,
  getPropertyDashboard,
  getPropertyDetail,
  listOwnerProperties,
  removeWarehouseFacility,
  updateProperty
} from './properties.service.js';
import {
  addWarehouseFacilitySchema,
  createPropertySchema,
  facilityParamsSchema,
  listPropertiesQuerySchema,
  portfolioFilterQuerySchema,
  propertyIdParamsSchema,
  updatePropertySchema
} from './properties.validators.js';

export const propertiesRouter = Router();

propertiesRouter.use(requireAuth, requireCsrfIfCookieAuth, requireRole('OWNER'));

propertiesRouter.get(
  '/portfolio/overview',
  validateRequest({ query: portfolioFilterQuerySchema }),
  asyncHandler(async (req, res) => {
    const overview = await getOwnerPortfolioOverview(req.auth!.userId, req.query as never);
    res.status(200).json({ success: true, data: overview });
  })
);

propertiesRouter.get(
  '/',
  validateRequest({ query: listPropertiesQuerySchema }),
  asyncHandler(async (req, res) => {
    const result = await listOwnerProperties(req.auth!.userId, req.query as never);
    res.status(200).json({ success: true, data: result });
  })
);

propertiesRouter.post(
  '/',
  validateRequest({ body: createPropertySchema }),
  asyncHandler(async (req, res) => {
    const property = await createProperty(req.auth!.userId, req.body);
    publishSyncEvent({
      targetUserIds: [req.auth!.userId],
      eventType: 'property.updated',
      entityType: 'PROPERTY',
      entityId: String(property.id ?? '')
    });
    res.status(201).json({ success: true, data: { property } });
  })
);

propertiesRouter.get(
  '/:propertyId',
  validateRequest({ params: propertyIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const property = await getPropertyDetail(req.auth!.userId, req.params.propertyId!);
    res.status(200).json({ success: true, data: { property } });
  })
);

propertiesRouter.get(
  '/:propertyId/dashboard',
  validateRequest({ params: propertyIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const dashboard = await getPropertyDashboard(req.auth!.userId, req.params.propertyId!);
    res.status(200).json({ success: true, data: dashboard });
  })
);

propertiesRouter.patch(
  '/:propertyId',
  validateRequest({ params: propertyIdParamsSchema, body: updatePropertySchema }),
  asyncHandler(async (req, res) => {
    const property = await updateProperty(req.auth!.userId, req.params.propertyId!, req.body);
    res.status(200).json({ success: true, data: { property } });
  })
);

propertiesRouter.delete(
  '/:propertyId',
  validateRequest({ params: propertyIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const property = await archiveProperty(req.auth!.userId, req.params.propertyId!);
    res.status(200).json({ success: true, data: { property } });
  })
);

propertiesRouter.post(
  '/:propertyId/facilities',
  validateRequest({ params: propertyIdParamsSchema, body: addWarehouseFacilitySchema }),
  asyncHandler(async (req, res) => {
    const facility = await addWarehouseFacility(req.auth!.userId, req.params.propertyId!, req.body);
    res.status(201).json({ success: true, data: { facility } });
  })
);

propertiesRouter.delete(
  '/:propertyId/facilities/:facilityId',
  validateRequest({ params: facilityParamsSchema }),
  asyncHandler(async (req, res) => {
    await removeWarehouseFacility(req.auth!.userId, req.params.propertyId!, req.params.facilityId!);
    res.status(200).json({ success: true, data: { deleted: true } });
  })
);
