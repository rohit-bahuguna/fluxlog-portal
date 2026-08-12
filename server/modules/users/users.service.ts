import pool from '../../db/mysql'
import bcrypt from 'bcryptjs'
import crypto from 'crypto'

export class UsersService {
  static async listUsers() {
    const [rows]: any = await pool.query(
      'SELECT id, email, role, created_at, is_active, permissions FROM portal_users ORDER BY id DESC'
    )
    return rows.map((r: any) => {
      let parsedPerms: string[] = []
      if (r.permissions) {
        try {
          parsedPerms = typeof r.permissions === 'string' ? JSON.parse(r.permissions) : r.permissions
        } catch {
          parsedPerms = []
        }
      }
      return {
        ...r,
        permissions: Array.isArray(parsedPerms) ? parsedPerms : [],
      }
    })
  }

  static async createUser(email: string, role: string, createdBy: number, permissions?: string[]) {
    const defaultPassword = crypto.randomBytes(8).toString('hex') + 'A1!'
    const hash = await bcrypt.hash(defaultPassword, 10)
    const permsJson = JSON.stringify(permissions || [])

    const [result]: any = await pool.query(
      'INSERT INTO portal_users (email, password_hash, role, created_by, permissions) VALUES (?, ?, ?, ?, ?)',
      [email, hash, role, createdBy, permsJson]
    )

    return { id: result.insertId, email, role, permissions: permissions || [], defaultPassword }
  }

  static async updateUser(
    id: number,
    email?: string,
    role?: string,
    isActive?: boolean,
    newPassword?: string,
    permissions?: string[]
  ) {
    const updates: string[] = []
    const values: any[] = []

    if (email !== undefined && email.trim() !== '') {
      updates.push('email = ?')
      values.push(email.trim())
    }
    if (role !== undefined && role.trim() !== '') {
      updates.push('role = ?')
      values.push(role.trim())
    }
    if (isActive !== undefined) {
      updates.push('is_active = ?')
      values.push(isActive ? 1 : 0)
    }
    if (newPassword && newPassword.trim() !== '') {
      const hash = await bcrypt.hash(newPassword.trim(), 10)
      updates.push('password_hash = ?')
      values.push(hash)
    }
    if (permissions !== undefined && Array.isArray(permissions)) {
      updates.push('permissions = ?')
      values.push(JSON.stringify(permissions))
    }

    if (updates.length === 0) return true

    values.push(id)
    await pool.query(`UPDATE portal_users SET ${updates.join(', ')} WHERE id = ?`, values)
    return true
  }

  static async deleteUser(id: number) {
    await pool.query('DELETE FROM portal_users WHERE id = ?', [id])
    return true
  }
}
