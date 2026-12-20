import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { getDb } from '../config/database.js';
import { env } from '../config/env.js';
import type { UserRole } from '../types/express.js';
import { ForbiddenError, UnauthorizedError } from '../utils/appError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { generateOpaqueToken, timingSafeEqualHex, verifyAccessToken } from '../utils/crypto.js';

export const AUTH_COOKIES = {
  ACCESS: 'ah_access_token',
  REFRESH: 'ah_refresh_token',
  CSRF: 'ah_csrf_token'
} as const;

export function setAuthCookies(res: Response, accessToken: string, refreshToken: string): string {
  const csrfToken = generateOpaqueToken(24);
  const common = {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    domain: !env.COOKIE_DOMAIN || env.COOKIE_DOMAIN === 'localhost' ? undefined : env.COOKIE_DOMAIN,
    path: '/'
  };

  res.cookie(AUTH_COOKIES.ACCESS, accessToken, {
    ...common,
    maxAge: env.ACCESS_TOKEN_TTL_SECONDS * 1000
  });
  res.cookie(AUTH_COOKIES.REFRESH, refreshToken, {
    ...common,
    maxAge: env.REFRESH_TOKEN_TTL_SECONDS * 1000
  });
  // Readable by same-origin web frontend for double-submit CSRF header
  res.cookie(AUTH_COOKIES.CSRF, csrfToken, {
    httpOnly: false,
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    domain: !env.COOKIE_DOMAIN || env.COOKIE_DOMAIN === 'localhost' ? undefined : env.COOKIE_DOMAIN,
    path: '/',
    maxAge: env.REFRESH_TOKEN_TTL_SECONDS * 1000
  });

  return csrfToken;
}

export function clearAuthCookies(res: Response): void {
  const common = {
    secure: env.COOKIE_SECURE,
    sameSite: env.COOKIE_SAME_SITE,
    domain: !env.COOKIE_DOMAIN || env.COOKIE_DOMAIN === 'localhost' ? undefined : env.COOKIE_DOMAIN,
    path: '/'
  };
  res.clearCookie(AUTH_COOKIES.ACCESS, { ...common, httpOnly: true });
  res.clearCookie(AUTH_COOKIES.REFRESH, { ...common, httpOnly: true });
  res.clearCookie(AUTH_COOKIES.CSRF, { ...common, httpOnly: false });
}

function extractAccessToken(req: Request): { token: string | null; viaCookie: boolean } {
  const authHeader = req.header('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) return { token, viaCookie: false };
  }

  const cookieToken = req.cookies?.[AUTH_COOKIES.ACCESS];
  if (typeof cookieToken === 'string' && cookieToken.length > 0) {
    return { token: cookieToken, viaCookie: true };
  }

  return { token: null, viaCookie: false };
}

/**
 * Enforces double-submit CSRF protection for cookie-authenticated state-changing requests.
 * Pure Bearer-token clients (Flutter mobile / API tokens) do not use auth cookies and skip CSRF.
 */
export function requireCsrfIfCookieAuth(req: Request, _res: Response, next: NextFunction): void {
  const method = req.method.toUpperCase();
  if (['GET', 'HEAD', 'OPTIONS'].includes(method)) {
    next();
    return;
  }

  const authHeader = req.header('authorization');
  if (authHeader?.startsWith('Bearer ')) {
    next();
    return;
  }

  const hasAuthCookie = Boolean(req.cookies?.[AUTH_COOKIES.ACCESS] || req.cookies?.[AUTH_COOKIES.REFRESH]);
  if (!hasAuthCookie) {
    next();
    return;
  }

  const csrfCookie = req.cookies?.[AUTH_COOKIES.CSRF];
  const csrfHeader = req.header('x-csrf-token');

  if (
    typeof csrfCookie !== 'string' ||
    typeof csrfHeader !== 'string' ||
    !csrfCookie ||
    !timingSafeEqualHex(csrfCookie, csrfHeader)
  ) {
    next(new ForbiddenError('Invalid or missing CSRF token', 'CSRF_VALIDATION_FAILED'));
    return;
  }

  next();
}

export const requireAuth: RequestHandler = asyncHandler(async (req, _res, next) => {
  const { token } = extractAccessToken(req);
  if (!token) {
    throw new UnauthorizedError('Authentication required', 'AUTH_REQUIRED');
  }

  let claims;
  try {
    claims = await verifyAccessToken(token);
  } catch {
    throw new UnauthorizedError('Invalid or expired access token', 'INVALID_TOKEN');
  }

  const db = await getDb();
  const result = await db.execute({
    sql: `SELECT
            u.id AS user_id,
            u.email,
            u.phone,
            u.role,
            u.status AS user_status,
            s.id AS session_id,
            s.revoked_at,
            s.expires_at
          FROM sessions s
          JOIN users u ON u.id = s.user_id
          WHERE s.id = ? AND s.user_id = ?
          LIMIT 1;`,
    args: [claims.sid, claims.sub]
  });

  const row = result.rows[0];
  if (!row) {
    throw new UnauthorizedError('Session not found', 'SESSION_INVALID');
  }

  if (row.revoked_at !== null) {
    throw new UnauthorizedError('Session has been revoked', 'SESSION_REVOKED');
  }

  if (String(row.expires_at) <= new Date().toISOString()) {
    throw new UnauthorizedError('Session has expired', 'SESSION_EXPIRED');
  }

  if (String(row.user_status) !== 'ACTIVE') {
    throw new ForbiddenError('Account is not active', 'ACCOUNT_INACTIVE');
  }

  req.auth = {
    userId: String(row.user_id),
    sessionId: String(row.session_id),
    role: String(row.role) as UserRole,
    email: row.email ? String(row.email) : null,
    phone: row.phone ? String(row.phone) : null
  };

  next();
});

export function requireRole(...allowedRoles: UserRole[]): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.auth) {
      next(new UnauthorizedError('Authentication required', 'AUTH_REQUIRED'));
      return;
    }

    if (!allowedRoles.includes(req.auth.role)) {
      next(new ForbiddenError('Insufficient permissions for this resource', 'ROLE_FORBIDDEN'));
      return;
    }

    next();
  };
}
