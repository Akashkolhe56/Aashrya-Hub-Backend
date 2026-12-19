import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createClient } from '@libsql/client';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const databaseRoot = path.resolve(__dirname, '..');

dotenv.config({ path: path.join(databaseRoot, '.env') });

/**
 * Resolves the database URL from env or defaults to local SQLite file for development.
 * @param {string} [overrideUrl]
 */
export function resolveDatabaseConfig(overrideUrl) {
  const rawUrl = overrideUrl || process.env.TURSO_DATABASE_URL || 'file:./local.db';

  if (rawUrl.startsWith('file:')) {
    const filePart = rawUrl.slice('file:'.length);
    const absPath = path.isAbsolute(filePart) ? filePart : path.resolve(databaseRoot, filePart);
    return {
      url: `file:${absPath}`,
      authToken: undefined,
      isLocalFile: true,
      localFilePath: absPath
    };
  }

  return {
    url: rawUrl,
    authToken: process.env.TURSO_AUTH_TOKEN || undefined,
    isLocalFile: false,
    localFilePath: null
  };
}

/**
 * Creates a configured libSQL/Turso client and enables SQLite foreign key enforcement.
 * @param {string} [overrideUrl]
 */
export async function createDatabaseClient(overrideUrl) {
  const cfg = resolveDatabaseConfig(overrideUrl);
  const client = createClient({
    url: cfg.url,
    authToken: cfg.authToken
  });

  await client.execute('PRAGMA foreign_keys = ON;');
  if (cfg.isLocalFile) {
    await client.execute('PRAGMA journal_mode = WAL;');
  }

  return { client, config: cfg };
}

/**
 * Splits a SQL migration script into individual executable statements while preserving
 * semicolons inside string literals and CREATE TRIGGER ... BEGIN ... END blocks.
 * @param {string} sql
 * @returns {string[]}
 */
export function splitSqlStatements(sql) {
  const statements = [];
  let current = '';
  let inSingleQuote = false;
  let inDoubleQuote = false;
  let inLineComment = false;
  let inBlockComment = false;
  let triggerDepth = 0;

  const upperWordAt = (str, idx) => {
    const slice = str.slice(idx, idx + 16).toUpperCase();
    return slice;
  };

  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    const next = sql[i + 1];

    if (inLineComment) {
      current += ch;
      if (ch === '\n') inLineComment = false;
      continue;
    }

    if (inBlockComment) {
      current += ch;
      if (ch === '*' && next === '/') {
        current += next;
        i += 1;
        inBlockComment = false;
      }
      continue;
    }

    if (!inSingleQuote && !inDoubleQuote) {
      if (ch === '-' && next === '-') {
        inLineComment = true;
        current += ch;
        continue;
      }
      if (ch === '/' && next === '*') {
        inBlockComment = true;
        current += ch + next;
        i += 1;
        continue;
      }
    }

    if (ch === "'" && !inDoubleQuote) {
      if (inSingleQuote && next === "'") {
        current += "''";
        i += 1;
        continue;
      }
      inSingleQuote = !inSingleQuote;
      current += ch;
      continue;
    }

    if (ch === '"' && !inSingleQuote) {
      inDoubleQuote = !inDoubleQuote;
      current += ch;
      continue;
    }

    if (!inSingleQuote && !inDoubleQuote) {
      const prevChar = i > 0 ? sql[i - 1] : ' ';
      const isBoundaryBefore = /[\s;(]/.test(prevChar);

      if (isBoundaryBefore && /^BEGIN\b/i.test(upperWordAt(sql, i))) {
        triggerDepth += 1;
      } else if (triggerDepth > 0 && isBoundaryBefore && /^END\b/i.test(upperWordAt(sql, i))) {
        triggerDepth -= 1;
      }

      if (ch === ';' && triggerDepth === 0) {
        const trimmed = current.trim();
        const hasSql = trimmed
          .split(/\r?\n/)
          .some((line) => {
            const l = line.trim();
            return l.length > 0 && !l.startsWith('--');
          });
        if (trimmed && hasSql) {
          statements.push(trimmed);
        }
        current = '';
        continue;
      }
    }

    current += ch;
  }

  const tail = current.trim();
  const tailHasSql = tail
    .split(/\r?\n/)
    .some((line) => {
      const l = line.trim();
      return l.length > 0 && !l.startsWith('--');
    });
  if (tail && tailHasSql) {
    statements.push(tail);
  }

  return statements;
}
