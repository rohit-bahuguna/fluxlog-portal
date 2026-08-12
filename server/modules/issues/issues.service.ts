import pool from '../../db/mysql'
import clickhouse from '../../db/clickhouse'
import crypto from 'crypto'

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

const DETECTOR_KEY = 'historical_issue_scan'
const MIN_RUN_INTERVAL_MS = 5 * 60 * 1000 // don't scan more often than this
let detectorRunning = false

export class IssuesService {
  /**
   * Fetch the last successful detector run (watermark) from MySQL.
   */
  private static async getDetectorWatermark(): Promise<Date | null> {
    const [rows]: any = await pool.query(
      'SELECT last_run_at FROM detector_state WHERE detector_key = ?',
      [DETECTOR_KEY]
    )
    if (!rows || rows.length === 0) return null
    const value = rows[0]?.last_run_at
    if (!value) return null
    const date = new Date(value)
    return isNaN(date.getTime()) ? null : date
  }

  private static async setDetectorWatermark(date: Date) {
    await pool.query(
      `INSERT INTO detector_state (detector_key, last_run_at) VALUES (?, ?)
       ON DUPLICATE KEY UPDATE last_run_at = VALUES(last_run_at)`,
      [DETECTOR_KEY, date]
    )
  }

  /**
   * Run the historical scan only if it hasn't run recently, and never
   * concurrently. Called by the scheduled job in server/index.ts.
   */
  static async runDetectorIfDue() {
    if (detectorRunning) return
    const watermark = await IssuesService.getDetectorWatermark()
    if (watermark && Date.now() - watermark.getTime() < MIN_RUN_INTERVAL_MS) return

    detectorRunning = true
    try {
      await IssuesService.syncHistoricalIssues()
    } finally {
      detectorRunning = false
    }
  }

  /**
   * List issue tickets with filtering, pagination & summary metrics.
   * NOTE: no longer triggers the historical detector — that runs as a
   * scheduled background job (see server/index.ts) so page loads stay cheap.
   */
  static async getIssues(
    user: any,
    tenantId?: string,
    status?: string,
    severity?: string,
    search?: string,
    page: number = 1,
    limit: number = 25
  ) {
    try {
      let conditions: string[] = ['1=1']
      let params: any[] = []

      // If user is not admin, restrict to tickets assigned to them
      if (user && user.role !== 'ADMIN') {
        conditions.push('t.assigned_to = ?')
        params.push(user.id)
      }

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
      const safePage = Math.max(1, page)
      const safeLimit = Math.min(100, Math.max(1, limit))
      const offset = (safePage - 1) * safeLimit

      const [countRows]: any = await pool.query(
        `SELECT COUNT(*) as total FROM issue_tickets t WHERE ${whereClause}`,
        params
      )
      const totalCount = Number(countRows[0]?.total) || 0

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
          t.last_occurred_at DESC
        LIMIT ? OFFSET ?`,
        [...params, safeLimit, offset]
      )

      // Summary metrics (should respect the same condition constraints)
      let statsConditions: string[] = ['1=1']
      let statsParams: any[] = []

      if (user && user.role !== 'ADMIN') {
        statsConditions.push('assigned_to = ?')
        statsParams.push(user.id)
      }

      if (tenantId && tenantId !== 'ALL') {
        statsConditions.push('tenant_id = ?')
        statsParams.push(tenantId)
      }

      const statsWhere = statsConditions.join(' AND ')

      const [stats]: any = await pool.query(
        `SELECT
          COUNT(*) as total_count,
          SUM(CASE WHEN status = 'OPEN' THEN 1 ELSE 0 END) as open_count,
          SUM(CASE WHEN status = 'IN_PROGRESS' THEN 1 ELSE 0 END) as in_progress_count,
          SUM(CASE WHEN status = 'RESOLVED' THEN 1 ELSE 0 END) as resolved_count,
          SUM(CASE WHEN severity = 'CRITICAL' AND status IN ('OPEN', 'IN_PROGRESS') THEN 1 ELSE 0 END) as critical_count
        FROM issue_tickets
        WHERE ${statsWhere}`,
        statsParams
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
        totalCount,
        totalPages: Math.ceil(totalCount / safeLimit) || 1,
        currentPage: safePage,
        limit: safeLimit,
      }
    } catch (err: any) {
      console.warn('Failed to fetch issue tickets:', err.message || err)
      return {
        tickets: [],
        metrics: { total: 0, open: 0, inProgress: 0, resolved: 0, criticalOpen: 0 },
        totalCount: 0,
        totalPages: 1,
        currentPage: 1,
        limit,
      }
    }
  }

  /**
   * Fetch a single issue ticket by ID
   */
  static async getIssueById(id: number) {
    const [rows]: any = await pool.query(
      'SELECT * FROM issue_tickets WHERE id = ? LIMIT 1',
      [id]
    )
    return rows[0] || null
  }

  /**
   * Create or update/increment issue ticket (Manual or Automatic).
   * Uses a MySQL named lock (per tenant+error_key) so concurrent detectors
   * can never create duplicate tickets for the same open issue.
   */
  static async createOrIncrementIssue(input: IssueTicketInput) {
    const errKey = (input.error_key || input.title || input.route_url || 'unknown_error').substring(0, 250)
    const tenant = input.tenant_id || 'Localhost'

    // GET_LOCK is connection-scoped — the whole check+write critical section
    // must run on the same connection.
    const lockName = `issue_upsert_${crypto.createHash('sha1').update(`${tenant}_${errKey}`).digest('hex')}`
    const conn = await pool.getConnection()
    try {
      await conn.query('SELECT GET_LOCK(?, 10)', [lockName])
      try {
        // Check if an existing unresolved issue exists for this tenant & error_key
        const [existing]: any = await conn.query(
          `SELECT id, occurrence_count FROM issue_tickets 
           WHERE tenant_id = ? AND error_key = ? AND status IN ('OPEN', 'IN_PROGRESS', 'PENDING')
           LIMIT 1`,
          [tenant, errKey]
        )

        if (existing && existing.length > 0) {
          const ticketId = existing[0].id
          const newCount = (existing[0].occurrence_count || 1) + (input.occurrence_count || 1)
          await conn.query(
            `UPDATE issue_tickets 
             SET occurrence_count = ?, last_occurred_at = NOW(), session_id = COALESCE(?, session_id)
             WHERE id = ?`,
            [newCount, input.session_id || null, ticketId]
          )
          return { action: 'INCREMENTED', ticketId, occurrence_count: newCount }
        }

        // Insert with a throwaway unique key, then derive the human-readable
        // key from the auto-increment id (no MAX(id) races, no gaps after deletes).
        const tempKey = `TMP-${crypto.randomUUID()}`
        const truncatedTitle = (input.title || 'Untitled Issue').substring(0, 250)

        const [res]: any = await conn.query(
          `INSERT INTO issue_tickets 
            (ticket_key, title, description, tenant_id, route_url, error_key, event_type, severity, status, assigned_to, created_by, occurrence_count, session_id)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            tempKey,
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

        const ticketKey = `ISSUE-${Number(res.insertId) + 100}`
        await conn.query('UPDATE issue_tickets SET ticket_key = ? WHERE id = ?', [ticketKey, res.insertId])

        return { action: 'CREATED', ticketId: res.insertId, ticket_key: ticketKey }
      } finally {
        await conn.query('SELECT RELEASE_LOCK(?)', [lockName])
      }
    } catch (err: any) {
      console.error('Failed to create/increment issue ticket:', err.message || err)
      throw err
    } finally {
      conn.release()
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
   * Batched auto-detection for freshly ingested events.
   * Replaces the old per-event `evaluateAutoIssue` (N+1 ClickHouse queries per
   * sync — a 2100-event storm meant 2100 serial queries). Now:
   *   - memory leaks / freezes: cheap DB writes, deduped per (tenant, url)
   *   - errors: ONE grouped ClickHouse query for the whole batch
   */
  static async evaluateBatchForIngest(rows: any[]) {
    try {
      // 1. Memory leak warnings + severe UI freezes (>= 1000ms) — no CH queries
      const memLeakGroups = new Map<string, any>()
      const freezeGroups = new Map<string, any>()

      for (const row of rows) {
        if (row.event_type === 'memory_leak_warning') {
          const key = `${row.tenant_id}|${row.url}`
          const existing = memLeakGroups.get(key)
          if (existing) {
            existing.count += 1
          } else {
            memLeakGroups.set(key, {
              tenant: row.tenant_id,
              url: row.url,
              memory: Number(row.memory_mb) || 0,
              sessionId: row.session_id,
              count: 1,
            })
          }
        } else if (row.event_type === 'ui_freeze' && Number(row.duration_ms) >= 1000) {
          const key = `${row.tenant_id}|${row.url}`
          const existing = freezeGroups.get(key)
          if (existing) {
            existing.count += 1
          } else {
            freezeGroups.set(key, {
              tenant: row.tenant_id,
              url: row.url,
              duration: Number(row.duration_ms) || 0,
              sessionId: row.session_id,
              count: 1,
            })
          }
        }
      }

      for (const g of memLeakGroups.values()) {
        await IssuesService.createOrIncrementIssue({
          title: `Memory Leak Warning: Baseline Exceeded (${g.memory} MB)`,
          description: `Component RAM usage spiked past operational safety threshold on route ${g.url}.`,
          tenant_id: g.tenant,
          route_url: g.url,
          error_key: `memory_leak_${g.url}`,
          event_type: 'memory_leak_warning',
          severity: 'CRITICAL',
          created_by: 'AUTOMATED_DETECTOR',
          session_id: g.sessionId,
          occurrence_count: g.count,
        })
      }

      for (const g of freezeGroups.values()) {
        await IssuesService.createOrIncrementIssue({
          title: `Severe UI Freeze Lag (${g.duration}ms)`,
          description: `Client UI main thread blocked for ${g.duration}ms on route ${g.url}.`,
          tenant_id: g.tenant,
          route_url: g.url,
          error_key: `ui_freeze_${g.url}`,
          event_type: 'ui_freeze',
          severity: 'HIGH',
          created_by: 'AUTOMATED_DETECTOR',
          session_id: g.sessionId,
          occurrence_count: g.count,
        })
      }

      // 2. Errors — one grouped query for the whole batch
      const errorRows = rows.filter(
        (r) => r.event_type === 'error' || r.event_type === 'network_error' || Number(r.http_status) >= 400 || r.error_message
      )
      if (errorRows.length === 0) return

      const keys = [...new Set(errorRows.map((r) => r.error_message || r.url || 'unknown_error'))]
      if (keys.length === 0) return

      const occurrencesRes: any = await clickhouse.query({
        query: `
          SELECT
            multiIf(error_message != '', error_message, url != '', url, 'unknown_error') AS err_key,
            tenant_id,
            any(url) AS target_url,
            any(error_message) AS err_msg,
            any(error_stack) AS err_stack,
            any(event_type) AS ev_type,
            any(http_status) AS h_status,
            any(session_id) AS sess_id,
            count() AS cnt
          FROM diagnostic_events
          WHERE (event_type = 'error' OR event_type = 'network_error' OR http_status >= 400 OR error_message != '')
            AND has({keys: Array(String)}, multiIf(error_message != '', error_message, url != '', url, 'unknown_error'))
            AND timestamp >= now() - INTERVAL 24 HOUR
          GROUP BY tenant_id, err_key
          HAVING cnt >= 3
        `,
        query_params: { keys },
        format: 'JSONEachRow',
      })
      const groups = await occurrencesRes.json()

      for (const group of groups) {
        const isCritical = Number(group.h_status) === 500 ||
          (group.err_msg || '').includes('TypeError') ||
          (group.err_msg || '').includes('Uncaught')
        await IssuesService.createOrIncrementIssue({
          title: group.err_msg || `HTTP ${group.h_status || 500} Network Failure`,
          description: group.err_stack || `Repeated failure detected on route: ${group.target_url}`,
          tenant_id: group.tenant_id,
          route_url: group.target_url,
          error_key: group.err_key,
          event_type: group.ev_type || 'error',
          severity: isCritical ? 'CRITICAL' : 'HIGH',
          created_by: 'AUTOMATED_DETECTOR',
          session_id: group.sess_id,
          occurrence_count: Number(group.cnt) || 1,
        })
      }
    } catch (err: any) {
      console.warn('Auto issue evaluation warning:', err.message || err)
    }
  }

  /**
   * Scans ClickHouse for errors (>= 3 occurrences), memory leaks, and severe
   * UI freezes to automatically generate issue tickets.
   *
   * Incremental: only events newer than the stored watermark are scanned, and
   * the watermark is advanced to the newest scanned event timestamp — so
   * occurrence counts are never double-counted across runs.
   */
  static async syncHistoricalIssues() {
    try {
      const watermark = await IssuesService.getDetectorWatermark()
      const useSince = watermark ? 1 : 0
      const since = watermark ? watermark.toISOString().replace('T', ' ').replace('Z', '.000') : ''

      let newestScannedAt: Date | null = null
      const trackMax = (rows: any[]) => {
        for (const row of rows) {
          if (row.max_ts) {
            const d = new Date(row.max_ts)
            if (!isNaN(d.getTime()) && (!newestScannedAt || d > newestScannedAt)) {
              newestScannedAt = d
            }
          }
        }
      }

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
            max(timestamp) as max_ts,
            count() as occurrences
          FROM diagnostic_events
          WHERE (event_type = 'error' OR event_type = 'network_error' OR http_status >= 400 OR error_message != '')
            AND ({useSince: UInt8} = 0 OR timestamp > {since: DateTime64(3)})
          GROUP BY tenant_id, err_key
          HAVING occurrences >= 3
        `,
        query_params: { useSince, since },
        format: 'JSONEachRow',
      })
      const errorGroups = await errorGroupsRes.json()
      trackMax(errorGroups)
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
          SELECT tenant_id, url, session_id, memory_mb, max(timestamp) as max_ts, count() as occurrences
          FROM diagnostic_events
          WHERE event_type = 'memory_leak_warning'
            AND ({useSince: UInt8} = 0 OR timestamp > {since: DateTime64(3)})
          GROUP BY tenant_id, url, session_id, memory_mb
        `,
        query_params: { useSince, since },
        format: 'JSONEachRow',
      })
      const memLeaks = await memLeaksRes.json()
      trackMax(memLeaks)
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
          SELECT tenant_id, url, session_id, duration_ms, max(timestamp) as max_ts, count() as occurrences
          FROM diagnostic_events
          WHERE event_type = 'ui_freeze' AND duration_ms >= 1000
            AND ({useSince: UInt8} = 0 OR timestamp > {since: DateTime64(3)})
          GROUP BY tenant_id, url, session_id, duration_ms
        `,
        query_params: { useSince, since },
        format: 'JSONEachRow',
      })
      const freezes = await freezesRes.json()
      trackMax(freezes)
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

      // Advance the watermark so the next run only sees newer events
      await IssuesService.setDetectorWatermark(newestScannedAt || new Date())
    } catch (err: any) {
      console.warn('syncHistoricalIssues warning:', err.message || err)
    }
  }
}
