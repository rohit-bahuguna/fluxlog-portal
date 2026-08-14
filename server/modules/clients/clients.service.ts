import { db } from '../../db/mysql'
import { portalClients } from '../../db/schema'
import { desc, eq } from 'drizzle-orm'
import crypto from 'crypto'
import { invalidateTelemetryCache } from '../../middleware/telemetry-security'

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
    // S5: capture the apiKey before the update so the telemetry auth cache can be
    // invalidated immediately (deactivation / origin changes take effect now).
    const [existing] = await db
      .select({ apiKey: portalClients.apiKey })
      .from(portalClients)
      .where(eq(portalClients.id, id))
      .limit(1)

    await db
      .update(portalClients)
      .set({
        isActive: isActive ? 1 : 0,
        allowedOrigins: allowedOrigins || null,
      })
      .where(eq(portalClients.id, id))

    if (existing?.apiKey) {
      invalidateTelemetryCache(existing.apiKey)
    }
    return true
  }
}
