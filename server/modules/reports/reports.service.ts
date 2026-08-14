import clickhouse from '../../db/clickhouse'

export class ReportsService {
  /** P3: hard cap for list-style report endpoints. */
  private static readonly MAX_LIMIT = 500

  private static clampLimit(limit: number, fallback = 50): number {
    if (!Number.isFinite(limit) || limit <= 0) return fallback
    return Math.min(ReportsService.MAX_LIMIT, Math.round(limit))
  }

  /**
   * Helper to fetch global error occurrence counts across the entire ClickHouse DB.
   * P1: bounded to the last 24 hours so this never full-table scans.
   */
  private static async getGlobalOccurrenceMap(tenantId?: string): Promise<Record<string, number>> {
    try {
      const occurrencesMapRes: any = await clickhouse.query({
        query: `
          SELECT 
            multiIf(error_message != '', error_message, url != '', url, 'unknown_error') as err_key, 
            count() as count 
          FROM diagnostic_events 
          WHERE ({useTenant: UInt8} = 0 OR tenant_id = {tenantId: String}) 
            AND (event_type = 'error' OR event_type = 'network_error' OR http_status >= 400 OR error_message != '')
            AND timestamp >= now() - INTERVAL 24 HOUR
          GROUP BY err_key
        `,
        query_params: {
          useTenant: tenantId ? 1 : 0,
          tenantId: tenantId || '',
        },
        format: 'JSONEachRow',
      })
      const occurrencesRows = await occurrencesMapRes.json()
      const map: Record<string, number> = {}
      occurrencesRows.forEach((row: any) => {
        if (row.err_key) {
          map[row.err_key] = Number(row.count) || 0
        }
      })
      return map
    } catch {
      return {}
    }
  }

  /**
   * Summary overview across tenants for the dashboard home (S1: tenant-scoped).
   */
  static async getOverview(tenantId?: string) {
    try {
      const errorSummary: any = await clickhouse.query({
        query: `
          SELECT 
            tenant_id,
            countIf(event_type = 'error') as error_count,
            countIf(event_type = 'ui_freeze') as freeze_count,
            max(memory_mb) as max_memory_mb,
            max(timestamp) as last_sync
          FROM diagnostic_events
          WHERE timestamp >= now() - INTERVAL 24 HOUR
            AND ({useTenant: UInt8} = 0 OR tenant_id = {tenantId: String})
          GROUP BY tenant_id
        `,
        query_params: { useTenant: tenantId ? 1 : 0, tenantId: tenantId || '' },
        format: 'JSONEachRow',
      })
      const rows = await errorSummary.json()
      return rows
    } catch (err: any) {
      console.warn('Overview query warning (table may be empty):', err.message || err)
      return []
    }
  }

  /**
   * C1: time-bucketed error/freeze/memory trends for the Overview charts.
   */
  static async getTrends(hours: number, tenantId?: string) {
    try {
      const safeHours = Math.min(168, Math.max(1, Math.round(hours) || 24))
      const resultSet: any = await clickhouse.query({
        query: `
          SELECT
            toStartOfInterval(timestamp, INTERVAL 1 HOUR) as bucket,
            countIf(event_type = 'error') as error_count,
            countIf(event_type = 'ui_freeze') as freeze_count,
            max(memory_mb) as max_memory_mb
          FROM diagnostic_events
          WHERE timestamp >= now() - INTERVAL {hours: UInt32} HOUR
            AND ({useTenant: UInt8} = 0 OR tenant_id = {tenantId: String})
          GROUP BY bucket
          ORDER BY bucket ASC
        `,
        query_params: { hours: safeHours, useTenant: tenantId ? 1 : 0, tenantId: tenantId || '' },
        format: 'JSONEachRow',
      })
      return await resultSet.json()
    } catch (err: any) {
      console.warn('Trends query warning:', err.message || err)
      return []
    }
  }

  /**
   * C1: per-tenant client cards for the Overview table (24h window).
   */
  static async getClientCards(tenantId?: string) {
    try {
      const resultSet: any = await clickhouse.query({
        query: `
          SELECT
            tenant_id,
            countIf(event_type = 'error' OR event_type = 'network_error' OR http_status >= 400 OR error_message != '') as error_count,
            max(timestamp) as last_seen,
            uniqExact(session_id) as sessions,
            max(memory_mb) as max_memory_mb
          FROM diagnostic_events
          WHERE timestamp >= now() - INTERVAL 24 HOUR
            AND ({useTenant: UInt8} = 0 OR tenant_id = {tenantId: String})
          GROUP BY tenant_id
        `,
        query_params: { useTenant: tenantId ? 1 : 0, tenantId: tenantId || '' },
        format: 'JSONEachRow',
      })
      return await resultSet.json()
    } catch (err: any) {
      console.warn('Client cards query warning:', err.message || err)
      return []
    }
  }

  /**
   * C1: 24h action-log snapshot grouped by (module, action) for the audit page.
   */
  static async getActionsSnapshot(tenantId?: string) {
    try {
      const resultSet: any = await clickhouse.query({
        query: `
          SELECT
            tenant_id,
            module,
            action,
            count() as calls
          FROM action_logs
          WHERE timestamp >= now() - INTERVAL 24 HOUR
            AND ({useTenant: UInt8} = 0 OR tenant_id = {tenantId: String})
          GROUP BY tenant_id, module, action
          ORDER BY calls DESC
        `,
        query_params: { useTenant: tenantId ? 1 : 0, tenantId: tenantId || '' },
        format: 'JSONEachRow',
      })
      return await resultSet.json()
    } catch (err: any) {
      console.warn('Actions snapshot query warning:', err.message || err)
      return []
    }
  }

  /**
   * Complete stream of all raw diagnostic events (click, ui_freeze, navigation, error, network)
   * Ordered top-to-bottom by timestamp DESC with server-side pagination and total database occurrence counts
   */
  static async getAllDiagnostics(tenantId?: string, eventType?: string, page: number = 1, limit: number = 50) {
    try {
      const safePage = Math.max(1, page)
      const safeLimit = Math.max(1, Math.min(500, limit))
      const offset = (safePage - 1) * safeLimit

      const queryParams = {
        useTenant: tenantId ? 1 : 0,
        tenantId: tenantId || '',
        useType: (eventType && eventType !== 'ALL') ? 1 : 0,
        eventType: eventType || '',
        limit: safeLimit,
        offset: offset,
      }

      // Query total count for pagination
      const countRes: any = await clickhouse.query({
        query: `
          SELECT count() as total 
          FROM diagnostic_events 
          WHERE ({useTenant: UInt8} = 0 OR tenant_id = {tenantId: String})
            AND ({useType: UInt8} = 0 OR event_type = {eventType: String})
        `,
        query_params: queryParams,
        format: 'JSONEachRow',
      })
      const countRows = await countRes.json()
      const totalCount = Number(countRows[0]?.total) || 0

      // Fetch global occurrence counts across ClickHouse DB
      const globalOccurrenceMap = await ReportsService.getGlobalOccurrenceMap(tenantId)

      // Query paginated rows
      const resultSet = await clickhouse.query({
        query: `
          SELECT 
            timestamp,
            tenant_id,
            session_id,
            event_type,
            url,
            memory_mb,
            dom_nodes,
            duration_ms,
            element,
            text,
            error_message,
            error_stack,
            http_status,
            http_method,
            browser,
            sync_trigger,
            active_components,
            raw_payload
          FROM diagnostic_events
          WHERE ({useTenant: UInt8} = 0 OR tenant_id = {tenantId: String})
            AND ({useType: UInt8} = 0 OR event_type = {eventType: String})
          ORDER BY timestamp DESC
          LIMIT {limit: UInt32} OFFSET {offset: UInt32}
        `,
        query_params: queryParams,
        format: 'JSONEachRow',
      })
      const eventsRaw = await resultSet.json()
      const totalPages = Math.ceil(totalCount / safeLimit) || 1

      const events = eventsRaw.map((item: any) => {
        const isErr = item.event_type === 'error' || item.event_type === 'network_error' || item.http_status >= 400 || Boolean(item.error_message)
        const key = item.error_message || item.url || 'unknown_error'
        return {
          ...item,
          total_occurrences: isErr ? (globalOccurrenceMap[key] || 1) : 0
        }
      })

      return {
        events,
        totalCount,
        totalPages,
        currentPage: safePage,
        limit: safeLimit,
      }
    } catch (err: any) {
      console.warn('getAllDiagnostics query error:', err.message || err)
      return { events: [], totalCount: 0, totalPages: 1, currentPage: 1, limit }
    }
  }

  /**
   * Paginated list of JavaScript errors for Crash Center
   */
  static async getErrors(tenantId?: string, limit: number = 50) {
    try {
      const safeLimit = ReportsService.clampLimit(limit)
      const globalOccurrenceMap = await ReportsService.getGlobalOccurrenceMap(tenantId)

      const resultSet = await clickhouse.query({
        query: `
          SELECT 
            timestamp,
            tenant_id,
            session_id,
            error_message,
            error_stack,
            url,
            browser,
            sync_trigger,
            active_components,
            raw_payload
          FROM diagnostic_events
          WHERE event_type = 'error'
            AND ({useTenant: UInt8} = 0 OR tenant_id = {tenantId: String})
          ORDER BY timestamp DESC
          LIMIT {limit: UInt32}
        `,
        query_params: {
          useTenant: tenantId ? 1 : 0,
          tenantId: tenantId || '',
          limit: safeLimit,
        },
        format: 'JSONEachRow',
      })
      const rawErrors = await resultSet.json()

      return rawErrors.map((item: any) => {
        const key = item.error_message || item.url || 'unknown_error'
        return {
          ...item,
          total_occurrences: globalOccurrenceMap[key] || 1
        }
      })
    } catch (err: any) {
      return []
    }
  }

  /**
   * Session replay timeline for a specific session ID.
   * P4: capped at 2000 events with a `truncated` flag; C23: includes tenant/browser.
   */
  static async getSessionReplay(sessionId: string, tenantId?: string) {
    try {
      const globalOccurrenceMap = await ReportsService.getGlobalOccurrenceMap(tenantId)

      const resultSet = await clickhouse.query({
        query: `
          SELECT 
            timestamp,
            tenant_id,
            session_id,
            event_type,
            url,
            memory_mb,
            dom_nodes,
            duration_ms,
            element,
            text,
            error_message,
            error_stack,
            http_status,
            http_method,
            browser,
            active_components,
            raw_payload
          FROM diagnostic_events
          WHERE session_id = {sessionId: String}
            AND ({useTenant: UInt8} = 0 OR tenant_id = {tenantId: String})
          ORDER BY timestamp ASC
          LIMIT 2001
        `,
        query_params: {
          sessionId: sessionId,
          useTenant: tenantId ? 1 : 0,
          tenantId: tenantId || '',
        },
        format: 'JSONEachRow',
      })
      const rawTimeline = await resultSet.json()

      const truncated = rawTimeline.length > 2000
      const timeline = truncated ? rawTimeline.slice(0, 2000) : rawTimeline

      const events = timeline.map((item: any) => {
        const isErr = item.event_type === 'error' || item.event_type === 'network_error' || item.http_status >= 400 || Boolean(item.error_message)
        const key = item.error_message || item.url || 'unknown_error'
        return {
          ...item,
          total_occurrences: isErr ? (globalOccurrenceMap[key] || 1) : 0
        }
      })

      return { events, truncated }
    } catch (err: any) {
      return { events: [], truncated: false }
    }
  }

  /**
   * List UI freeze events (>100ms lag)
   */
  static async getFreezes(tenantId?: string, limit: number = 50) {
    try {
      const safeLimit = ReportsService.clampLimit(limit)
      const resultSet = await clickhouse.query({
        query: `
          SELECT 
            timestamp,
            tenant_id,
            session_id,
            duration_ms,
            url,
            browser
          FROM diagnostic_events
          WHERE event_type = 'ui_freeze'
            AND ({useTenant: UInt8} = 0 OR tenant_id = {tenantId: String})
          ORDER BY timestamp DESC
          LIMIT {limit: UInt32}
        `,
        query_params: {
          useTenant: tenantId ? 1 : 0,
          tenantId: tenantId || '',
          limit: safeLimit,
        },
        format: 'JSONEachRow',
      })
      return await resultSet.json()
    } catch (err: any) {
      return []
    }
  }

  /**
   * Filterable business action / audit logs
   */
  static async getActionLogs(tenantId?: string, module?: string, limit: number = 50) {
    try {
      const safeLimit = ReportsService.clampLimit(limit)
      const resultSet = await clickhouse.query({
        query: `
          SELECT 
            timestamp,
            tenant_id,
            user_id,
            action,
            module,
            entity,
            entity_id,
            payload,
            ip_address
          FROM action_logs
          WHERE ({useTenant: UInt8} = 0 OR tenant_id = {tenantId: String})
            AND ({useModule: UInt8} = 0 OR module = {module: String})
          ORDER BY timestamp DESC
          LIMIT {limit: UInt32}
        `,
        query_params: {
          useTenant: tenantId ? 1 : 0,
          tenantId: tenantId || '',
          useModule: module ? 1 : 0,
          module: module || '',
          limit: safeLimit,
        },
        format: 'JSONEachRow',
      })
      return await resultSet.json()
    } catch (err: any) {
      return []
    }
  }

  /**
   * Fetch all occurrences and daily breakdown for a specific error
   */
  static async getErrorOccurrences(errorMessage?: string, url?: string, tenantId?: string) {
    try {
      const queryParams = {
        useTenant: tenantId ? 1 : 0,
        tenantId: tenantId || '',
        useError: errorMessage ? 1 : 0,
        error: errorMessage || '',
        useUrlOnly: (!errorMessage && url) ? 1 : 0,
        url: url || ''
      }

      // 1. Fetch total count & per-day breakdown from ClickHouse
      const dailyRes: any = await clickhouse.query({
        query: `
          SELECT 
            toDate(timestamp) as day_date,
            count() as count
          FROM diagnostic_events
          WHERE (event_type = 'error' OR event_type = 'network_error' OR http_status >= 400 OR error_message != '')
            AND ({useTenant: UInt8} = 0 OR tenant_id = {tenantId: String})
            AND ({useError: UInt8} = 0 OR error_message = {error: String} OR url = {error: String})
            AND ({useUrlOnly: UInt8} = 0 OR url = {url: String})
          GROUP BY day_date
          ORDER BY day_date DESC
        `,
        query_params: queryParams,
        format: 'JSONEachRow',
      })
      const dailyBreakdown = await dailyRes.json()

      // C9: totalCount comes from a real COUNT query, not the capped detail rows.
      const totalRes: any = await clickhouse.query({
        query: `
          SELECT count() as total
          FROM diagnostic_events
          WHERE (event_type = 'error' OR event_type = 'network_error' OR http_status >= 400 OR error_message != '')
            AND ({useTenant: UInt8} = 0 OR tenant_id = {tenantId: String})
            AND ({useError: UInt8} = 0 OR error_message = {error: String} OR url = {error: String})
            AND ({useUrlOnly: UInt8} = 0 OR url = {url: String})
        `,
        query_params: queryParams,
        format: 'JSONEachRow',
      })
      const totalRows = await totalRes.json()

      // 2. Fetch all individual occurrences
      const occurrencesRes: any = await clickhouse.query({
        query: `
          SELECT 
            timestamp,
            tenant_id,
            session_id,
            url,
            event_type,
            error_message,
            error_stack,
            http_status,
            http_method,
            browser,
            sync_trigger,
            active_components
          FROM diagnostic_events
          WHERE (event_type = 'error' OR event_type = 'network_error' OR http_status >= 400 OR error_message != '')
            AND ({useTenant: UInt8} = 0 OR tenant_id = {tenantId: String})
            AND ({useError: UInt8} = 0 OR error_message = {error: String} OR url = {error: String})
            AND ({useUrlOnly: UInt8} = 0 OR url = {url: String})
          ORDER BY timestamp DESC
          LIMIT 200
        `,
        query_params: queryParams,
        format: 'JSONEachRow',
      })
      const occurrences = await occurrencesRes.json()

      return {
        totalCount: Number(totalRows[0]?.total) || 0,
        dailyBreakdown,
        occurrences
      }
    } catch (err: any) {
      console.warn('getErrorOccurrences query error:', err.message || err)
      return { totalCount: 0, dailyBreakdown: [], occurrences: [] }
    }
  }
}
