export interface ObjectStorageAdapter {
  readonly provider: 'DEMO' | 'R2' | 'S3';
  putObject(params: { key: string; body: Buffer; contentType: string }): Promise<void>;
  getSignedReadUrl(params: {
    key: string;
    documentId: string;
    ttlSeconds: number;
    filename: string;
    contentType: string;
  }): Promise<{ url: string; expiresAt: string }>;
  getObjectBuffer(key: string): Promise<Buffer>;
  deleteObject(key: string): Promise<void>;
}
