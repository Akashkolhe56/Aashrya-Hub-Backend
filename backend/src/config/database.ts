import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient, type Client } from '@libsql/client';
import { env } from './env.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, '..', '..');

let sharedClient: Client | null = null;

export function resolveTursoUrl(rawUrl: string): { url: string; isLocalFile: boolean } {
  if (rawUrl.startsWith('file:')) {
    const filePart = rawUrl.slice('file:'.length);
    const absPath = path.isAbsolute(filePart) ? filePart : path.resolve(backendRoot, filePart);
    return { url: `file:${absPath}`, isLocalFile: true };
  }
  return { url: rawUrl, isLocalFile: false };
}

export async function createDbClient(overrideUrl?: string, overrideToken?: string): Promise<Client> {
  const resolved = resolveTursoUrl(overrideUrl ?? env.TURSO_DATABASE_URL);
  const authToken = resolved.isLocalFile ? undefined : (overrideToken ?? env.TURSO_AUTH_TOKEN) || undefined;

  const client = createClient({
    url: resolved.url,
    authToken
  });

  await client.execute('PRAGMA foreign_keys = ON;');
  if (resolved.isLocalFile) {
    await client.execute('PRAGMA journal_mode = WAL;');
  }
  return client;
}

export async function getDb(): Promise<Client> {
  if (!sharedClient) {
    sharedClient = await createDbClient();
  }
  return sharedClient;
}

export async function pingDatabase(): Promise<{ ok: boolean; sqliteVersion: string; latencyMs: number }> {
  const started = performance.now();
  const db = await getDb();
  const res = await db.execute('SELECT 1 AS ok, sqlite_version() AS sqlite_version;');
  const row = res.rows[0];
  return {
    ok: Number(row?.ok) === 1,
    sqliteVersion: String(row?.sqlite_version ?? 'unknown'),
    latencyMs: Math.round((performance.now() - started) * 100) / 100
  };
}

export async function closeDb(): Promise<void> {
  if (sharedClient) {
    sharedClient.close();
    sharedClient = null;
  }
}
