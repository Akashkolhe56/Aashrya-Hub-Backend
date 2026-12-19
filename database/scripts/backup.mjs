import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabaseClient } from './client.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dbRoot = path.resolve(__dirname, '..');
const backupsDir = path.join(dbRoot, '.backups');

export async function exportDatabaseBackup({ overrideUrl, outFile, quiet = false } = {}) {
  const { client } = await createDatabaseClient(overrideUrl);
  try {
    const tablesRes = await client.execute(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name;`
    );
    const tableNames = tablesRes.rows.map((r) => String(r.name));

    const tables = {};
    const rowCounts = {};
    for (const table of tableNames) {
      const safeName = `"${table.replace(/"/g, '""')}"`;
      const dataRes = await client.execute(`SELECT * FROM ${safeName};`);
      tables[table] = dataRes.rows.map((row) => ({ ...row }));
      rowCounts[table] = dataRes.rows.length;
    }

    const payload = {
      exportedAtUtc: new Date().toISOString(),
      tableCount: tableNames.length,
      rowCounts,
      tables
    };

    await fs.mkdir(backupsDir, { recursive: true });
    const targetPath =
      outFile || path.join(backupsDir, `aashrya-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    await fs.writeFile(targetPath, JSON.stringify(payload, null, 2), 'utf8');

    if (!quiet) {
      console.log(`Backup written: ${targetPath}`);
      console.log(`Tables exported: ${tableNames.length}`);
    }

    return { filePath: targetPath, tableCount: tableNames.length, rowCounts };
  } finally {
    client.close();
  }
}

const isCli = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isCli) {
  await exportDatabaseBackup();
}
