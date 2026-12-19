import { closeDb, pingDatabase } from './config/database.js';
import { env } from './config/env.js';
import { startBackgroundJobs, stopBackgroundJobs } from './jobs/scheduler.js';
import { createApp } from './app.js';
import { logger } from './utils/logger.js';

async function bootstrap() {
  const app = createApp();

  try {
    const db = await pingDatabase();
    logger.info({ sqliteVersion: db.sqliteVersion, latencyMs: db.latencyMs }, 'Turso/libSQL connection verified');
  } catch (err) {
    logger.warn({ err }, 'Initial database ping failed during startup; readiness probe will report 503 until reachable');
  }

  const server = app.listen(env.PORT, () => {
    logger.info(
      { port: env.PORT, apiPrefix: env.API_PREFIX, docs: `http://localhost:${env.PORT}/api/docs` },
      `${env.APP_NAME} backend listening`
    );
    if (env.NODE_ENV !== 'test') {
      startBackgroundJobs();
    }
  });

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Shutting down backend gracefully');
    stopBackgroundJobs();
    server.close(async () => {
      await closeDb();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

bootstrap().catch((err) => {
  logger.fatal({ err }, 'Failed to start backend');
  process.exit(1);
});
