import { Router } from 'express';
import { requireAuth, requireCsrfIfCookieAuth, requireRole } from '../../middleware/auth.js';
import { validateRequest } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  listOwnerInvitations,
  previewInvitationForTenant,
  revokeInvitation,
  rotateUnitInvitation,
  submitJoinRequestByInvitation
} from './invitations.service.js';
import {
  invitationCodeParamsSchema,
  invitationIdParamsSchema,
  joinByInvitationSchema,
  listInvitationsQuerySchema,
  rotateInvitationSchema
} from './invitations.validators.js';

export const invitationsRouter = Router();

invitationsRouter.use(requireAuth, requireCsrfIfCookieAuth);

// Owner routes
invitationsRouter.get(
  '/',
  requireRole('OWNER'),
  validateRequest({ query: listInvitationsQuerySchema }),
  asyncHandler(async (req, res) => {
    const invitations = await listOwnerInvitations(req.auth!.userId, req.query as never);
    res.status(200).json({ success: true, data: { invitations } });
  })
);

invitationsRouter.post(
  '/rotate',
  requireRole('OWNER'),
  validateRequest({ body: rotateInvitationSchema }),
  asyncHandler(async (req, res) => {
    const invitation = await rotateUnitInvitation(req.auth!.userId, req.body);
    res.status(201).json({ success: true, data: { invitation } });
  })
);

invitationsRouter.post(
  '/:invitationId/revoke',
  requireRole('OWNER'),
  validateRequest({ params: invitationIdParamsSchema }),
  asyncHandler(async (req, res) => {
    await revokeInvitation(req.auth!.userId, req.params.invitationId!);
    res.status(200).json({ success: true, data: { revoked: true } });
  })
);

// Tenant routes
invitationsRouter.get(
  '/preview/:invitationCode',
  requireRole('TENANT'),
  validateRequest({ params: invitationCodeParamsSchema }),
  asyncHandler(async (req, res) => {
    const preview = await previewInvitationForTenant(req.params.invitationCode!);
    res.status(200).json({ success: true, data: preview });
  })
);

invitationsRouter.post(
  '/join',
  requireRole('TENANT'),
  validateRequest({ body: joinByInvitationSchema }),
  asyncHandler(async (req, res) => {
    const result = await submitJoinRequestByInvitation(req.auth!.userId, req.body);
    res.status(201).json({ success: true, data: result });
  })
);
