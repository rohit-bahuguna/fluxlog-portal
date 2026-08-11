import clickhouse from '../../db/clickhouse'

export class ReportsService {
  /**
   * Helper to fetch global error occurrence counts across the entire ClickHouse DB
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
   * Summary overview across all tenants for the dashboard home
   */
  static async getOverview() {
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
          GROUP BY tenant_id
        `,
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
          limit: limit,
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
   * Session replay timeline for a specific session ID
   */
  static async getSessionReplay(sessionId: string) {
    try {
      const globalOccurrenceMap = await ReportsService.getGlobalOccurrenceMap()

      const resultSet = await clickhouse.query({
        query: `
          SELECT 
            timestamp,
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
            active_components,
            raw_payload
          FROM diagnostic_events
          WHERE session_id = {sessionId: String}
          ORDER BY timestamp ASC
        `,
        query_params: {
          sessionId: sessionId,
        },
        format: 'JSONEachRow',
      })
      const rawTimeline = await resultSet.json()

      return rawTimeline.map((item: any) => {
        const isErr = item.event_type === 'error' || item.event_type === 'network_error' || item.http_status >= 400 || Boolean(item.error_message)
        const key = item.error_message || item.url || 'unknown_error'
        return {
          ...item,
          total_occurrences: isErr ? (globalOccurrenceMap[key] || 1) : 0
        }
      })
    } catch (err: any) {
      return []
    }
  }

  /**
   * List UI freeze events (>100ms lag)
   */
  static async getFreezes(tenantId?: string, limit: number = 50) {
    try {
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
          limit: limit,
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
          limit: limit,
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
        totalCount: occurrences.length,
        dailyBreakdown,
        occurrences
      }
    } catch (err: any) {
      console.warn('getErrorOccurrences query error:', err.message || err)
      return { totalCount: 0, dailyBreakdown: [], occurrences: [] }
    }
  }
}
