import { Elysia, t } from 'elysia'
import { IngestService, checkActionPayloadSize } from './ingest.service'
import { telemetrySecurity } from '../../middleware/telemetry-security'
import { ingestRateLimiter, isJsonContentType } from '../../middleware/rate-limit'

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
      activeComponentsCount: t.Optional(t.Record(t.String(), t.Number())),
      activeComponents: t.Optional(t.Record(t.String(), t.Number()))
    })
  )
})

// Bounded JSON-like value for business audit payloads (scalars or arrays of
// scalars only — no arbitrary nesting or unbounded depth).
const actionPayloadValue = t.Union([
  t.String(),
  t.Number(),
  t.Boolean(),
  t.Null(),
  t.Array(t.Union([t.String(), t.Number(), t.Boolean(), t.Null()]))
])

// Schema for business audit action payloads
export const actionSchema = t.Object({
  userId: t.String(),
  action: t.String(),
  module: t.String(),
  entity: t.String(),
  entityId: t.String(),
  payload: t.Optional(t.Record(t.String(), actionPayloadValue)),
  ipAddress: t.Optional(t.String()),
  timestamp: t.Optional(t.String())
})

/** Hard cap on the raw request body size (bytes). */
const MAX_INGEST_BYTES = 2 * 1024 * 1024 // 2 MB

function enforceIngestLimits(request: Request): { allowed: boolean; status: number; message: string } {
  if (!isJsonContentType(request)) {
    return { allowed: false, status: 415, message: 'Content-Type must be application/json' }
  }
  if (!ingestRateLimiter(request)) {
    return { allowed: false, status: 429, message: 'Too many ingest requests. Please retry later.' }
  }
  const contentLength = Number(request.headers.get('content-length') || 0)
  if (contentLength > MAX_INGEST_BYTES) {
    return { allowed: false, status: 413, message: 'Payload too large' }
  }
  return { allowed: true, status: 200, message: 'ok' }
}

export const ingestRoutes = new Elysia({ prefix: '/api/v1' })
  .use(telemetrySecurity)

  // Ingest Client Diagnostics payload (Primary SDK sync)
  .post(
    '/monitoring/sync',
    async ({ body, request, telemetryCredentials, set }: any) => {
      const limit = enforceIngestLimits(request)
      if (!limit.allowed) {
        set.status = limit.status
        return { status: 'error', message: limit.message }
      }
      try {
        const result = await IngestService.ingestDiagnostics(body as any, telemetryCredentials.projectId)
        set.status = 200
        return { status: 'success', message: 'Diagnostics ingested successfully', ingestedCount: result.count }
      } catch (err: any) {
        console.error('Diagnostics ingest failed:', err)
        set.status = 500
        return { status: 'error', message: 'Failed to ingest diagnostics' }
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
    async ({ body, request, telemetryCredentials, set }: any) => {
      const limit = enforceIngestLimits(request)
      if (!limit.allowed) {
        set.status = limit.status
        return { status: 'error', message: limit.message }
      }
      try {
        const result = await IngestService.ingestDiagnostics(body as any, telemetryCredentials.projectId)
        set.status = 200
        return { status: 'success', message: 'Diagnostics ingested successfully', ingestedCount: result.count }
      } catch (err: any) {
        console.error('Diagnostics ingest failed:', err)
        set.status = 500
        return { status: 'error', message: 'Failed to ingest diagnostics' }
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
    async ({ body, request, telemetryCredentials, set }: any) => {
      const limit = enforceIngestLimits(request)
      if (!limit.allowed) {
        set.status = limit.status
        return { status: 'error', message: limit.message }
      }
      const payloadError = checkActionPayloadSize(body?.payload)
      if (payloadError) {
        set.status = 413
        return { status: 'error', message: payloadError }
      }
      try {
        await IngestService.ingestAction(body as any, telemetryCredentials.projectId)
        set.status = 200
        return { status: 'success', message: 'Action log ingested successfully' }
      } catch (err: any) {
        console.error('Action log ingest failed:', err)
        set.status = 500
        return { status: 'error', message: 'Failed to ingest action log' }
      }
    },
    {
      isSecureTelemetry: true,
      body: actionSchema
    }
  )
