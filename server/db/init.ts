import pool, { ensureMysqlDatabase } from './mysql'
import clickhouse, { ensureClickhouseDatabase } from './clickhouse'
import fs from 'fs'
import path from 'path'

export async function initializeDatabases() {
  // 1. MySQL Init
  try {
    await ensureMysqlDatabase()
    const conn = await pool.getConnection()
    await conn.ping()
    console.log('✅ MySQL connected')
    
    const mysqlDir = path.join(process.cwd(), 'migrations', 'mysql')
    if (fs.existsSync(mysqlDir)) {
      const files = fs.readdirSync(mysqlDir).filter((f) => f.endsWith('.sql')).sort()
      for (const file of files) {
        const sqlContent = fs.readFileSync(path.join(mysqlDir, file), 'utf8')
        const statements = sqlContent.split(';').map((s) => s.trim()).filter((s) => s.length > 0)
        for (const statement of statements) {
          try {
            await conn.query(statement)
          } catch (stmtErr: any) {
            // Ignore duplicate column errors or duplicate key errors
            if (stmtErr.code === 'ER_DUP_FIELDNAME' || stmtErr.errno === 1060 || stmtErr.code === 'ER_TABLE_EXISTS_ERROR') {
              // Column/table already exists
            } else {
              throw stmtErr
            }
          }
        }
      }
      console.log('✅ MySQL tables initialized')
    }
    conn.release()
  } catch (err: any) {
    console.warn('⚠️  MySQL Connection/Init warning:', err.message || err)
  }

  // 2. ClickHouse Init
  try {
    await clickhouse.ping()
    await ensureClickhouseDatabase()
    console.log('✅ ClickHouse connected')
    
    const chSqlPath = path.join(process.cwd(), 'migrations', 'clickhouse', '001_init.sql')
    if (fs.existsSync(chSqlPath)) {
      const sqlContent = fs.readFileSync(chSqlPath, 'utf8')
      const statements = sqlContent.split(';').map(s => s.trim()).filter(s => s.length > 0)
      for (const statement of statements) {
        await clickhouse.command({ query: statement })
      }
      console.log('✅ ClickHouse tables initialized')
    }

    // Ensure extra columns exist on diagnostic_events table
    try {
      await clickhouse.command({ query: 'ALTER TABLE diagnostic_events ADD COLUMN IF NOT EXISTS http_method String;' })
      await clickhouse.command({ query: 'ALTER TABLE diagnostic_events ADD COLUMN IF NOT EXISTS active_components String;' })
      await clickhouse.command({ query: 'ALTER TABLE diagnostic_events ADD COLUMN IF NOT EXISTS raw_payload String;' })
    } catch (alterErr: any) {
      console.warn('ClickHouse ALTER TABLE info:', alterErr.message || alterErr)
    }

  } catch (err: any) {
    console.warn('⚠️  ClickHouse Connection/Init warning:', err.message || err)
  }
}
