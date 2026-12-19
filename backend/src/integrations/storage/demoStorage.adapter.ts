import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from '../../config/env.js';
import { NotFoundError } from '../../utils/appError.js';
import { timingSafeEqualHex } from '../../utils/crypto.js';
import type { ObjectStorageAdapter } from './types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const defaultStorageRoot = path.resolve(__dirname, '..', '..', '..', '.private-storage');

export interface SignedLocalTokenPayload {
  docId: string;
  key: string;
  exp: number;
}

export function createSignedLocalToken(payload: SignedLocalTokenPayload): string {
  const encoded = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', env.ACCESS_TOKEN_SECRET)
    .update(encoded)
    .digest('hex');
  return `${encoded}.${sig}`;
}

export function verifySignedLocalToken(token: string): SignedLocalTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const expectedSig = crypto
    .createHmac('sha256', env.ACCESS_TOKEN_SECRET)
    .update(parts[0])
    .digest('hex');
  if (!timingSafeEqualHex(parts[1], expectedSig)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')) as SignedLocalTokenPayload;
    if (!parsed.docId || !parsed.key || !Number.isFinite(parsed.exp)) return null;
    if (Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Private local filesystem storage adapter for non-production development & automated tests.
 * Files are stored outside web public directories and only served via short-lived HMAC-signed URLs.
 */
export class DemoLocalStorageAdapter implements ObjectStorageAdapter {
  public readonly provider = 'DEMO' as const;
  private readonly rootDir: string;

  constructor(rootDir = defaultStorageRoot) {
    this.rootDir = rootDir;
  }

  private resolveSafePath(key: string): string {
    const sanitized = key.replace(/^\/+/, '');
    const target = path.resolve(this.rootDir, sanitized);
    if (!target.startsWith(this.rootDir)) {
      throw new Error('Invalid storage key traversal detected');
    }
    return target;
  }

  async putObject(params: { key: string; body: Buffer; contentType: string }): Promise<void> {
    const fullPath = this.resolveSafePath(params.key);
    await fs.mkdir(path.dirname(fullPath), { recursive: true });
    await fs.writeFile(fullPath, params.body);
  }

  async getSignedReadUrl(params: {
    key: string;
    documentId: string;
    ttlSeconds: number;
  }): Promise<{ url: string; expiresAt: string }> {
    const expiresMs = Date.now() + params.ttlSeconds * 1000;
    const token = createSignedLocalToken({
      docId: params.documentId,
      key: params.key,
      exp: expiresMs
    });
    return {
      url: `${env.API_PREFIX}/documents/signed/${token}`,
      expiresAt: new Date(expiresMs).toISOString()
    };
  }

  async getObjectBuffer(key: string): Promise<Buffer> {
    const fullPath = this.resolveSafePath(key);
    try {
      return await fs.readFile(fullPath);
    } catch {
      throw new NotFoundError('Stored document file not found', 'STORAGE_OBJECT_NOT_FOUND');
    }
  }

  async deleteObject(key: string): Promise<void> {
    const fullPath = this.resolveSafePath(key);
    await fs.rm(fullPath, { force: true }).catch(() => {});
  }
}
