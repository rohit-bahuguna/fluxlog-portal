import { createClient } from '@clickhouse/client'

export const CLICKHOUSE_DATABASE = process.env.CLICKHOUSE_DATABASE || 'monitoring_diagnostics'

const clickhouse = createClient({
  url: process.env.CLICKHOUSE_HOST || 'http://localhost:8123',
  username: process.env.CLICKHOUSE_USER || 'default',
  password: process.env.CLICKHOUSE_PASSWORD || '',
  database: CLICKHOUSE_DATABASE,
})

export async function ensureClickhouseDatabase() {
  try {
    await clickhouse.command({ query: `CREATE DATABASE IF NOT EXISTS \`${CLICKHOUSE_DATABASE}\`;` })
  } catch (err: any) {
    console.warn('⚠️ ClickHouse Database creation error:', err.message || err)
  }
}

export default clickhouse
