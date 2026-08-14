import { useState, useEffect, useMemo, useRef } from 'preact/hooks'
import { AppShell } from '../components/AppShell'
import { SearchInput } from '../components/SearchInput'
import { TimeRangeSelector, type TimeRange } from '../components/TimeRangeSelector'
import { StatusBadge } from '../components/StatusBadge'
import { CodeBlock } from '../components/CodeBlock'
import { LoadingState, EmptyState } from '../components/States'
import { apiRequest } from '../api/client'
import { AlertTriangle, X, Play, Eye, Tag } from 'lucide-preact'

import { formatIST } from '../utils/date'
import { ErrorOccurrencesModal } from '../components/ErrorOccurrencesModal'
import { CreateIssueModal } from '../components/CreateIssueModal'
import { useAuth } from '../hooks/useAuth'
import { Link } from 'wouter'

export function CrashCenter() {
  const { hasPermission } = useAuth()
  const [errors, setErrors] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const fetchSeqRef = useRef(0)

  // Filter controls
  const [search, setSearch] = useState('')
  const [timeRange, setTimeRange] = useState<TimeRange>('24h')
  const [severityFilter, setSeverityFilter] = useState('ALL')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [envFilter, setEnvFilter] = useState('ALL')

  // Selected Crash Detail & Occurrences Modal
  const [selectedCrash, setSelectedCrash] = useState<any | null>(null)
  const [occurrenceTarget, setOccurrenceTarget] = useState<{ errorMessage?: string; url?: string; tenantId?: string } | null>(null)
  const [createTicketData, setCreateTicketData] = useState<any | null>(null)

  const fetchErrors = () => {
    // C14: only the latest request may write state.
    const seq = ++fetchSeqRef.current
    setLoading(true)
    apiRequest<any[]>('/reports/errors')
      .then((data) => { if (seq === fetchSeqRef.current) setErrors(data || []) })
      .catch((err) => { if (seq === fetchSeqRef.current) console.error('Failed to load crash feed', err) })
      .finally(() => { if (seq === fetchSeqRef.current) setLoading(false) })
  }

  useEffect(() => {
    fetchErrors()
  }, [timeRange])

  const displayErrors = errors

  // P9: rebuild the occurrence map only when the source list changes.
  const occurrenceMap: Record<string, number> = useMemo(() => {
    const map: Record<string, number> = {}
    errors.forEach((e) => {
      const key = e.error_message || e.url || 'unknown_error'
      map[key] = (map[key] || 0) + 1
    })
    return map
  }, [errors])

  const filteredErrors = displayErrors.filter((e) => {
    const matchesSearch = e.error_message.toLowerCase().includes(search.toLowerCase()) || e.tenant_id.toLowerCase().includes(search.toLowerCase()) || (e.url || '').toLowerCase().includes(search.toLowerCase())
    const matchesSeverity = severityFilter === 'ALL' || e.severity === severityFilter
    const matchesStatus = statusFilter === 'ALL' || e.status === statusFilter
    const matchesEnv = envFilter === 'ALL' || (e.env || 'production').toUpperCase() === envFilter
    return matchesSearch && matchesSeverity && matchesStatus && matchesEnv
  })

  return (
    <AppShell currentPath="/crash-center" onRefresh={fetchErrors}>
      {/* Sticky Control Bar */}
      <div class="sticky top-0 z-30 bg-[#10131a] pb-3 pt-1 mb-4 border-b border-[#1e293b]">
        <div class="bg-[#1d2027] border border-[#1e293b] rounded p-3 flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 shadow-lg">
          <div class="flex flex-wrap items-center gap-2">
            <SearchInput value={search} onInput={setSearch} placeholder="Search crashes, errors, routes..." />

            <select
              value={severityFilter}
              onChange={(e: any) => setSeverityFilter(e.target.value)}
              class="bg-[#090d16] border border-[#334155] rounded text-slate-300 font-mono text-xs py-1.5 px-2 focus:outline-none"
            >
              <option value="ALL">Severity: All</option>
              <option value="CRITICAL">Critical</option>
              <option value="WARNING">Warning</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e: any) => setStatusFilter(e.target.value)}
              class="bg-[#090d16] border border-[#334155] rounded text-slate-300 font-mono text-xs py-1.5 px-2 focus:outline-none"
            >
              <option value="ALL">Status: All</option>
              <option value="NEW">New</option>
              <option value="INVESTIGATING">Investigating</option>
              <option value="RESOLVED">Resolved</option>
            </select>

            <select
              value={envFilter}
              onChange={(e: any) => setEnvFilter(e.target.value)}
              class="bg-[#090d16] border border-[#334155] rounded text-slate-300 font-mono text-xs py-1.5 px-2 focus:outline-none"
            >
              <option value="ALL">Env: All</option>
              <option value="PRODUCTION">Production</option>
              <option value="STAGING">Staging</option>
            </select>
          </div>

          <TimeRangeSelector value={timeRange} onChange={setTimeRange} />
        </div>
      </div>

      {/* Main Crash Feed Table */}
      <div class="bg-[#1d2027] border border-[#1e293b] rounded overflow-hidden">
        {loading ? (
          <LoadingState message="Fetching JavaScript crash streams..." />
        ) : filteredErrors.length === 0 ? (
          <EmptyState message="No crashes found for the selected filters." description="All ERP client instances are running without unhandled exceptions." />
        ) : (
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs border-collapse">
              <thead>
                <tr class="bg-[#090d16] border-b border-[#1e293b] text-slate-400 font-mono text-[11px] uppercase">
                  <th class="p-3 text-center w-24">Action</th>
                  <th class="p-3">Severity</th>
                  <th class="p-3">Error Exception & Occurrences</th>
                  <th class="p-3">Client ERP</th>
                  <th class="p-3">Env</th>
                  <th class="p-3">Timestamp</th>
                  <th class="p-3">Status</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-[#1e293b] font-sans">
                {filteredErrors.map((err) => {
                  const key = err.error_message || err.url || 'unknown_error'
                  const count = err.total_occurrences || occurrenceMap[key] || 1

                  return (
                    <tr
                      key={err.id || err.session_id}
                      class={`transition-colors ${
                        selectedCrash?.session_id === err.session_id ? 'bg-[#1e293b]' : 'hover:bg-[#1e293b]/40'
                      }`}
                    >
                      {/* Action Column Placed Front & Center (Column 1) */}
                      <td class="p-3 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setSelectedCrash(err)}
                          class="bg-[#3b82f6] hover:bg-blue-600 text-white border border-blue-500/50 px-2.5 py-1 rounded text-[11px] font-mono inline-flex items-center gap-1 font-semibold transition-colors shadow"
                        >
                          <Eye class="w-3 h-3" /> Inspect
                        </button>
                      </td>
                      <td class="p-3 whitespace-nowrap">
                        <StatusBadge status={err.severity || 'CRITICAL'} />
                      </td>
                      <td class="p-3 max-w-md">
                        <div class="flex items-center gap-2 mb-0.5">
                          <span class="font-mono text-red-400 font-bold truncate">{err.event_type || 'Error'}</span>
                          <button
                            type="button"
                            onClick={() => setOccurrenceTarget({ errorMessage: err.error_message, url: err.url, tenantId: err.tenant_id })}
                            class="bg-red-950/90 hover:bg-red-900 text-red-200 border border-red-800 text-[10px] px-2 py-0.5 rounded font-mono font-bold transition-colors inline-flex items-center gap-1 shrink-0 shadow cursor-pointer"
                            title="Click to view full per-day occurrence history & details"
                          >
                            🔴 {count} {count === 1 ? 'Occurrence' : 'Occurrences'}
                          </button>
                        </div>
                        <div class="text-slate-300 font-medium truncate">{err.error_message}</div>
                      </td>
                      <td class="p-3 font-mono text-slate-300 whitespace-nowrap">{err.tenant_id}</td>
                      <td class="p-3 font-mono text-slate-400 uppercase text-[11px] whitespace-nowrap">{err.env || 'prod'}</td>
                      <td class="p-3 font-mono text-slate-300 text-[11px] whitespace-nowrap">
                        {formatIST(err.timestamp)}
                      </td>
                      <td class="p-3 whitespace-nowrap">
                        <StatusBadge status={err.status || 'NEW'} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Crash Details Panel Drawer */}
      {selectedCrash && (
        <div class="fixed inset-y-0 right-0 w-full max-w-xl bg-[#1d2027] border-l border-[#1e293b] shadow-2xl z-50 flex flex-col">
          <div class="p-4 border-b border-[#1e293b] bg-[#090d16] flex items-center justify-between">
            <div class="flex items-center gap-2">
              <AlertTriangle class="w-4 h-4 text-red-400" />
              <span class="font-mono text-xs font-bold text-white uppercase">Crash Details & Diagnostics</span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedCrash(null)}
              class="text-slate-400 hover:text-white p-1 rounded hover:bg-[#1e293b]"
            >
              <X class="w-4 h-4" />
            </button>
          </div>

          <div class="p-6 overflow-y-auto flex-1 space-y-4 text-xs">
            <div class="bg-red-950/40 border border-red-800/80 p-4 rounded text-red-200 font-mono space-y-1">
              <div class="flex items-center justify-between">
                <span class="text-red-400 font-bold uppercase text-[11px]">Exception Message:</span>
                <button
                  type="button"
                  onClick={() => setOccurrenceTarget({ errorMessage: selectedCrash.error_message, url: selectedCrash.url, tenantId: selectedCrash.tenant_id })}
                  class="bg-red-900 hover:bg-red-800 text-white text-[10px] px-2.5 py-1 rounded font-bold transition-colors inline-flex items-center gap-1 shadow cursor-pointer"
                >
                  🔴 {occurrenceMap[selectedCrash.error_message || selectedCrash.url] || 1} Total Occurrences
                </button>
              </div>
              <p class="text-sm font-semibold">{selectedCrash.error_message}</p>
            </div>

            <div class="grid grid-cols-2 gap-3 bg-[#090d16] p-3 rounded border border-[#1e293b] font-mono text-[11px]">
              <div><span class="text-slate-500">Tenant:</span> <span class="text-white font-bold">{selectedCrash.tenant_id}</span></div>
              <div><span class="text-slate-500">Timestamp (IST):</span> <span class="text-slate-200">{formatIST(selectedCrash.timestamp)}</span></div>
              <div><span class="text-slate-500">Route / URL:</span> <span class="text-slate-300 truncate block" title={selectedCrash.url}>{selectedCrash.url}</span></div>
              <div><span class="text-slate-500">Browser:</span> <span class="text-slate-300">{selectedCrash.browser || 'Chrome'}</span></div>
            </div>

            {selectedCrash.error_stack && (
              <div>
                <label class="block font-mono text-[11px] uppercase text-slate-400 mb-1">Stack Trace</label>
                <CodeBlock code={selectedCrash.error_stack} title="V8 Engine Stack Trace" />
              </div>
            )}

            <div class="pt-4 flex items-center justify-between border-t border-[#1e293b]">
              {hasPermission('create_ticket') ? (
                <button
                  type="button"
                  onClick={() => setCreateTicketData({
                    title: selectedCrash.error_message || selectedCrash.url,
                    description: selectedCrash.error_stack || selectedCrash.url,
                    tenant_id: selectedCrash.tenant_id,
                    route_url: selectedCrash.url,
                    event_type: 'error',
                    session_id: selectedCrash.session_id,
                  })}
                  class="bg-purple-950 hover:bg-purple-900 text-purple-200 border border-purple-700 px-3 py-1.5 rounded font-mono text-xs font-bold transition-colors inline-flex items-center gap-1.5 shadow"
                >
                  <Tag class="w-3.5 h-3.5" /> + Create Ticket
                </button>
              ) : <div />}

              {hasPermission('view_session_replay') && (
                <Link
                  href={`/session-replay?sessionId=${selectedCrash.session_id}`}
                  class="bg-[#3b82f6] hover:bg-blue-600 text-white px-3 py-1.5 rounded text-xs font-mono font-semibold transition-colors inline-flex items-center gap-1.5 shadow"
                >
                  <Play class="w-3.5 h-3.5 fill-current" /> Launch Session Replay
                </Link>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Error Occurrence Breakdown Modal */}
      <ErrorOccurrencesModal
        isOpen={Boolean(occurrenceTarget)}
        onClose={() => setOccurrenceTarget(null)}
        errorMessage={occurrenceTarget?.errorMessage}
        url={occurrenceTarget?.url}
        tenantId={occurrenceTarget?.tenantId}
      />

      {/* Manual Ticket Creation Modal */}
      <CreateIssueModal
        isOpen={Boolean(createTicketData)}
        onClose={() => setCreateTicketData(null)}
        initialData={createTicketData || undefined}
      />
    </AppShell>
  )
}
