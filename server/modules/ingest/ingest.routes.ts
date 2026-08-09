import { Elysia, t } from 'elysia'
import { IngestService } from './ingest.service'

export const ingestRoutes = new Elysia({ prefix: '/api/v1' })
  // Ingest Angular Client Diagnostics payload
  .post(
    '/monitoring/sync',
    async ({ body, headers, set }) => {
      const tenantId = headers['x-tenant-id'] || headers['x-api-key']
      try {
        const result = await IngestService.ingestDiagnostics(body as any, tenantId)
        set.status = 200
        return { status: 'success', message: 'Diagnostics ingested successfully', ingestedCount: result.count }
      } catch (err: any) {
        set.status = 500
        return { status: 'error', message: err.message }
      }
    }
  )
  .post(
    '/ingest/diagnostics',
    async ({ body, headers, set }) => {
      const tenantId = headers['x-tenant-id'] || headers['x-api-key']
      try {
        const result = await IngestService.ingestDiagnostics(body as any, tenantId)
        set.status = 200
        return { status: 'success', message: 'Diagnostics ingested successfully', ingestedCount: result.count }
      } catch (err: any) {
        set.status = 500
        return { status: 'error', message: err.message }
      }
    }
  )
  // Ingest Business Audit Action Log
  .post(
    '/ingest/actions',
    async ({ body, headers, set }) => {
      const tenantId = headers['x-tenant-id'] || headers['x-api-key']
      try {
        await IngestService.ingestAction(body as any, tenantId)
        set.status = 200
        return { status: 'success', message: 'Action log ingested successfully' }
      } catch (err: any) {
        set.status = 500
        return { status: 'error', message: err.message }
      }
    }
  )
