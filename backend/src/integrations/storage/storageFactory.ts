import { env } from '../../config/env.js';
import { DemoLocalStorageAdapter } from './demoStorage.adapter.js';
import { S3CompatibleStorageAdapter } from './s3Storage.adapter.js';
import type { ObjectStorageAdapter } from './types.js';

let cachedAdapter: ObjectStorageAdapter | null = null;

export function getStorageAdapter(): ObjectStorageAdapter {
  const configured = env.STORAGE_PROVIDER;
  if (cachedAdapter && cachedAdapter.provider.toLowerCase() === configured) {
    return cachedAdapter;
  }

  if (configured === 'r2') {
    cachedAdapter = new S3CompatibleStorageAdapter('R2');
  } else if (configured === 's3') {
    cachedAdapter = new S3CompatibleStorageAdapter('S3');
  } else {
    cachedAdapter = new DemoLocalStorageAdapter();
  }

  return cachedAdapter;
}
