import pool from '../../db/mysql'
import crypto from 'crypto'

export class ClientsService {
  static async listClients() {
    const [rows]: any = await pool.query(
      'SELECT id, name, tenant_id, api_key, created_at FROM portal_clients ORDER BY id DESC'
    )
    return rows
  }

  static async registerClient(name: string, tenantId: string) {
    const apiKey = `qbh_live_${crypto.randomBytes(16).toString('hex')}`

    const [result]: any = await pool.query(
      'INSERT INTO portal_clients (name, tenant_id, api_key) VALUES (?, ?, ?)',
      [name, tenantId, apiKey]
    )

    return { id: result.insertId, name, tenantId, apiKey }
  }
}
