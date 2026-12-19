import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabaseClient } from './client.mjs';
import { applyDevSeed } from '../seeds/dev_seed.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

async function main() {
  const { client, config } = await createDatabaseClient();
  try {
    await applyDevSeed(client);
    console.log(`Development seed applied successfully on ${config.url}`);
  } finally {
    client.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  });
}
