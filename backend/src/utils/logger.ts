import pino from 'pino';
import { env } from '../config/env.js';

export const logger = pino({
  name: 'aashrya-hub-api',
  level: env.NODE_ENV === 'test' ? 'silent' : env.LOG_LEVEL,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.cookie',
      'res.headers["set-cookie"]',
      '*.password',
      '*.passwordHash',
      '*.refreshToken',
      '*.accessToken',
      '*.authToken',
      '*.aadhaar',
      '*.pan'
    ],
    censor: '[REDACTED]'
  },
  base: {
    service: 'aashrya-hub-backend',
    env: env.NODE_ENV
  },
  timestamp: pino.stdTimeFunctions.isoTime
});
