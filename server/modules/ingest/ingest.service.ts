import clickhouse from '../../db/clickhouse'
import pool from '../../db/mysql'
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
    type: 'navigation' | 'click' | 'error' | 'network_slow' | 'network_error' | 'ui_freeze' | string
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

export interface ActionLogPayload {
  tenantId: string
  userId: string
  action: string
  module: string
  entity: string
  entityId: string
  payload?: any
  ipAddress?: string
  timestamp?: string
}

export class IngestService {
  /**
   * Process and insert Angular diagnostic timeline events into ClickHouse
   */
  static async ingestDiagnostics(payload: DiagnosticsPayload, tenantIdHeader?: string) {
    const tenantId = tenantIdHeader || payload.metadata?.tenantId || 'unknown_tenant'
    const sessionId = `${tenantId}_${payload.metadata?.startTime || Date.now()}`
    const browser = payload.metadata?.userAgent || 'unknown'
    const screen = payload.metadata?.screen || 'unknown'
    const syncTrigger = payload.metadata?.trigger || 'manual'

    if (!payload.timeline || !Array.isArray(payload.timeline) || payload.timeline.length === 0) {
      return { success: true, count: 0 }
    }

    const rows = payload.timeline.map((item) => {
      // Map ISO string to YYYY-MM-DD HH:mm:ss.SSS for ClickHouse DateTime64(3)
      const rawTime = item.time || item.timestamp
      const eventTime = rawTime ? new Date(rawTime).toISOString().replace('T', ' ').replace('Z', '') : new Date().toISOString().replace('T', ' ').replace('Z', '')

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
        memory_mb: item.memoryMB || item.memory_mb || 0,
        dom_nodes: item.domNodes || item.dom_nodes || 0,
        duration_ms: item.durationMs || item.duration_ms || 0,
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

    try {
      await clickhouse.insert({
        table: 'diagnostic_events',
        values: rows,
        format: 'JSONEachRow',
      })

      // Asynchronously trigger automated issue detector rules
      for (const row of rows) {
        IssuesService.evaluateAutoIssue(row).catch((e) =>
          console.warn('Auto issue evaluation warning:', e.message || e)
        )
      }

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
    const eventTime = payload.timestamp
      ? new Date(payload.timestamp).toISOString().replace('T', ' ').replace('Z', '')
      : new Date().toISOString().replace('T', ' ').replace('Z', '')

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
