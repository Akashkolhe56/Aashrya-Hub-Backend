import { createDatabaseClient } from './client.mjs';

async function main() {
  const { client, config } = await createDatabaseClient();
  try {
    const ping = await client.execute('SELECT 1 AS ok, sqlite_version() AS sqlite_version;');
    const tables = await client.execute(
      "SELECT COUNT(*) AS table_count FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%';"
    );
    const indexes = await client.execute(
      "SELECT COUNT(*) AS index_count FROM sqlite_master WHERE type='index' AND name NOT LIKE 'sqlite_%';"
    );
    const plans = await client.execute(
      'SELECT code, name, monthly_price_paise, max_units FROM subscription_plans ORDER BY sort_order;'
    );
    const props = await client.execute(
      'SELECT id, category, name FROM properties ORDER BY id;'
    );

    console.log('Target:', config.url);
    console.log('Ping:', ping.rows[0]);
    console.log('Tables:', tables.rows[0], 'Indexes:', indexes.rows[0]);
    console.log('Plans:', plans.rows);
    console.log('Properties:', props.rows);
  } finally {
    client.close();
  }
}

main().catch((err) => {
  console.error('Database health check failed:', err);
  process.exit(1);
});
