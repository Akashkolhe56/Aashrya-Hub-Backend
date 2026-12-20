import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabaseClient, splitSqlStatements } from './client.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsDir = path.resolve(__dirname, '..', 'migrations');

function sha256(content) {
  return crypto.createHash('sha256').update(content, 'utf8').digest('hex');
}

export async function runMigrations({ overrideUrl, quiet = false } = {}) {
  const { client, config } = await createDatabaseClient(overrideUrl);

  try {
    await client.execute(`
      CREATE TABLE IF NOT EXISTS _migrations (
        id TEXT PRIMARY KEY,
        checksum TEXT NOT NULL,
        applied_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      );
    `);

    const files = (await fs.readdir(migrationsDir))
      .filter((f) => f.endsWith('.sql'))
      .sort();

    const appliedRows = await client.execute('SELECT id, checksum FROM _migrations;');
    const appliedMap = new Map(appliedRows.rows.map((r) => [String(r.id), String(r.checksum)]));

    let appliedCount = 0;

    for (const file of files) {
      const fullPath = path.join(migrationsDir, file);
      const sql = (await fs.readFile(fullPath, 'utf8')).replace(/\r\n/g, '\n');
      const checksum = sha256(sql);

      if (appliedMap.has(file)) {
        const existing = appliedMap.get(file);
        if (existing !== checksum) {
          throw new Error(
            `Migration checksum mismatch for ${file}. Never modify an already-applied migration.`
          );
        }
        if (!quiet) console.log(`  [skip] ${file} (already applied)`);
        continue;
      }

      const statements = splitSqlStatements(sql);
      const tx = await client.transaction('write');
      try {
        for (const stmt of statements) {
          await tx.execute(stmt);
        }
        await tx.execute({
          sql: 'INSERT INTO _migrations (id, checksum) VALUES (?, ?);',
          args: [file, checksum]
        });
        await tx.commit();
        appliedCount += 1;
        if (!quiet) console.log(`  [applied] ${file} (${statements.length} statements)`);
      } catch (err) {
        await tx.rollback();
        throw err;
      }
    }

    if (!quiet) {
      console.log(`Migrations complete on ${config.url} (${appliedCount} newly applied).`);
    }

    return { appliedCount, totalFiles: files.length, url: config.url };
  } finally {
    client.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  runMigrations().catch((err) => {
    console.error('Migration failed:', err);
    process.exit(1);
  });
}
