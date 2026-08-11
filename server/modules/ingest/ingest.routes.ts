import { Elysia, t } from 'elysia'
import { IngestService } from './ingest.service'
import { telemetrySecurity } from '../../middleware/telemetry-security'

// Schema for diagnostics timeline payloads
const diagnosticsSchema = t.Object({
  metadata: t.Object({
    userAgent: t.Optional(t.String()),
    screen: t.Optional(t.String()),
    startTime: t.Optional(t.Union([t.String(), t.Number()])),
    reportTime: t.Optional(t.Union([t.String(), t.Number()])),
    trigger: t.Optional(t.String()),
    connection: t.Optional(t.String()),
    tenantId: t.Optional(t.String())
  }),
  timeline: t.Array(
    t.Object({
      time: t.Optional(t.String()),
      timestamp: t.Optional(t.String()),
      type: t.String(),
      url: t.Optional(t.String()),
      memoryMB: t.Optional(t.Number()),
      memory_mb: t.Optional(t.Number()),
      domNodes: t.Optional(t.Number()),
      dom_nodes: t.Optional(t.Number()),
      durationMs: t.Optional(t.Number()),
      duration_ms: t.Optional(t.Number()),
      element: t.Optional(t.String()),
      text: t.Optional(t.String()),
      message: t.Optional(t.String()),
      error_message: t.Optional(t.String()),
      stack: t.Optional(t.String()),
      error_stack: t.Optional(t.String()),
      status: t.Optional(t.Number()),
      http_status: t.Optional(t.Number()),
      method: t.Optional(t.String()),
      http_method: t.Optional(t.String()),
      activeComponentsCount: t.Optional(t.Any()),
      activeComponents: t.Optional(t.Any())
    })
  )
})

// Schema for business audit action payloads
const actionSchema = t.Object({
  userId: t.String(),
  action: t.String(),
  module: t.String(),
  entity: t.String(),
  entityId: t.String(),
  payload: t.Optional(t.Any()),
  ipAddress: t.Optional(t.String()),
  timestamp: t.Optional(t.String())
})

export const ingestRoutes = new Elysia({ prefix: '/api/v1' })
  .use(telemetrySecurity)

  // Ingest Client Diagnostics payload (Primary SDK sync)
  .post(
    '/monitoring/sync',
    async ({ body, telemetryCredentials, set }: any) => {
      try {
        const result = await IngestService.ingestDiagnostics(body as any, telemetryCredentials.projectId)
        set.status = 200
        return { status: 'success', message: 'Diagnostics ingested successfully', ingestedCount: result.count }
      } catch (err: any) {
        set.status = 500
        return { status: 'error', message: err.message }
      }
    },
    {
      isSecureTelemetry: true,
      body: diagnosticsSchema
    }
  )

  // Ingest Client Diagnostics payload (Alias/Legacy endpoint)
  .post(
    '/ingest/diagnostics',
    async ({ body, telemetryCredentials, set }: any) => {
      try {
        const result = await IngestService.ingestDiagnostics(body as any, telemetryCredentials.projectId)
        set.status = 200
        return { status: 'success', message: 'Diagnostics ingested successfully', ingestedCount: result.count }
      } catch (err: any) {
        set.status = 500
        return { status: 'error', message: err.message }
      }
    },
    {
      isSecureTelemetry: true,
      body: diagnosticsSchema
    }
  )

  // Ingest Business Audit Action Log
  .post(
    '/ingest/actions',
    async ({ body, telemetryCredentials, set }: any) => {
      try {
        await IngestService.ingestAction(body as any, telemetryCredentials.projectId)
        set.status = 200
        return { status: 'success', message: 'Action log ingested successfully' }
      } catch (err: any) {
        set.status = 500
        return { status: 'error', message: err.message }
      }
    },
    {
      isSecureTelemetry: true,
      body: actionSchema
    }
  )
