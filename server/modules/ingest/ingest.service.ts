import clickhouse from '../../db/clickhouse'
import { IssuesService } from '../issues/issues.service'

export interface DiagnosticsPayload {
  metadata: {
    userAgent?: string
    screen?: string
    startTime?: string
    reportTime?: string
    trigger?: string
    connection?: string
    tenantId?: string
    activeComponentsAtEnd?: Record<string, number>
    [key: string]: any
  }
  company_details?: any
  leakedComponentsAtEnd?: Record<string, number>
  timeline: Array<{
    time?: string
    timestamp?: string
    type: string
    url?: string
    memoryMB?: number
    memory_mb?: number
    domNodes?: number
    dom_nodes?: number
    durationMs?: number
    duration_ms?: number
    element?: string
    text?: string
    message?: string
    error_message?: string
    stack?: string
    error_stack?: string
    status?: number
    http_status?: number
    method?: string
    http_method?: string
    activeComponentsCount?: Record<string, number>
    activeComponents?: Record<string, number>
    [key: string]: any
  }>
}

export type ActionPayloadValue = string | number | boolean | null | Array<string | number | boolean | null>
export type ActionPayload = Record<string, ActionPayloadValue>

export interface ActionLogPayload {
  tenantId: string
  userId: string
  action: string
  module: string
  entity: string
  entityId: string
  payload?: ActionPayload
  ipAddress?: string
  timestamp?: string
}

export interface DiagnosticRow {
  timestamp: string
  tenant_id: string
  session_id: string
  event_type: string
  url: string
  memory_mb: number
  dom_nodes: number
  duration_ms: number
  element: string
  text: string
  error_message: string
  error_stack: string
  http_status: number
  http_method: string
  browser: string
  screen: string
  sync_trigger: string
  active_components: string
  raw_payload: string
}

/** Soft cap per sync payload — the SDK itself evicts its queue at 2000 events. */
export const MAX_EVENTS_PER_SYNC = 2000

/** Documented policy (S13): the action-log `payload` field is capped at 64 KB serialized. */
export const MAX_ACTION_PAYLOAD_BYTES = 64 * 1024

/** Returns an error message when the action `payload` is oversized, else null. */
export function checkActionPayloadSize(payload: unknown): string | null {
  if (payload === undefined || payload === null) return null
  let size: number
  try {
    size = Buffer.byteLength(JSON.stringify(payload))
  } catch {
    return 'Action payload is not JSON-serializable'
  }
  if (size > MAX_ACTION_PAYLOAD_BYTES) {
    return `Action payload exceeds the ${MAX_ACTION_PAYLOAD_BYTES}-byte size limit`
  }
  return null
}

/** Format an ISO timestamp as `YYYY-MM-DD HH:mm:ss.SSS` for ClickHouse DateTime64(3). */
function toClickhouseTime(input?: string | number | null): string {
  if (input === undefined || input === null || input === '') {
    return new Date().toISOString().replace('T', ' ').replace('Z', '')
  }
  const date = new Date(input)
  if (isNaN(date.getTime())) {
    // One bad timestamp must never kill the whole batch — fall back to now.
    return new Date().toISOString().replace('T', ' ').replace('Z', '')
  }
  return date.toISOString().replace('T', ' ').replace('Z', '')
}

/**
 * Pure mapper: payload -> ClickHouse rows. Exported for unit testing.
 * A single malformed event is sanitized, never fatal.
 */
export function buildDiagnosticsRows(payload: DiagnosticsPayload, tenantIdHeader?: string): DiagnosticRow[] {
  if (!payload.timeline || !Array.isArray(payload.timeline) || payload.timeline.length === 0) {
    return []
  }

  const tenantId = tenantIdHeader || payload.metadata?.tenantId || 'unknown_tenant'
  const sessionId = `${tenantId}_${payload.metadata?.startTime || Date.now()}`
  const browser = payload.metadata?.userAgent || 'unknown'
  const screen = payload.metadata?.screen || 'unknown'
  const syncTrigger = payload.metadata?.trigger || 'manual'

  return payload.timeline.slice(0, MAX_EVENTS_PER_SYNC).map((item) => {
    const eventTime = toClickhouseTime(item.time || item.timestamp)

    // Capture active components count (per-event or metadata fallback)
    const activeComponents = item.activeComponentsCount || item.activeComponents || (item.type === 'navigation' ? payload.metadata?.activeComponentsAtEnd : undefined) || {}

    const statusNum = Number(item.status || item.http_status || 0)
    const hasErrorContent = Boolean(item.error_message) || Boolean(item.error_stack) || Boolean(item.stack)
    let resolvedEventType = item.type || item.event_type || 'unknown'
    if (statusNum >= 400 || hasErrorContent) {
      if (resolvedEventType !== 'error') {
        resolvedEventType = 'network_error'
      }
    }

    return {
      timestamp: eventTime,
      tenant_id: tenantId,
      session_id: sessionId,
      event_type: resolvedEventType,
      url: item.url || '',
      memory_mb: Number(item.memoryMB || item.memory_mb || 0),
      dom_nodes: Number(item.domNodes || item.dom_nodes || 0),
      duration_ms: Number(item.durationMs || item.duration_ms || 0),
      element: item.element || '',
      text: item.text || '',
      error_message: item.message || item.error_message || '',
      error_stack: item.stack || item.error_stack || '',
      http_status: statusNum,
      http_method: item.method || item.http_method || '',
      browser: browser,
      screen: screen,
      sync_trigger: syncTrigger,
      active_components: Object.keys(activeComponents).length > 0 ? JSON.stringify(activeComponents) : '',
      raw_payload: JSON.stringify(item),
    }
  })
}

export class IngestService {
  /**
   * Process and insert Angular diagnostic timeline events into ClickHouse
   */
  static async ingestDiagnostics(payload: DiagnosticsPayload, tenantIdHeader?: string) {
    const rows = buildDiagnosticsRows(payload, tenantIdHeader)
    if (rows.length === 0) {
      return { success: true, count: 0 }
    }

    try {
      await clickhouse.insert({
        table: 'diagnostic_events',
        values: rows,
        format: 'JSONEachRow',
      })

      // Asynchronously trigger automated issue detector rules (batched — one
      // grouped ClickHouse query per sync instead of one query per event).
      IssuesService.evaluateBatchForIngest(rows).catch((e) =>
        console.warn('Auto issue evaluation warning:', e.message || e)
      )

      return { success: true, count: rows.length }
    } catch (error: any) {
      console.error('ClickHouse diagnostic ingestion error:', error)
      throw new Error(`Failed to ingest diagnostic events: ${error.message || error}`)
    }
  }

  /**
   * Process and insert business action/audit log into ClickHouse
   */
  static async ingestAction(payload: ActionLogPayload, tenantIdHeader?: string) {
    const tenantId = tenantIdHeader || payload.tenantId || 'unknown_tenant'
    const eventTime = toClickhouseTime(payload.timestamp)

    const row = {
      timestamp: eventTime,
      tenant_id: tenantId,
      user_id: payload.userId || 'system',
      action: payload.action || 'UNKNOWN',
      module: payload.module || 'CORE',
      entity: payload.entity || '',
      entity_id: payload.entityId || '',
      payload: typeof payload.payload === 'string' ? payload.payload : JSON.stringify(payload.payload || {}),
      ip_address: payload.ipAddress || '127.0.0.1',
    }

    try {
      await clickhouse.insert({
        table: 'action_logs',
        values: [row],
        format: 'JSONEachRow',
      })
      return { success: true }
    } catch (error: any) {
      console.error('ClickHouse action log ingestion error:', error)
      throw new Error(`Failed to ingest action log: ${error.message || error}`)
    }
  }
}
