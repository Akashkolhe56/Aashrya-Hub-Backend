import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabaseClient } from './client.mjs';
import { exportDatabaseBackup } from './backup.mjs';
import { runMigrations } from './migrate.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbRoot = path.resolve(__dirname, '..');
const backupsDir = path.join(dbRoot, '.backups');

export async function verifyBackupAndRestore({ backupFile } = {}) {
  let targetBackup = backupFile;
  if (!targetBackup) {
    const exported = await exportDatabaseBackup({ quiet: true });
    targetBackup = exported.filePath;
  }

  const raw = JSON.parse(await fs.readFile(targetBackup, 'utf8'));
  const verifyDbPath = path.join(backupsDir, `.verify-restore-${Date.now()}.db`);
  const verifyUrl = `file:${verifyDbPath}`;

  try {
    await runMigrations({ overrideUrl: verifyUrl, quiet: true });
    const { client } = await createDatabaseClient(verifyUrl);
    try {
      await client.execute('PRAGMA foreign_keys = OFF;');
      for (const [tableName, rows] of Object.entries(raw.tables || {})) {
        if (tableName === '_migrations' || !Array.isArray(rows) || rows.length === 0) continue;
        const cols = Object.keys(rows[0]);
        const safeTable = `"${tableName.replace(/"/g, '""')}"`;
        const colSql = cols.map((c) => `"${c.replace(/"/g, '""')}"`).join(', ');
        const placeholders = cols.map(() => '?').join(', ');

        for (const row of rows) {
          await client.execute({
            sql: `INSERT OR REPLACE INTO ${safeTable} (${colSql}) VALUES (${placeholders});`,
            args: cols.map((c) => row[c] ?? null)
          });
        }
      }
      await client.execute('PRAGMA foreign_keys = ON;');

      const fkCheck = await client.execute('PRAGMA foreign_key_check;');
      if (fkCheck.rows.length > 0) {
        throw new Error(`Foreign key integrity check failed on restored backup (${fkCheck.rows.length} issues)`);
      }

      const summary = {};
      for (const tableName of Object.keys(raw.rowCounts || {})) {
        if (tableName === '_migrations') continue;
        const safeTable = `"${tableName.replace(/"/g, '""')}"`;
        const res = await client.execute(`SELECT COUNT(*) AS cnt FROM ${safeTable};`);
        summary[tableName] = {
          expected: raw.rowCounts[tableName],
          restored: Number(res.rows[0]?.cnt ?? 0)
        };
        if (summary[tableName].expected !== summary[tableName].restored) {
          throw new Error(`Row count mismatch on ${tableName}: expected ${summary[tableName].expected}, got ${summary[tableName].restored}`);
        }
      }

      console.log(`Restore verification PASSED from ${path.basename(targetBackup)} (${Object.keys(summary).length} domain tables verified, 0 FK errors).`);
    } finally {
      client.close();
    }
  } finally {
    await fs.rm(verifyDbPath, { force: true }).catch(() => {});
    await fs.rm(`${verifyDbPath}-wal`, { force: true }).catch(() => {});
    await fs.rm(`${verifyDbPath}-shm`, { force: true }).catch(() => {});
  }
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  await verifyBackupAndRestore();
}
