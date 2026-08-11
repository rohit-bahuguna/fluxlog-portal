import pool from '../../db/mysql'
import clickhouse from '../../db/clickhouse'

export interface IssueTicketInput {
  title: string
  description?: string
  tenant_id: string
  route_url?: string
  error_key?: string
  event_type: string
  severity?: 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW'
  status?: 'OPEN' | 'IN_PROGRESS' | 'PENDING' | 'RESOLVED' | 'CLOSED'
  assigned_to?: number | null
  created_by?: string
  session_id?: string
  occurrence_count?: number
}

export class IssuesService {
  /**
   * Helper to generate unique ticket key e.g. ISSUE-101
   */
  private static async generateTicketKey(): Promise<string> {
    const [rows]: any = await pool.query('SELECT MAX(id) as maxId FROM issue_tickets')
    const nextId = (Number(rows[0]?.maxId) || 0) + 101
    return `ISSUE-${nextId}`
  }

  /**
   * List issue tickets with filtering & summary metrics
   */
  static async getIssues(tenantId?: string, status?: string, severity?: string, search?: string) {
    try {
      // Background scan to convert historical ClickHouse logs to issues
      await IssuesService.syncHistoricalIssues().catch((e) =>
        console.warn('Background sync error:', e.message || e)
      )

      let conditions: string[] = ['1=1']
      let params: any[] = []

      if (tenantId && tenantId !== 'ALL') {
        conditions.push('t.tenant_id = ?')
        params.push(tenantId)
      }

      if (status && status !== 'ALL') {
        conditions.push('t.status = ?')
        params.push(status)
      }

      if (severity && severity !== 'ALL') {
        conditions.push('t.severity = ?')
        params.push(severity)
      }

      if (search && search.trim()) {
        const q = `%${search.trim().toLowerCase()}%`
        conditions.push('(LOWER(t.ticket_key) LIKE ? OR LOWER(t.title) LIKE ? OR LOWER(t.route_url) LIKE ? OR LOWER(t.description) LIKE ?)')
        params.push(q, q, q, q)
      }

      const whereClause = conditions.join(' AND ')

      const [tickets]: any = await pool.query(
        `SELECT 
          t.*,
          u.email as assignee_email
        FROM issue_tickets t
        LEFT JOIN portal_users u ON t.assigned_to = u.id
        WHERE ${whereClause}
        ORDER BY 
          FIELD(t.status, 'OPEN', 'IN_PROGRESS', 'PENDING', 'RESOLVED', 'CLOSED'),
          FIELD(t.severity, 'CRITICAL', 'HIGH', 'MEDIUM', 'LOW'),
          t.last_occurred_at DESC`,
        params
      )

      // Summary metrics
      const [stats]: any = await pool.query(
        `SELECT
          COUNT(*) as total_count,
          SUM(CASE WHEN status = 'OPEN' THEN 1 ELSE 0 END) as open_count,
          SUM(CASE WHEN status = 'IN_PROGRESS' THEN 1 ELSE 0 END) as in_progress_count,
          SUM(CASE WHEN status = 'RESOLVED' THEN 1 ELSE 0 END) as resolved_count,
          SUM(CASE WHEN severity = 'CRITICAL' AND status IN ('OPEN', 'IN_PROGRESS') THEN 1 ELSE 0 END) as critical_count
        FROM issue_tickets`
      )

      return {
        tickets,
        metrics: {
          total: Number(stats[0]?.total_count) || 0,
          open: Number(stats[0]?.open_count) || 0,
          inProgress: Number(stats[0]?.in_progress_count) || 0,
          resolved: Number(stats[0]?.resolved_count) || 0,
          criticalOpen: Number(stats[0]?.critical_count) || 0,
        },
      }
    } catch (err: any) {
      console.warn('Failed to fetch issue tickets:', err.message || err)
      return {
        tickets: [],
        metrics: { total: 0, open: 0, inProgress: 0, resolved: 0, criticalOpen: 0 },
      }
    }
  }

  /**
   * Create or update/increment issue ticket (Manual or Automatic)
   */
  static async createOrIncrementIssue(input: IssueTicketInput) {
    try {
      const errKey = (input.error_key || input.title || input.route_url || 'unknown_error').substring(0, 250)
      const tenant = input.tenant_id || 'Localhost'

      // Check if an existing unresolved issue exists for this tenant & error_key
      const [existing]: any = await pool.query(
        `SELECT id, occurrence_count FROM issue_tickets 
         WHERE tenant_id = ? AND error_key = ? AND status IN ('OPEN', 'IN_PROGRESS', 'PENDING')
         LIMIT 1`,
        [tenant, errKey]
      )

      if (existing && existing.length > 0) {
        const ticketId = existing[0].id
        const newCount = (existing[0].occurrence_count || 1) + (input.occurrence_count || 1)
        await pool.query(
          `UPDATE issue_tickets 
           SET occurrence_count = ?, last_occurred_at = NOW(), session_id = COALESCE(?, session_id)
           WHERE id = ?`,
          [newCount, input.session_id || null, ticketId]
        )
        return { action: 'INCREMENTED', ticketId, occurrence_count: newCount }
      }

      // Generate new ticket key
      const ticket_key = await IssuesService.generateTicketKey()
      const truncatedTitle = (input.title || 'Untitled Issue').substring(0, 250)

      const [res]: any = await pool.query(
        `INSERT INTO issue_tickets 
          (ticket_key, title, description, tenant_id, route_url, error_key, event_type, severity, status, assigned_to, created_by, occurrence_count, session_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          ticket_key,
          truncatedTitle,
          input.description || null,
          tenant,
          input.route_url || null,
          errKey,
          input.event_type || 'error',
          input.severity || 'HIGH',
          input.status || 'OPEN',
          input.assigned_to || null,
          input.created_by || 'AUTOMATED',
          input.occurrence_count || 1,
          input.session_id || null,
        ]
      )

      return { action: 'CREATED', ticketId: res.insertId, ticket_key }
    } catch (err: any) {
      console.error('Failed to create/increment issue ticket:', err.message || err)
      throw err
    }
  }

  /**
   * Update issue ticket status or details
   */
  static async updateIssue(id: number, updates: {
    status?: string
    severity?: string
    assigned_to?: number | null
    title?: string
    description?: string
  }) {
    try {
      const fields: string[] = []
      const params: any[] = []

      if (updates.status) {
        fields.push('status = ?')
        params.push(updates.status)
      }
      if (updates.severity) {
        fields.push('severity = ?')
        params.push(updates.severity)
      }
      if (updates.assigned_to !== undefined) {
        fields.push('assigned_to = ?')
        params.push(updates.assigned_to)
      }
      if (updates.title) {
        fields.push('title = ?')
        params.push(updates.title)
      }
      if (updates.description) {
        fields.push('description = ?')
        params.push(updates.description)
      }

      if (fields.length === 0) return false

      params.push(id)
      await pool.query(`UPDATE issue_tickets SET ${fields.join(', ')} WHERE id = ?`, params)
      return true
    } catch (err: any) {
      console.error('Failed to update issue ticket:', err.message || err)
      throw err
    }
  }

  /**
   * Delete issue ticket
   */
  static async deleteIssue(id: number) {
    try {
      await pool.query('DELETE FROM issue_tickets WHERE id = ?', [id])
      return true
    } catch (err: any) {
      console.error('Failed to delete issue ticket:', err.message || err)
      throw err
    }
  }

  /**
   * Scans ClickHouse database for all existing historical errors (>= 3 count), memory leaks, and UI freezes
   * to automatically generate issue tickets.
   */
  static async syncHistoricalIssues() {
    try {
      // 1. Grouped Errors occurring >= 3 times in ClickHouse
      const errorGroupsRes: any = await clickhouse.query({
        query: `
          SELECT 
            tenant_id,
            multiIf(error_message != '', error_message, url != '', url, 'unknown_error') as err_key,
            any(url) as target_url,
            any(error_message) as err_msg,
            any(error_stack) as err_stack,
            any(event_type) as ev_type,
            any(http_status) as h_status,
            any(session_id) as sess_id,
            count() as occurrences
          FROM diagnostic_events
          WHERE (event_type = 'error' OR event_type = 'network_error' OR http_status >= 400 OR error_message != '')
          GROUP BY tenant_id, err_key
          HAVING occurrences >= 3
        `,
        format: 'JSONEachRow',
      })
      const errorGroups = await errorGroupsRes.json()
      for (const row of errorGroups) {
        const isCritical = Number(row.h_status) === 500 || (row.err_msg || '').includes('TypeError')
        await IssuesService.createOrIncrementIssue({
          title: row.err_msg || `HTTP ${row.h_status || 500} Failure on ${row.target_url}`,
          description: row.err_stack || `Repeated failure detected (${row.occurrences}x) on route: ${row.target_url}`,
          tenant_id: row.tenant_id,
          route_url: row.target_url,
          error_key: row.err_key,
          event_type: row.ev_type || 'error',
          severity: isCritical ? 'CRITICAL' : 'HIGH',
          created_by: 'AUTOMATED_DETECTOR',
          session_id: row.sess_id,
          occurrence_count: Number(row.occurrences) || 1,
        })
      }

      // 2. All Memory Leak Warnings in ClickHouse
      const memLeaksRes: any = await clickhouse.query({
        query: `
          SELECT tenant_id, url, session_id, memory_mb, count() as occurrences
          FROM diagnostic_events
          WHERE event_type = 'memory_leak_warning'
          GROUP BY tenant_id, url, session_id, memory_mb
        `,
        format: 'JSONEachRow',
      })
      const memLeaks = await memLeaksRes.json()
      for (const row of memLeaks) {
        await IssuesService.createOrIncrementIssue({
          title: `Memory Leak Warning: Baseline Exceeded (${row.memory_mb || 0} MB)`,
          description: `Component RAM usage spiked past operational safety threshold on route ${row.url}.`,
          tenant_id: row.tenant_id,
          route_url: row.url,
          error_key: `memory_leak_${row.url}`,
          event_type: 'memory_leak_warning',
          severity: 'CRITICAL',
          created_by: 'AUTOMATED_DETECTOR',
          session_id: row.session_id,
          occurrence_count: Number(row.occurrences) || 1,
        })
      }

      // 3. Severe UI Freezes (>= 1000ms)
      const freezesRes: any = await clickhouse.query({
        query: `
          SELECT tenant_id, url, session_id, duration_ms, count() as occurrences
          FROM diagnostic_events
          WHERE event_type = 'ui_freeze' AND duration_ms >= 1000
          GROUP BY tenant_id, url, session_id, duration_ms
        `,
        format: 'JSONEachRow',
      })
      const freezes = await freezesRes.json()
      for (const row of freezes) {
        await IssuesService.createOrIncrementIssue({
          title: `Severe UI Freeze Lag (${row.duration_ms}ms)`,
          description: `Client UI main thread blocked for ${row.duration_ms}ms on route ${row.url}.`,
          tenant_id: row.tenant_id,
          route_url: row.url,
          error_key: `ui_freeze_${row.url}`,
          event_type: 'ui_freeze',
          severity: 'HIGH',
          created_by: 'AUTOMATED_DETECTOR',
          session_id: row.session_id,
          occurrence_count: Number(row.occurrences) || 1,
        })
      }
    } catch (err: any) {
      console.warn('syncHistoricalIssues warning:', err.message || err)
    }
  }

  /**
   * Automated detector rule: evaluate an incoming or scanned telemetry event for auto-issue creation
   */
  static async evaluateAutoIssue(event: any) {
    try {
      const eventType = event.event_type || event.type
      const tenant = event.tenant_id || 'Localhost'
      const url = event.url || ''
      const errorMsg = event.error_message || ''
      const durationMs = Number(event.duration_ms) || 0

      // Rule 1: Severe Memory Leak Warning -> Auto-create CRITICAL ticket
      if (eventType === 'memory_leak_warning') {
        await IssuesService.createOrIncrementIssue({
          title: `Memory Leak Warning: Baseline Exceeded (${event.memory_mb || 0} MB)`,
          description: `Component RAM usage spiked past operational safety threshold on route ${url}.`,
          tenant_id: tenant,
          route_url: url,
          error_key: `memory_leak_${url}`,
          event_type: 'memory_leak_warning',
          severity: 'CRITICAL',
          created_by: 'AUTOMATED_DETECTOR',
          session_id: event.session_id,
        })
        return
      }

      // Rule 2: Severe UI Freeze (Lag >= 1000ms) -> Auto-create HIGH ticket
      if (eventType === 'ui_freeze' && durationMs >= 1000) {
        await IssuesService.createOrIncrementIssue({
          title: `Severe UI Freeze Lag (${durationMs}ms)`,
          description: `Client UI main thread blocked for ${durationMs}ms on route ${url}.`,
          tenant_id: tenant,
          route_url: url,
          error_key: `ui_freeze_${url}`,
          event_type: 'ui_freeze',
          severity: 'HIGH',
          created_by: 'AUTOMATED_DETECTOR',
          session_id: event.session_id,
        })
        return
      }

      // Rule 3: Error / Network Error occurring >= 3 times in ClickHouse -> Auto-create ticket
      if (eventType === 'error' || eventType === 'network_error' || Number(event.http_status) >= 400 || errorMsg) {
        const errKey = errorMsg || url || 'unknown_error'

        // Query total occurrences in ClickHouse
        const occurrencesRes: any = await clickhouse.query({
          query: `
            SELECT count() as count 
            FROM diagnostic_events 
            WHERE (error_message = {errKey: String} OR url = {url: String})
          `,
          query_params: {
            errKey,
            url,
          },
          format: 'JSONEachRow',
        })
        const rows = await occurrencesRes.json()
        const totalCount = Number(rows[0]?.count) || 1

        if (totalCount >= 3) {
          const isCritical = Number(event.http_status) === 500 || errorMsg.includes('TypeError') || errorMsg.includes('Uncaught')
          await IssuesService.createOrIncrementIssue({
            title: errorMsg || `HTTP ${event.http_status || 500} Network Failure`,
            description: event.error_stack || `Repeated failure detected on route: ${url}`,
            tenant_id: tenant,
            route_url: url,
            error_key: errKey,
            event_type: eventType || 'error',
            severity: isCritical ? 'CRITICAL' : 'HIGH',
            created_by: 'AUTOMATED_DETECTOR',
            session_id: event.session_id,
            occurrence_count: 1,
          })
        }
      }
    } catch (err: any) {
      console.warn('Auto issue evaluation warning:', err.message || err)
    }
  }
}
