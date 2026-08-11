import { db } from '../../db/mysql'
import { portalClients } from '../../db/schema'
import { desc, eq } from 'drizzle-orm'
import crypto from 'crypto'

export class ClientsService {
  static async listClients() {
    return await db
      .select({
        id: portalClients.id,
        name: portalClients.name,
        tenantId: portalClients.tenantId,
        apiKey: portalClients.apiKey,
        allowedOrigins: portalClients.allowedOrigins,
        isActive: portalClients.isActive,
        createdAt: portalClients.createdAt,
      })
      .from(portalClients)
      .orderBy(desc(portalClients.id))
  }

  static async registerClient(name: string, tenantId: string, allowedOrigins?: string) {
    const apiKey = `flux_live_${crypto.randomBytes(16).toString('hex')}`

    const [result]: any = await db.insert(portalClients).values({
      name,
      tenantId,
      apiKey,
      isActive: 1,
      allowedOrigins: allowedOrigins || null,
    })

    return { id: result.insertId, name, tenantId, apiKey, allowedOrigins }
  }

  static async updateClient(id: number, isActive: boolean, allowedOrigins: string | null) {
    await db
      .update(portalClients)
      .set({
        isActive: isActive ? 1 : 0,
        allowedOrigins: allowedOrigins || null,
      })
      .where(eq(portalClients.id, id))
    return true
  }
}
