import { Router } from 'express';
import { requireAuth, requireCsrfIfCookieAuth, requireRole } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { archiveUnit, createUnit, getUnitDetail, listUnits, updateUnit } from './units.service.js';
import {
  createUnitSchema,
  listUnitsQuerySchema,
  unitIdParamsSchema,
  updateUnitSchema
} from './units.validators.js';

export const unitsRouter = Router();

unitsRouter.use(requireAuth, requireCsrfIfCookieAuth, requireRole('OWNER'));

unitsRouter.get(
  '/',
  validateRequest({ query: listUnitsQuerySchema }),
  asyncHandler(async (req, res) => {
    const result = await listUnits(req.auth!.userId, req.query as never);
    res.status(200).json({ success: true, data: result });
  })
);

unitsRouter.post(
  '/',
  validateRequest({ body: createUnitSchema }),
  asyncHandler(async (req, res) => {
    const unit = await createUnit(req.auth!.userId, req.body);
    res.status(201).json({ success: true, data: { unit } });
  })
);

unitsRouter.get(
  '/:unitId',
  validateRequest({ params: unitIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const unit = await getUnitDetail(req.auth!.userId, req.params.unitId!);
    res.status(200).json({ success: true, data: { unit } });
  })
);

unitsRouter.patch(
  '/:unitId',
  validateRequest({ params: unitIdParamsSchema, body: updateUnitSchema }),
  asyncHandler(async (req, res) => {
    const unit = await updateUnit(req.auth!.userId, req.params.unitId!, req.body);
    res.status(200).json({ success: true, data: { unit } });
  })
);

unitsRouter.delete(
  '/:unitId',
  validateRequest({ params: unitIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const unit = await archiveUnit(req.auth!.userId, req.params.unitId!);
    res.status(200).json({ success: true, data: { unit } });
  })
);
