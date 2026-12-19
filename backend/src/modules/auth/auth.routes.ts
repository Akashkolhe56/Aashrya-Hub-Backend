import { Router, type Request } from 'express';
import {
  AUTH_COOKIES,
  clearAuthCookies,
  requireAuth,
  requireCsrfIfCookieAuth,
  requireRole,
  setAuthCookies
} from '../../middleware/auth.js';
import { createAuthRateLimiter } from '../../middleware/rateLimiters.js';
import { validateRequest } from '../../middleware/validate.js';
import { BadRequestError } from '../../utils/appError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  getCurrentUser,
  listUserSessions,
  loginUser,
  refreshSession,
  registerUser,
  resetPasswordWithOtp,
  revokeAllUserSessions,
  revokeSession,
  sendPublicOtp,
  updateCurrentUserProfile,
  verifyOtpAndActivate
} from './auth.service.js';
import {
  forgotPasswordSchema,
  loginSchema,
  refreshSchema,
  registerSchema,
  resetPasswordSchema,
  sendOtpSchema,
  sessionIdParamsSchema,
  updateProfileSchema,
  verifyOtpSchema
} from './auth.validators.js';

export const authRouter = Router();

const authLimiter = createAuthRateLimiter(30, 15 * 60 * 1000);

function getMeta(req: Request) {
  return {
    ipAddress: req.ip ?? null,
    userAgent: req.header('user-agent') ?? null
  };
}

authRouter.post(
  '/register',
  authLimiter,
  validateRequest({ body: registerSchema }),
  asyncHandler(async (req, res) => {
    const result = await registerUser(req.body, getMeta(req));
    res.status(201).json({ success: true, data: result });
  })
);

authRouter.post(
  '/otp/send',
  authLimiter,
  validateRequest({ body: sendOtpSchema }),
  asyncHandler(async (req, res) => {
    const result = await sendPublicOtp(req.body);
    res.status(200).json({ success: true, data: result });
  })
);

authRouter.post(
  '/otp/verify',
  authLimiter,
  validateRequest({ body: verifyOtpSchema }),
  asyncHandler(async (req, res) => {
    const result = await verifyOtpAndActivate(req.body, getMeta(req));

    if (result.session && req.body.clientType === 'web') {
      const csrfToken = setAuthCookies(res, result.session.accessToken, result.session.refreshToken);
      res.status(200).json({
        success: true,
        data: {
          verified: true,
          user: result.session.user,
          sessionId: result.session.sessionId,
          expiresInSeconds: result.session.expiresInSeconds,
          csrfToken
        }
      });
      return;
    }

    res.status(200).json({ success: true, data: result });
  })
);

authRouter.post(
  '/login',
  authLimiter,
  validateRequest({ body: loginSchema }),
  asyncHandler(async (req, res) => {
    const session = await loginUser(req.body, getMeta(req));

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

    res.status(200).json({
      success: true,
      data: session
    });
  })
);

authRouter.post(
  '/refresh',
  authLimiter,
  validateRequest({ body: refreshSchema }),
  asyncHandler(async (req, res) => {
    const rawToken =
      (typeof req.body.refreshToken === 'string' && req.body.refreshToken) ||
      (typeof req.cookies?.[AUTH_COOKIES.REFRESH] === 'string' && req.cookies[AUTH_COOKIES.REFRESH]);

    if (!rawToken) {
      throw new BadRequestError('Refresh token is required', undefined, 'REFRESH_TOKEN_REQUIRED');
    }

    const session = await refreshSession(rawToken, getMeta(req));

    if (req.body.clientType === 'web' && req.cookies?.[AUTH_COOKIES.REFRESH]) {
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

authRouter.post(
  '/forgot-password',
  authLimiter,
  validateRequest({ body: forgotPasswordSchema }),
  asyncHandler(async (req, res) => {
    const result = await sendPublicOtp({
      targetType: req.body.targetType,
      targetValue: req.body.targetValue,
      purpose: 'RESET_PASSWORD'
    });
    res.status(200).json({ success: true, data: result });
  })
);

authRouter.post(
  '/reset-password',
  authLimiter,
  validateRequest({ body: resetPasswordSchema }),
  asyncHandler(async (req, res) => {
    await resetPasswordWithOtp(req.body, getMeta(req));
    clearAuthCookies(res);
    res.status(200).json({
      success: true,
      data: { message: 'Password updated and all existing sessions have been revoked.' }
    });
  })
);

authRouter.post(
  '/logout',
  requireAuth,
  requireCsrfIfCookieAuth,
  asyncHandler(async (req, res) => {
    await revokeSession(req.auth!.userId, req.auth!.sessionId);
    clearAuthCookies(res);
    res.status(200).json({ success: true, data: { loggedOut: true } });
  })
);

authRouter.post(
  '/logout-all',
  requireAuth,
  requireCsrfIfCookieAuth,
  asyncHandler(async (req, res) => {
    const revokedCount = await revokeAllUserSessions(req.auth!.userId);
    clearAuthCookies(res);
    res.status(200).json({ success: true, data: { revokedCount } });
  })
);

authRouter.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await getCurrentUser(req.auth!.userId);
    res.status(200).json({ success: true, data: { user } });
  })
);

authRouter.patch(
  '/me/profile',
  requireAuth,
  requireCsrfIfCookieAuth,
  requireRole('OWNER', 'TENANT'),
  validateRequest({ body: updateProfileSchema }),
  asyncHandler(async (req, res) => {
    const user = await updateCurrentUserProfile(req.auth!.userId, req.auth!.role, req.body);
    res.status(200).json({ success: true, data: { user } });
  })
);

authRouter.get(
  '/sessions',
  requireAuth,
  asyncHandler(async (req, res) => {
    const sessions = await listUserSessions(req.auth!.userId, req.auth!.sessionId);
    res.status(200).json({ success: true, data: { sessions } });
  })
);

authRouter.delete(
  '/sessions/:sessionId',
  requireAuth,
  requireCsrfIfCookieAuth,
  validateRequest({ params: sessionIdParamsSchema }),
  asyncHandler(async (req, res) => {
    await revokeSession(req.auth!.userId, req.params.sessionId!);
    res.status(200).json({ success: true, data: { revoked: true } });
  })
);
