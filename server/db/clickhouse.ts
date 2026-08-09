import { createClient } from '@clickhouse/client'

const clickhouse = createClient({
  url: process.env.CLICKHOUSE_HOST || 'http://localhost:8123',
  username: process.env.CLICKHOUSE_USER || 'default',
  password: process.env.CLICKHOUSE_PASSWORD || '',
  database: process.env.CLICKHOUSE_DATABASE || 'default',
})

export async function ensureClickhouseDatabase() {
  try {
    await clickhouse.command({ query: 'CREATE DATABASE IF NOT EXISTS qbh_diagnostics;' })
  } catch (err: any) {
    console.warn('⚠️ ClickHouse Database creation check:', err.message || err)
  }
}

export default clickhouse
