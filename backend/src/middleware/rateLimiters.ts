import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

function rateLimitPayload(message: string) {
  return (_req: unknown, _res: unknown) => ({
    success: false,
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message
    }
  });
}

export function createStandardRateLimiter(max = 300, windowMs = 15 * 60 * 1000) {
  return rateLimit({
    windowMs,
    max: env.NODE_ENV === 'test' ? 1000 : max,
    standardHeaders: true,
    legacyHeaders: false,
    message: rateLimitPayload('Too many requests, please try again later.')
  });
}

export function createAuthRateLimiter(max = 20, windowMs = 15 * 60 * 1000) {
  return rateLimit({
    windowMs,
    max: env.NODE_ENV === 'test' ? 500 : max,
    standardHeaders: true,
    legacyHeaders: false,
    message: rateLimitPayload('Too many authentication attempts, please wait before retrying.')
  });
}
