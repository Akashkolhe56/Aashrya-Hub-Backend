import { Router } from 'express';
import { pingDatabase } from '../../config/database.js';
import { env } from '../../config/env.js';
import { ServiceUnavailableError } from '../../utils/appError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';

export const healthRouter = Router();

healthRouter.get('/health', (_req, res) => {
  res.status(200).json({
    success: true,
    data: {
      status: 'ok',
      service: 'aashrya-hub-backend',
      version: '1.0.0',
      timestamp: new Date().toISOString()
    }
  });
});

healthRouter.get(
  '/health/ready',
  asyncHandler(async (_req, res) => {
    try {
      const db = await pingDatabase();
      if (!db.ok) {
        throw new ServiceUnavailableError('Database ping returned unhealthy status', 'DB_UNHEALTHY');
      }
      res.status(200).json({
        success: true,
        data: {
          status: 'ready',
          database: {
            connected: true,
            sqliteVersion: db.sqliteVersion,
            latencyMs: db.latencyMs
          },
          timestamp: new Date().toISOString()
        }
      });
    } catch (err) {
      if (err instanceof ServiceUnavailableError) throw err;
      throw new ServiceUnavailableError('Unable to reach database', 'DB_UNAVAILABLE');
    }
  })
);

healthRouter.get('/meta', (_req, res) => {
  res.status(200).json({
    success: true,
    data: {
      name: env.APP_NAME,
      apiVersion: 'v1',
      environment: env.NODE_ENV,
      currency: 'INR',
      integrations: {
        storageProvider: env.STORAGE_PROVIDER,
        subscriptionPaymentProvider: env.PAYMENT_SUBSCRIPTION_PROVIDER,
        rentPaymentProvider: env.PAYMENT_RENT_PROVIDER,
        paymentDemoMode: env.PAYMENT_DEMO_MODE,
        smsProvider: env.SMS_PROVIDER,
        emailProvider: env.EMAIL_PROVIDER,
        whatsappProvider: env.WHATSAPP_PROVIDER,
        aiProvider: env.AI_PROVIDER
      }
    }
  });
});
