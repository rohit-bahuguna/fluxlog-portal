import mysql from 'mysql2/promise'

const dbName = process.env.MYSQL_DATABASE || 'qbh_monitoring'
const dbConfig = {
  host: process.env.MYSQL_HOST || 'localhost',
  port: Number(process.env.MYSQL_PORT) || 3306,
  user: process.env.MYSQL_USER || 'root',
  password: process.env.MYSQL_PASSWORD || 'root',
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

export default pool
