import mysql from 'mysql2/promise'
import { drizzle } from 'drizzle-orm/mysql2'
import * as schema from './schema'

const dbName = process.env.MYSQL_DATABASE || 'monitoring_portal'
const dbConfig = {
  host: process.env.MYSQL_HOST || 'localhost',
  port: Number(process.env.MYSQL_PORT) || 3306,
  user: process.env.MYSQL_USER || 'root',
  password: process.env.MYSQL_PASSWORD || 'root',
}

// S11: never run against default credentials outside development.
if (process.env.NODE_ENV === 'production' && dbConfig.password === 'root') {
  throw new Error(
    'MYSQL_PASSWORD is unset (using the insecure default). Set a real password before running in production.'
  )
}

// Automatically ensure the database exists before pool creation
export async function ensureMysqlDatabase() {
  try {
    const rootConn = await mysql.createConnection(dbConfig)
    await rootConn.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\`;`)
    await rootConn.end()
  } catch (err: any) {
    console.warn('⚠️  MySQL Database creation check:', err.message || err)
  }
}

const pool = mysql.createPool({
  ...dbConfig,
  database: dbName,
  waitForConnections: true,
  connectionLimit: 10,
})

// Initialize Drizzle ORM
export const db = drizzle(pool, { schema, mode: 'default' })

export default pool
