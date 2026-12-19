import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env.js';
import { buildOpenApiSpec } from './config/openapi.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createStandardRateLimiter } from './middleware/rateLimiters.js';
import { attachRequestId, httpLogger } from './middleware/requestLogger.js';
import { v1Router } from './routes/v1/index.js';
import { ForbiddenError } from './utils/appError.js';

export function createApp(): Express {
  const app = express();

  app.set('trust proxy', env.TRUST_PROXY);
  app.disable('x-powered-by');

  app.use(attachRequestId);
  app.use(httpLogger);
  app.use(
    helmet({
      contentSecurityPolicy: false
    })
  );

  app.use(
    cors({
      origin(origin, callback) {
        // Allow non-browser clients (Flutter mobile, curl, server-to-server) with no Origin header
        if (!origin) {
          callback(null, true);
          return;
        }
        if (env.allowedOriginsList.includes(origin)) {
          callback(null, true);
          return;
        }
        callback(new ForbiddenError(`Origin ${origin} is not allowed by CORS policy`, 'CORS_FORBIDDEN'));
      },
      credentials: true,
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-Request-Id']
    })
  );

  app.use(
    express.json({
      limit: '2mb',
      verify: (req, _res, buf) => {
        (req as express.Request).rawBody = buf;
      }
    })
  );
  app.use(express.urlencoded({ extended: false, limit: '2mb' }));
  app.use(cookieParser());

  app.use(env.API_PREFIX, createStandardRateLimiter());

  const openApiSpec = buildOpenApiSpec();
  app.get('/api/docs.json', (_req, res) => {
    res.status(200).json(openApiSpec);
  });
  app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openApiSpec, { explorer: false }));

  app.use(env.API_PREFIX, v1Router);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
