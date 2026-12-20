import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const testDbFile = path.resolve(__dirname, '..', `.test-foundation-${Date.now()}.db`);

// Force isolated local libSQL DB for deterministic offline unit/integration tests
process.env.NODE_ENV = 'test';
process.env.TURSO_DATABASE_URL = `file:${testDbFile}`;
process.env.TURSO_AUTH_TOKEN = '';
process.env.ALLOWED_ORIGINS = 'http://localhost:3000';

const express = (await import('express')).default;
const { createApp } = await import('../src/app.js');
const { closeDb } = await import('../src/config/database.js');
const { errorHandler } = await import('../src/middleware/errorHandler.js');
const { attachRequestId } = await import('../src/middleware/requestLogger.js');
const { validateRequest } = await import('../src/middleware/validate.js');
const { rupeesToPaise, paiseToRupees, formatInrFromPaise } = await import('../src/utils/money.js');
const { buildPaginationMeta } = await import('../src/utils/pagination.js');

describe('Backend Foundation (Milestone 3)', () => {
  const app = createApp();

  const validationApp = express();
  validationApp.use(attachRequestId);
  validationApp.use(express.json());
  validationApp.post(
    '/api/v1/__test-validate',
    validateRequest({
      body: z.object({
        amountPaise: z.number().int().positive(),
        label: z.string().min(2)
      })
    }),
    (req, res) => {
      res.status(200).json({ success: true, data: req.body });
    }
  );
  validationApp.use(errorHandler);

  beforeAll(async () => {
    // Ensure clean state
  });

  afterAll(async () => {
    await closeDb();
    await fs.rm(testDbFile, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-wal`, { force: true }).catch(() => {});
    await fs.rm(`${testDbFile}-shm`, { force: true }).catch(() => {});
  });

  it('GET /api/v1/health returns 200 with request id and security headers', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('ok');
    expect(res.headers['x-request-id']).toBeTruthy();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['ratelimit-limit']).toBeTruthy();
  });

  it('GET /api/v1/health/ready verifies database connectivity', async () => {
    const res = await request(app).get('/api/v1/health/ready');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.status).toBe('ready');
    expect(res.body.data.database.connected).toBe(true);
    expect(typeof res.body.data.database.latencyMs).toBe('number');
  });

  it('GET /api/v1/meta returns non-sensitive platform metadata', async () => {
    const res = await request(app).get('/api/v1/meta');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.apiVersion).toBe('v1');
    expect(res.body.data.currency).toBe('INR');
    expect(res.body.data).not.toHaveProperty('TURSO_AUTH_TOKEN');
  });

  it('GET /api/docs.json serves valid OpenAPI 3.0.3 specification', async () => {
    const res = await request(app).get('/api/docs.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.0.3');
    expect(res.body.info.title).toBe('Aashrya Hub REST API');
    expect(res.body.paths['/health']).toBeDefined();
    expect(res.body.paths['/health/ready']).toBeDefined();
  });

  it('returns standard 404 error envelope for unknown routes', async () => {
    const res = await request(app).get('/api/v1/does-not-exist');
    expect(res.status).toBe(404);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('ROUTE_NOT_FOUND');
    expect(res.body.error.requestId).toBeTruthy();
  });

  it('blocks disallowed CORS origins with 403', async () => {
    const res = await request(app)
      .get('/api/v1/health')
      .set('Origin', 'https://evil-domain.example');
    expect(res.status).toBe(403);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('CORS_FORBIDDEN');
  });

  it('GET /api/docs/ serves Swagger UI HTML', async () => {
    const res = await request(app).get('/api/docs/');
    expect(res.status).toBe(200);
    expect(res.text).toContain('Swagger UI');
  });

  it('returns structured VALIDATION_ERROR from Zod middleware', async () => {
    const res = await request(validationApp)
      .post('/api/v1/__test-validate')
      .send({ amountPaise: -10, label: 'a' });
    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(Array.isArray(res.body.error.details)).toBe(true);
    expect(res.body.error.details.length).toBe(2);

    const validRes = await request(validationApp)
      .post('/api/v1/__test-validate')
      .send({ amountPaise: 50000, label: 'Rent' });
    expect(validRes.status).toBe(200);
    expect(validRes.body.data).toEqual({ amountPaise: 50000, label: 'Rent' });
  });

  it('computes integer paise and pagination metadata accurately', () => {
    expect(rupeesToPaise(8000)).toBe(800000);
    expect(paiseToRupees(1000000)).toBe(10000);
    expect(formatInrFromPaise(149900)).toContain('1,499');
    expect(buildPaginationMeta(2, 20, 45)).toEqual({
      page: 2,
      limit: 20,
      total: 45,
      totalPages: 3,
      hasNextPage: true,
      hasPreviousPage: true
    });
  });

  it('handles X-Forwarded-For cleanly behind 1 reverse proxy hop without express-rate-limit errors', async () => {
    const proxyApp = createApp();
    proxyApp.set('trust proxy', 1);
    const res = await request(proxyApp)
      .get('/api/v1/health')
      .set('X-Forwarded-For', '203.0.113.10');
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('ok');
  });
});
