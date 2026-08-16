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
  /** C8: detector watermark for the group — used to skip already-scanned increments. */
  detectorMaxTs?: string | Date
}

const DETECTOR_KEY = 'historical_issue_scan'
const MIN_RUN_INTERVAL_MS = 5 * 60 * 1000 // don't scan more often than this
// C8: overlap + per-ticket watermark prevent backdated-event skips and double-counting.
const SCAN_OVERLAP_MS = 60 * 1000
// P2: bound the very first backfill (no watermark) to the last 30 days.
const FIRST_RUN_WINDOW_DAYS = 30
// P2: cap the number of groups a single detector pass creates.
const MAX_SCAN_GROUPS = 5000
// P5: bounded concurrency for per-group issue upserts. Kept at/below the MySQL
// pool's connectionLimit (10) so batched GET_LOCK sections never queue long.
const UPSERT_BATCH_SIZE = 10
let detectorRunning = false

/**
 * P5: run `fn` over `items` in bounded concurrent batches instead of one
 * sequential await per item (a large batch was N MySQL round-trips).
 */
export async function runInBatches<T>(items: T[], size: number, fn: (item: T) => Promise<unknown>) {
  for (let i = 0; i < items.length; i += size) {
    const batch = items.slice(i, i + size)
    await Promise.all(batch.map(fn))
  }
}

/**
 * C13: single source of truth for "is this event critical" across both detector paths.
 */
export function isCriticalEvent(httpStatus: number | string, errorMessage?: string): boolean {
  if (Number(httpStatus) === 500) return true
  const msg = errorMessage || ''
  return msg.includes('TypeError') || msg.includes('Uncaught')
}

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

      // Summary metrics (C10: respect the same status/severity/search constraints)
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

      if (status && status !== 'ALL') {
        statsConditions.push('status = ?')
        statsParams.push(status)
      }

      if (severity && severity !== 'ALL') {
        statsConditions.push('severity = ?')
        statsParams.push(severity)
      }

      if (search && search.trim()) {
        const q = `%${search.trim().toLowerCase()}%`
        statsConditions.push('(LOWER(ticket_key) LIKE ? OR LOWER(title) LIKE ? OR LOWER(route_url) LIKE ? OR LOWER(description) LIKE ?)')
        statsParams.push(q, q, q, q)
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
   * C11: minimal projection for ownership checks (no internal columns).
   */
  static async getIssueOwnership(id: number) {
    const [rows]: any = await pool.query(
      'SELECT id, assigned_to FROM issue_tickets WHERE id = ? LIMIT 1',
      [id]
    )
    return rows[0] || null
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
      // C12: GET_LOCK can fail (timeout/other); never proceed without the lock.
      const [lockRes]: any = await conn.query('SELECT GET_LOCK(?, 10)', [lockName])
      const lockAcquired = Number(lockRes?.[0]?.GET_LOCK) === 1
      if (!lockAcquired) {
        throw new Error('Could not acquire issue upsert lock (GET_LOCK failed)')
      }
      try {
        // Check if an existing unresolved issue exists for this tenant & error_key
        const [existing]: any = await conn.query(
          `SELECT id, occurrence_count, last_scanned_ts FROM issue_tickets 
           WHERE tenant_id = ? AND error_key = ? AND status IN ('OPEN', 'IN_PROGRESS', 'PENDING')
           LIMIT 1`,
          [tenant, errKey]
        )

        if (existing && existing.length > 0) {
          const ticketId = existing[0].id
          const maxTs = input.detectorMaxTs

          // C8: skip incrementing if this detector pass already covered this group.
          if (maxTs && existing[0].last_scanned_ts) {
            const scanned = new Date(existing[0].last_scanned_ts).getTime()
            const groupTs = new Date(maxTs).getTime()
            if (!isNaN(scanned) && !isNaN(groupTs) && scanned >= groupTs) {
              return { action: 'SKIPPED', ticketId, occurrence_count: existing[0].occurrence_count || 1 }
            }
          }

          const newCount = (existing[0].occurrence_count || 1) + (input.occurrence_count || 1)
          const scanColumn = maxTs ? ', last_scanned_ts = GREATEST(COALESCE(last_scanned_ts, \'1970-01-01\'), ?)' : ''
          const scanValue = maxTs ? new Date(maxTs).toISOString().replace('T', ' ').replace('Z', '') : null
          await conn.query(
            `UPDATE issue_tickets 
             SET occurrence_count = ?, last_occurred_at = NOW(), session_id = COALESCE(?, session_id)${scanColumn}
             WHERE id = ?`,
            scanValue === null ? [newCount, input.session_id || null, ticketId] : [newCount, input.session_id || null, scanValue, ticketId]
          )
          return { action: 'INCREMENTED', ticketId, occurrence_count: newCount }
        }

        // Insert with a throwaway unique key, then derive the human-readable
        // key from the auto-increment id (no MAX(id) races, no gaps after deletes).
        const tempKey = `TMP-${crypto.randomUUID()}`
        const truncatedTitle = (input.title || 'Untitled Issue').substring(0, 250)
        const maxTs = input.detectorMaxTs
        const scanValue = maxTs ? new Date(maxTs).toISOString().replace('T', ' ').replace('Z', '') : null

        const [res]: any = await conn.query(
          `INSERT INTO issue_tickets 
            (ticket_key, title, description, tenant_id, route_url, error_key, event_type, severity, status, assigned_to, created_by, occurrence_count, session_id, last_scanned_ts)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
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
            scanValue,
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

      // P5: bounded concurrent batches (upserts hold a GET_LOCK per
      // tenant+error_key, so parallel groups can't create duplicate tickets).
      const memLeakInputs: IssueTicketInput[] = Array.from(memLeakGroups.values(), (g) => ({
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
      }))
      await runInBatches(memLeakInputs, UPSERT_BATCH_SIZE, (input) =>
        IssuesService.createOrIncrementIssue(input)
      )

      const freezeInputs: IssueTicketInput[] = Array.from(freezeGroups.values(), (g) => ({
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
      }))
      await runInBatches(freezeInputs, UPSERT_BATCH_SIZE, (input) =>
        IssuesService.createOrIncrementIssue(input)
      )

      // 2. Errors — C7: count per-key from the CURRENT batch only (no 24h window,
      //    no cross-sync accumulation), so occurrence counts can never inflate.
      const errorRows = rows.filter(
        (r) => r.event_type === 'error' || r.event_type === 'network_error' || Number(r.http_status) >= 400 || r.error_message
      )
      if (errorRows.length === 0) return

      const errorGroups = new Map<string, any>()
      for (const row of errorRows) {
        const key = row.error_message || row.url || 'unknown_error'
        const gkey = `${row.tenant_id}|${key}`
        const existing = errorGroups.get(gkey)
        if (existing) {
          existing.count += 1
        } else {
          errorGroups.set(gkey, {
            tenant: row.tenant_id,
            errKey: key,
            url: row.url,
            message: row.error_message || '',
            stack: row.error_stack || '',
            type: row.event_type || 'error',
            status: Number(row.http_status) || 0,
            sessionId: row.session_id,
            count: 1,
          })
        }
      }

      // P5: bounded concurrent batches (GET_LOCK per tenant+error_key intact).
      const errorInputs: IssueTicketInput[] = []
      for (const g of errorGroups.values()) {
        if (g.count < 3) continue // keep the original noise threshold (>= 3)
        const isCritical = isCriticalEvent(g.status, g.message)
        errorInputs.push({
          title: g.message || `HTTP ${g.status || 500} Network Failure`,
          description: g.stack || `Repeated failure detected on route: ${g.url}`,
          tenant_id: g.tenant,
          route_url: g.url,
          error_key: g.errKey,
          event_type: g.type,
          severity: isCritical ? 'CRITICAL' : 'HIGH',
          created_by: 'AUTOMATED_DETECTOR',
          session_id: g.sessionId,
          occurrence_count: g.count,
        })
      }
      await runInBatches(errorInputs, UPSERT_BATCH_SIZE, (input) =>
        IssuesService.createOrIncrementIssue(input)
      )
    } catch (err: any) {
      console.warn('Auto issue evaluation warning:', err.message || err)
    }
  }

  /**
   * Scans ClickHouse for errors (>= 3 occurrences), memory leaks, and severe
   * UI freezes to automatically generate issue tickets.
   *
   * Incremental with overlap: scans `timestamp >= since - SCAN_OVERLAP_MS`, and
   * every ticket records `last_scanned_ts` so overlapping/backdated events are
   * counted exactly once (C8). The watermark advances only past groups that were
   * processed successfully — a failure stops the pass and is re-scanned next run.
   * The first run (no watermark) is bounded to the last FIRST_RUN_WINDOW_DAYS (P2).
   */
  static async syncHistoricalIssues() {
    try {
      const watermark = await IssuesService.getDetectorWatermark()
      const sinceDate = watermark
        ? new Date(watermark.getTime() - SCAN_OVERLAP_MS)
        : new Date(Date.now() - FIRST_RUN_WINDOW_DAYS * 24 * 60 * 60 * 1000)
      const since = sinceDate.toISOString().replace('T', ' ').replace('Z', '.000')

      // Unified, time-ordered list of groups to process (all three detectors).
      const groups: Array<{
        maxTs: Date
        process: () => Promise<unknown>
      }> = []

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
            AND timestamp >= {since: DateTime64(3)}
          GROUP BY tenant_id, err_key
          HAVING occurrences >= 3
          LIMIT {maxGroups: UInt32}
        `,
        query_params: { since, maxGroups: MAX_SCAN_GROUPS },
        format: 'JSONEachRow',
      })
      const errorGroups = await errorGroupsRes.json()
      for (const row of errorGroups) {
        const maxTs = new Date(row.max_ts)
        groups.push({
          maxTs,
          process: () =>
            IssuesService.createOrIncrementIssue({
              title: row.err_msg || `HTTP ${row.h_status || 500} Failure on ${row.target_url}`,
              description: row.err_stack || `Repeated failure detected (${row.occurrences}x) on route: ${row.target_url}`,
              tenant_id: row.tenant_id,
              route_url: row.target_url,
              error_key: row.err_key,
              event_type: row.ev_type || 'error',
              severity: isCriticalEvent(row.h_status, row.err_msg) ? 'CRITICAL' : 'HIGH',
              created_by: 'AUTOMATED_DETECTOR',
              session_id: row.sess_id,
              occurrence_count: Number(row.occurrences) || 1,
              detectorMaxTs: maxTs,
            }),
        })
      }

      // 2. All Memory Leak Warnings in ClickHouse
      const memLeaksRes: any = await clickhouse.query({
        query: `
          SELECT tenant_id, url, session_id, memory_mb, max(timestamp) as max_ts, count() as occurrences
          FROM diagnostic_events
          WHERE event_type = 'memory_leak_warning'
            AND timestamp >= {since: DateTime64(3)}
          GROUP BY tenant_id, url, session_id, memory_mb
          LIMIT {maxGroups: UInt32}
        `,
        query_params: { since, maxGroups: MAX_SCAN_GROUPS },
        format: 'JSONEachRow',
      })
      const memLeaks = await memLeaksRes.json()
      for (const row of memLeaks) {
        const maxTs = new Date(row.max_ts)
        groups.push({
          maxTs,
          process: () =>
            IssuesService.createOrIncrementIssue({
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
              detectorMaxTs: maxTs,
            }),
        })
      }

      // 3. Severe UI Freezes (>= 1000ms)
      const freezesRes: any = await clickhouse.query({
        query: `
          SELECT tenant_id, url, session_id, duration_ms, max(timestamp) as max_ts, count() as occurrences
          FROM diagnostic_events
          WHERE event_type = 'ui_freeze' AND duration_ms >= 1000
            AND timestamp >= {since: DateTime64(3)}
          GROUP BY tenant_id, url, session_id, duration_ms
          LIMIT {maxGroups: UInt32}
        `,
        query_params: { since, maxGroups: MAX_SCAN_GROUPS },
        format: 'JSONEachRow',
      })
      const freezes = await freezesRes.json()
      for (const row of freezes) {
        const maxTs = new Date(row.max_ts)
        groups.push({
          maxTs,
          process: () =>
            IssuesService.createOrIncrementIssue({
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
              detectorMaxTs: maxTs,
            }),
        })
      }

      // C8: process in timestamp order and only advance the watermark past groups
      // that succeeded; on the first failure, stop (the rest re-scans next run).
      // P5: run each bounded chunk concurrently while preserving that ordering —
      // a failure never advances the watermark past the first failing group.
      groups.sort((a, b) => a.maxTs.getTime() - b.maxTs.getTime())
      let lastSuccessfulMax: Date | null = null
      for (let i = 0; i < groups.length; i += UPSERT_BATCH_SIZE) {
        const chunk = groups.slice(i, i + UPSERT_BATCH_SIZE)
        const results = await Promise.allSettled(chunk.map((group) => group.process()))

        let firstFailureTs: number | null = null
        for (let j = 0; j < results.length; j++) {
          const group = chunk[j]
          const result = results[j]
          if (!group || !result) continue
          if (result.status === 'rejected') {
            const ts = group.maxTs.getTime()
            if (firstFailureTs === null || ts < firstFailureTs) firstFailureTs = ts
            console.warn(
              `[detector] group failed at ${group.maxTs.toISOString()}; stopping pass:`,
              result.reason instanceof Error ? result.reason.message : result.reason
            )
          }
        }

        if (firstFailureTs !== null) {
          for (let j = 0; j < results.length; j++) {
            const group = chunk[j]
            const result = results[j]
            if (!group || !result) continue
            if (result.status === 'fulfilled' && group.maxTs.getTime() <= firstFailureTs) {
              if (!lastSuccessfulMax || group.maxTs > lastSuccessfulMax) {
                lastSuccessfulMax = group.maxTs
              }
            }
          }
          break
        }

        for (let j = 0; j < results.length; j++) {
          const group = chunk[j]
          if (!group) continue
          if (!lastSuccessfulMax || group.maxTs > lastSuccessfulMax) {
            lastSuccessfulMax = group.maxTs
          }
        }
      }

      await IssuesService.setDetectorWatermark(lastSuccessfulMax || sinceDate)
    } catch (err: any) {
      console.warn('syncHistoricalIssues warning:', err.message || err)
    }
  }
}
