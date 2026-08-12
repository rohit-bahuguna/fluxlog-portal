import pool, { ensureMysqlDatabase } from './mysql'
import clickhouse, { ensureClickhouseDatabase } from './clickhouse'
import fs from 'fs'
import path from 'path'

// Helper function to retry an async operation
async function retry<T>(
  fn: () => Promise<T>,
  retries: number = 15,
  delayMs: number = 2000,
  onRetry?: (err: any, attempt: number) => void
): Promise<T> {
  let lastErr: any;
  for (let i = 1; i <= retries; i++) {
    try {
      return await fn();
    } catch (err) {
      lastErr = err;
      if (onRetry) onRetry(err, i);
      if (i < retries) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
    }
  }
  throw lastErr;
}

// Tolerated MySQL "already exists" errors — keeps the runner compatible with
// databases created before versioned migrations were introduced.
const TOLERATED_ERRORS = new Set(['ER_DUP_FIELDNAME', 'ER_TABLE_EXISTS_ERROR', 'ER_DUP_KEYNAME'])

function splitSqlStatements(sqlContent: string): string[] {
  // Simple splitter for DDL/DML files. Note: not safe for statements that
  // contain ';' inside string literals — keep migration files DDL-only.
  return sqlContent
    .split(';')
    .map((s) => s.trim())
    .filter((s) => s.length > 0)
}

async function runMysqlMigrations() {
  const conn = await pool.getConnection()
  try {
    await conn.query('CREATE TABLE IF NOT EXISTS schema_migrations (id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY, filename VARCHAR(255) NOT NULL UNIQUE, applied_at DATETIME DEFAULT CURRENT_TIMESTAMP)')

    const mysqlDir = path.join(process.cwd(), 'migrations', 'mysql')
    if (!fs.existsSync(mysqlDir)) return

    const files = fs.readdirSync(mysqlDir).filter((f) => f.endsWith('.sql')).sort()
    for (const file of files) {
      const [appliedRows]: any = await conn.query('SELECT 1 FROM schema_migrations WHERE filename = ?', [file])
      if (appliedRows && appliedRows.length > 0) continue

      const sqlContent = fs.readFileSync(path.join(mysqlDir, file), 'utf8')
      for (const statement of splitSqlStatements(sqlContent)) {
        try {
          await conn.query(statement)
        } catch (stmtErr: any) {
          if (TOLERATED_ERRORS.has(stmtErr.code)) {
            console.warn(`[migrations] ${file}: ignored "${stmtErr.code}" (already exists)`)
          } else {
            throw stmtErr
          }
        }
      }

      await conn.query('INSERT INTO schema_migrations (filename) VALUES (?)', [file])
      console.log(`✅ Applied MySQL migration: ${file}`)
    }
  } finally {
    conn.release()
  }
}

async function runClickhouseMigrations() {
  const chSqlPath = path.join(process.cwd(), 'migrations', 'clickhouse', '001_init.sql')
  if (!fs.existsSync(chSqlPath)) return

  const sqlContent = fs.readFileSync(chSqlPath, 'utf8')
  for (const statement of splitSqlStatements(sqlContent)) {
    await clickhouse.command({ query: statement })
  }
  console.log('✅ ClickHouse tables initialized')

  // Legacy-table migrations (idempotent, safe to run on every boot):
  // 1. Columns added after the original schema
  await clickhouse.command({ query: 'ALTER TABLE diagnostic_events ADD COLUMN IF NOT EXISTS http_method String;' })
  await clickhouse.command({ query: 'ALTER TABLE diagnostic_events ADD COLUMN IF NOT EXISTS active_components String;' })
  await clickhouse.command({ query: 'ALTER TABLE diagnostic_events ADD COLUMN IF NOT EXISTS raw_payload String;' })
  // 2. Retention policy for installs created before TTL was defined
  await clickhouse.command({ query: 'ALTER TABLE diagnostic_events MODIFY TTL timestamp + INTERVAL 90 DAY;' })
  await clickhouse.command({ query: 'ALTER TABLE action_logs MODIFY TTL timestamp + INTERVAL 90 DAY;' })
}

export async function initializeDatabases() {
  // 1. MySQL Init — retried like ClickHouse below: the container often starts
  // before the host MySQL finishes booting, and skipping the runner leaves
  // schema_migrations/columns missing while the app still 'works' on some
  // tables, producing confusing 500s (e.g. the old fake-seed login issue).
  try {
    await retry(
      async () => {
        await ensureMysqlDatabase()
        const conn = await pool.getConnection()
        await conn.ping()
        conn.release()
      },
      15,
      2000,
      (err: any, attempt: number) => {
        console.warn(`⏳ MySQL connection attempt ${attempt} failed: ${err.message || err}. Retrying in 2s...`)
      }
    )
    await runMysqlMigrations()
    console.log('✅ MySQL connected & tables initialized')
  } catch (err: any) {
    console.warn('⚠️  MySQL Connection/Init warning:', err.message || err)
  }

  // 2. ClickHouse Init
  try {
    // Retry connection in case ClickHouse is starting up
    await retry(
      async () => {
        await clickhouse.ping()
      },
      15,
      2000,
      (err: any, attempt: number) => {
        console.warn(`⏳ ClickHouse connection attempt ${attempt} failed: ${err.message || err}. Retrying in 2s...`)
      }
    )
    await ensureClickhouseDatabase()
    console.log('✅ ClickHouse connected')
    await runClickhouseMigrations()
  } catch (err: any) {
    console.warn('⚠️  ClickHouse Connection/Init warning:', err.message || err)
  }
}
