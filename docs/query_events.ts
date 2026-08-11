import { createClient } from '@clickhouse/client';

const client = createClient({
  url: 'http://localhost:8123',
  username: 'default',
  password: 'clickhouse123',
  database: 'default',
});

async function run() {
  try {
    console.log("Querying ClickHouse for 'fluxlog-sdk-test' client events...");
    const result = await client.query({
      query: "SELECT tenant_id, event_type, url, error_message, element, text FROM diagnostic_events LIMIT 50",
      format: "JSONEachRow",
    });
    const data = await result.json();
    console.log(`Found ${data.length} events:`);
    console.log(JSON.stringify(data, null, 2));
  } catch (err: any) {
    console.error('Error querying ClickHouse:', err.message || err);
  }
}

run();
