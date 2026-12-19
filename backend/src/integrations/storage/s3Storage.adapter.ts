import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../../config/env.js';
import { ServiceUnavailableError } from '../../utils/appError.js';
import type { ObjectStorageAdapter } from './types.js';

export class S3CompatibleStorageAdapter implements ObjectStorageAdapter {
  public readonly provider: 'R2' | 'S3';
  private client: S3Client | null = null;

  constructor(provider: 'R2' | 'S3') {
    this.provider = provider;
  }

  private getClient(): S3Client {
    if (!env.STORAGE_ACCESS_KEY_ID || !env.STORAGE_SECRET_ACCESS_KEY || !env.STORAGE_BUCKET) {
      throw new ServiceUnavailableError(
        `${this.provider} storage credentials (STORAGE_BUCKET, STORAGE_ACCESS_KEY_ID, STORAGE_SECRET_ACCESS_KEY) are not configured.`,
        'STORAGE_NOT_CONFIGURED'
      );
    }

    if (!this.client) {
      this.client = new S3Client({
        region: env.STORAGE_REGION || (this.provider === 'R2' ? 'auto' : 'ap-south-1'),
        endpoint: env.STORAGE_ENDPOINT || undefined,
        forcePathStyle: this.provider === 'R2',
        credentials: {
          accessKeyId: env.STORAGE_ACCESS_KEY_ID,
          secretAccessKey: env.STORAGE_SECRET_ACCESS_KEY
        }
      });
    }
    return this.client;
  }

  async putObject(params: { key: string; body: Buffer; contentType: string }): Promise<void> {
    const client = this.getClient();
    await client.send(
      new PutObjectCommand({
        Bucket: env.STORAGE_BUCKET,
        Key: params.key,
        Body: params.body,
        ContentType: params.contentType
      })
    );
  }

  async getSignedReadUrl(params: {
    key: string;
    documentId: string;
    ttlSeconds: number;
    filename: string;
    contentType: string;
  }): Promise<{ url: string; expiresAt: string }> {
    const client = this.getClient();
    const command = new GetObjectCommand({
      Bucket: env.STORAGE_BUCKET,
      Key: params.key,
      ResponseContentDisposition: `inline; filename="${params.filename.replace(/["\r\n]/g, '')}"`,
      ResponseContentType: params.contentType
    });
    const url = await getSignedUrl(client, command, { expiresIn: params.ttlSeconds });
    return {
      url,
      expiresAt: new Date(Date.now() + params.ttlSeconds * 1000).toISOString()
    };
  }

  async getObjectBuffer(key: string): Promise<Buffer> {
    const client = this.getClient();
    const out = await client.send(
      new GetObjectCommand({
        Bucket: env.STORAGE_BUCKET,
        Key: key
      })
    );
    if (!out.Body) return Buffer.alloc(0);
    const bytes = await out.Body.transformToByteArray();
    return Buffer.from(bytes);
  }

  async deleteObject(key: string): Promise<void> {
    const client = this.getClient();
    await client.send(
      new DeleteObjectCommand({
        Bucket: env.STORAGE_BUCKET,
        Key: key
      })
    );
  }
}
