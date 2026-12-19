import { Router } from 'express';
import { requireAuth, requireCsrfIfCookieAuth, requireRole, setAuthCookies } from '../../middleware/auth.js';
import { createAuthRateLimiter } from '../../middleware/rateLimiters.js';
import { validateRequest } from '../../middleware/validate.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { getCurrentUser, loginSuperAdmin } from './auth.service.js';
import { superAdminLoginSchema } from './auth.validators.js';

export const adminAuthRouter = Router();

const adminLimiter = createAuthRateLimiter(10, 15 * 60 * 1000);

adminAuthRouter.post(
  '/auth/login',
  adminLimiter,
  validateRequest({ body: superAdminLoginSchema }),
  asyncHandler(async (req, res) => {
    const session = await loginSuperAdmin(req.body, {
      ipAddress: req.ip ?? null,
      userAgent: req.header('user-agent') ?? null
    });

    if (req.body.clientType === 'web') {
      const csrfToken = setAuthCookies(res, session.accessToken, session.refreshToken);
      res.status(200).json({
        success: true,
        data: {
          user: session.user,
          sessionId: session.sessionId,
          expiresInSeconds: session.expiresInSeconds,
          csrfToken
        }
      });
      return;
    }

    res.status(200).json({ success: true, data: session });
  })
);

adminAuthRouter.get(
  '/auth/me',
  requireAuth,
  requireCsrfIfCookieAuth,
  requireRole('SUPER_ADMIN'),
  asyncHandler(async (req, res) => {
    const user = await getCurrentUser(req.auth!.userId);
    res.status(200).json({ success: true, data: { user } });
  })
);
