import { useState, useEffect, useMemo, useRef } from 'preact/hooks'
import { AppShell } from '../components/AppShell'
import { SearchInput } from '../components/SearchInput'
import { StatusBadge } from '../components/StatusBadge'
import { CodeBlock } from '../components/CodeBlock'
import { LoadingState, EmptyState } from '../components/States'
import { apiRequest } from '../api/client'
import { Database, ChevronRight, ChevronLeft, MousePointer, Navigation, Cpu, AlertTriangle, Wifi, Clock, Eye, Layers, Tag } from 'lucide-preact'

import { formatIST } from '../utils/date'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import { useGlobalFilters } from '../context/FilterContext'
import { ErrorOccurrencesModal } from '../components/ErrorOccurrencesModal'
import { CreateIssueModal } from '../components/CreateIssueModal'
import { useAuth } from '../hooks/useAuth'
import { Link } from 'wouter'

export function DiagnosticLogs() {
  const { hasPermission } = useAuth()
  const [events, setEvents] = useState<any[]>([])
  const [clients, setClients] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  // Modals state
  const [occurrenceTarget, setOccurrenceTarget] = useState<{ errorMessage?: string; url?: string; tenantId?: string } | null>(null)
  const [createTicketData, setCreateTicketData] = useState<any | null>(null)

  // Filters & Pagination
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 400)
  // C5: the global Active Project dropdown drives this page.
  const { activeTenant: tenantFilter, setActiveTenant: setTenantFilter } = useGlobalFilters()
  const [typeFilter, setTypeFilter] = useState('ALL')
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize] = useState(50)
  const [totalCount, setTotalCount] = useState(0)
  const [totalPages, setTotalPages] = useState(1)

  const [expandedIndex, setExpandedIndex] = useState<number | null>(null)
  const fetchSeqRef = useRef(0)

  const fetchDiagnostics = () => {
    // C14: only the latest request may write state.
    const seq = ++fetchSeqRef.current
    setLoading(true)
    let url = `/reports/diagnostics?page=${currentPage}&limit=${pageSize}`
    if (tenantFilter !== 'ALL') {
      url += `&tenantId=${encodeURIComponent(tenantFilter)}`
    }
    if (typeFilter !== 'ALL') {
      url += `&eventType=${encodeURIComponent(typeFilter)}`
    }
    if (debouncedSearch.trim().length >= 2) {
      url += `&search=${encodeURIComponent(debouncedSearch.trim())}`
    }

    Promise.all([
      apiRequest<any>(url),
      apiRequest<any[]>('/clients'),
    ])
      .then(([res, clientList]) => {
        if (seq !== fetchSeqRef.current) return
        if (Array.isArray(res)) {
          setEvents(res)
          setTotalCount(res.length)
          setTotalPages(Math.ceil(res.length / pageSize) || 1)
        } else {
          setEvents(res.events || [])
          setTotalCount(res.totalCount || 0)
          setTotalPages(res.totalPages || 1)
        }
        setClients(clientList || [])
      })
      .catch((err) => { if (seq === fetchSeqRef.current) console.error('Failed to load diagnostic stream', err) })
      .finally(() => { if (seq === fetchSeqRef.current) setLoading(false) })
  }

  useEffect(() => {
    fetchDiagnostics()
  }, [tenantFilter, typeFilter, debouncedSearch, currentPage, pageSize])

  // Server-side search: the API applies the query on the full dataset, so the
  // current page is already filtered — no client-side re-filtering (which would
  // break pagination counts).
  const filteredEvents = events

  const getEventIcon = (type: string) => {
    switch (type) {
      case 'error': return <AlertTriangle class="w-3.5 h-3.5 text-red-400" />
      case 'ui_freeze': return <Cpu class="w-3.5 h-3.5 text-amber-400" />
      case 'click': return <MousePointer class="w-3.5 h-3.5 text-blue-400" />
      case 'navigation': return <Navigation class="w-3.5 h-3.5 text-slate-300" />
      case 'network_error': return <Wifi class="w-3.5 h-3.5 text-red-400" />
      case 'network_slow': return <Wifi class="w-3.5 h-3.5 text-amber-400" />
      case 'memory_sample': return <Cpu class="w-3.5 h-3.5 text-purple-400" />
      case 'memory_leak_warning': return <Cpu class="w-3.5 h-3.5 text-purple-400" />
      default: return <Clock class="w-3.5 h-3.5 text-slate-400" />
    }
  }

  const parseJsonSafe = (str: string) => {
    if (!str) return null
    try {
      return JSON.parse(str)
    } catch {
      return null
    }
  }

  // P9: rebuild the occurrence map only when the events list changes.
  const occurrenceMap: Record<string, number> = useMemo(() => {
    const map: Record<string, number> = {}
    events.forEach((e) => {
      if (e.event_type === 'error' || e.event_type === 'network_error' || e.event_type === 'memory_leak_warning' || e.http_status >= 400 || e.error_message) {
        const key = e.error_message || e.url || 'unknown_error'
        map[key] = (map[key] || 0) + 1
      }
    })
    return map
  }, [events])

  return (
    <AppShell currentPath="/diagnostics" onRefresh={fetchDiagnostics}>
      {/* Sticky Filter & Action Bar */}
      <div class="sticky top-0 z-30 bg-[#10131a] pb-3 pt-1 mb-4 border-b border-[#1e293b]">
        <div class="bg-[#1d2027] border border-[#1e293b] rounded p-3 flex flex-wrap items-center justify-between gap-3 shadow-lg">
          <div class="flex flex-wrap items-center gap-2">
            <SearchInput
              value={search}
              onInput={(val) => {
                setSearch(val)
                setCurrentPage(1)
              }}
              placeholder="Search route, URL, error, tenant..."
            />

            {/* Tenant Filter */}
            <select
              value={tenantFilter}
              onChange={(e: any) => {
                setTenantFilter(e.target.value)
                setCurrentPage(1)
              }}
              class="bg-[#090d16] border border-[#334155] rounded text-slate-300 font-mono text-xs py-1.5 px-2.5 focus:outline-none"
            >
              <option value="ALL">Tenant: All Tenants</option>
              {clients.map((c) => (
                <option key={c.id} value={c.tenant_id}>
                  {c.name} ({c.tenant_id})
                </option>
              ))}
            </select>

            {/* Log Type Filter */}
            <select
              value={typeFilter}
              onChange={(e: any) => {
                setTypeFilter(e.target.value)
                setCurrentPage(1)
              }}
              class="bg-[#090d16] border border-[#334155] rounded text-slate-300 font-mono text-xs py-1.5 px-2.5 focus:outline-none"
            >
              <option value="ALL">Log Type: All Types</option>
              <option value="click">click</option>
              <option value="ui_freeze">ui_freeze</option>
              <option value="navigation">navigation</option>
              <option value="error">error</option>
              <option value="network_slow">network_slow</option>
              <option value="network_error">network_error</option>
              <option value="memory_sample">memory_sample</option>
              <option value="memory_leak_warning">memory_leak_warning</option>
            </select>
          </div>

          {/* Pagination & Refresh Actions */}
          <div class="flex items-center gap-3">
            <div class="text-xs font-mono text-slate-400">
              Page <strong class="text-white">{currentPage}</strong> of{' '}
              <strong class="text-white">{totalPages}</strong> ({totalCount} Events)
            </div>

            <div class="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                disabled={currentPage <= 1 || loading}
                class="p-1.5 bg-[#090d16] border border-[#334155] rounded text-slate-300 hover:bg-[#1e293b] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                title="Previous Page"
              >
                <ChevronLeft class="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                disabled={currentPage >= totalPages || loading}
                class="p-1.5 bg-[#090d16] border border-[#334155] rounded text-slate-300 hover:bg-[#1e293b] disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                title="Next Page"
              >
                <ChevronRight class="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Main Diagnostic Telemetry Data Table */}
      <div class="bg-[#1d2027] border border-[#1e293b] rounded overflow-hidden">
        {loading ? (
          <LoadingState message="Fetching live client diagnostic telemetry stream..." />
        ) : filteredEvents.length === 0 ? (
          <EmptyState
            message="No diagnostic logs match your filter criteria."
            description="Telemetry logs stream continuously from connected ERP client instances."
          />
        ) : (
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs border-collapse">
              <thead>
                <tr class="bg-[#090d16] border-b border-[#1e293b] text-slate-400 font-mono text-[11px] uppercase">
                  <th class="p-3 text-center w-24 whitespace-nowrap">Action</th>
                  <th class="p-3">Timestamp (IST)</th>
                  <th class="p-3">Log Type</th>
                  <th class="p-3">Tenant ID</th>
                  <th class="p-3">Route / Element / API Details & Occurrences</th>
                  <th class="p-3">Session ID</th>
                  <th class="p-3">Sync Trigger</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-[#1e293b] font-sans">
                {filteredEvents.map((item, idx) => {
                  const isExpanded = expandedIndex === idx
                  const formattedTime = formatIST(item.timestamp)

                  // Active component breakdown object
                  const componentsObj = parseJsonSafe(item.active_components)
                  const isNetwork = item.event_type === 'network_slow' || item.event_type === 'network_error'
                  const isErrorEvent = item.event_type === 'error' || item.event_type === 'network_error' || item.http_status >= 400 || Boolean(item.error_message)
                  const isMemLeak = item.event_type === 'memory_leak_warning'
                  const errKey = item.error_message || item.url || 'unknown_error'
                  const occCount = item.total_occurrences || occurrenceMap[errKey] || 1

                  return (
                    <tr
                      key={idx}
                      class={`transition-colors ${
                        isErrorEvent
                          ? 'bg-red-950/25 border-l-4 border-l-red-500 hover:bg-red-950/40 text-red-200'
                          : isMemLeak
                            ? 'bg-purple-950/40 border-l-4 border-l-purple-500 hover:bg-purple-950/60 text-purple-200 shadow-md shadow-purple-950/30'
                            : 'hover:bg-[#1e293b]/40'
                      }`}
                    >
                      <td class="p-3 text-center whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => setExpandedIndex(isExpanded ? null : idx)}
                          class="bg-[#3b82f6] hover:bg-blue-600 text-white border border-blue-500/50 px-2.5 py-1 rounded text-[11px] font-mono inline-flex items-center gap-1 font-semibold transition-colors shadow"
                        >
                          <Eye class="w-3 h-3" />
                          {isExpanded ? 'Hide' : 'Inspect'}
                        </button>
                      </td>
                      <td class="p-3 font-mono text-[#3b82f6] whitespace-nowrap">{formattedTime}</td>
                      <td class="p-3 font-mono whitespace-nowrap">
                        <div class="flex items-center gap-1.5">
                          {getEventIcon(item.event_type)}
                          <StatusBadge status={item.event_type} />
                        </div>
                      </td>
                      <td class="p-3 font-mono text-white font-semibold whitespace-nowrap">{item.tenant_id}</td>

                      <td class="p-3 font-mono text-slate-300 max-w-md truncate">
                        {isMemLeak ? (
                          <div class="flex items-center gap-1.5 truncate">
                            <span class="bg-purple-950/90 text-purple-200 border border-purple-600/80 text-[10px] px-1.5 py-0.5 rounded font-mono font-bold shrink-0">
                              ⚠️ MEMORY LEAK ({item.memory_mb || 0} MB)
                            </span>
                            <span class="text-purple-200 font-mono truncate" title={item.url}>{item.url}</span>
                            <button
                              type="button"
                              onClick={() => setOccurrenceTarget({ errorMessage: `Memory Leak Warning: ${item.url}`, url: item.url, tenantId: item.tenant_id })}
                              class="bg-purple-950/90 hover:bg-purple-900 text-purple-200 border border-purple-600 text-[10px] px-1.5 py-0.5 rounded font-mono font-bold transition-colors inline-flex items-center gap-1 shrink-0 shadow cursor-pointer ml-1"
                              title="Click to view full per-day occurrence history & details"
                            >
                              🟣 {occCount}x
                            </button>
                          </div>
                        ) : isNetwork ? (
                          <div class="flex items-center gap-1.5 truncate">
                            <span
                              class={`text-[10px] px-1.5 py-0.5 rounded font-bold uppercase ${
                                item.event_type === 'network_error' || item.http_status >= 400
                                  ? 'bg-red-950/90 text-red-300 border border-red-800/80'
                                  : 'bg-emerald-950/80 text-emerald-400 border border-emerald-800/50'
                              }`}
                            >
                              {item.http_method || 'API'}
                            </span>
                            {item.duration_ms > 0 && (
                              <span class="text-amber-400 font-bold text-[11px]">
                                {item.duration_ms}ms
                              </span>
                            )}
                            <span
                              class={`truncate ${isErrorEvent ? 'text-red-200 font-semibold' : 'text-slate-300'}`}
                              title={item.url}
                            >
                              {item.url}
                            </span>
                            {isErrorEvent && (
                              <button
                                type="button"
                                onClick={() => setOccurrenceTarget({ errorMessage: item.error_message || item.url, url: item.url, tenantId: item.tenant_id })}
                                class="bg-red-950/90 hover:bg-red-900 text-red-200 border border-red-800 text-[10px] px-1.5 py-0.5 rounded font-mono font-bold transition-colors inline-flex items-center gap-1 shrink-0 shadow cursor-pointer ml-1"
                                title="Click to view full per-day occurrence history & details"
                              >
                                🔴 {occCount}x
                              </button>
                            )}
                          </div>
                        ) : item.event_type === 'click' ? (
                          <div class="flex items-center gap-1.5 truncate">
                            <span class="text-blue-400 font-bold">{item.element}</span>
                            {item.text && <span class="text-slate-300">"{item.text}"</span>}
                          </div>
                        ) : item.event_type === 'ui_freeze' ? (
                          <div class="flex items-center gap-1.5 truncate">
                            <span class="text-amber-400 font-bold">{item.duration_ms}ms Lag</span>
                            <span class="text-slate-300 truncate">{item.url}</span>
                          </div>
                        ) : (
                          <div class="flex items-center gap-1.5 truncate">
                            <span class={isErrorEvent ? 'text-red-300 font-semibold truncate' : 'text-slate-200 truncate'}>
                              {item.url || item.error_message || '—'}
                            </span>
                            {isErrorEvent && (
                              <button
                                type="button"
                                onClick={() => setOccurrenceTarget({ errorMessage: item.error_message || item.url, url: item.url, tenantId: item.tenant_id })}
                                class="bg-red-950/90 hover:bg-red-900 text-red-200 border border-red-800 text-[10px] px-1.5 py-0.5 rounded font-mono font-bold transition-colors inline-flex items-center gap-1 shrink-0 shadow cursor-pointer ml-1"
                                title="Click to view full per-day occurrence history & details"
                              >
                                🔴 {occCount}x
                              </button>
                            )}
                            {componentsObj && Object.keys(componentsObj).length > 0 && (
                              <span class="bg-[#090d16] border border-[#3a4a5f]/40 text-[#adc6ff] text-[10px] px-1.5 py-0.5 rounded inline-flex items-center gap-1 shrink-0">
                                <Layers class="w-3 h-3 text-[#3b82f6]" />
                                {Object.keys(componentsObj).length} Components
                              </span>
                            )}
                          </div>
                        )}
                      </td>

                      <td class="p-3 font-mono text-[11px] whitespace-nowrap">
                        {hasPermission('view_session_replay') ? (
                          <Link
                            href={`/session-replay?sessionId=${item.session_id}`}
                            class="text-[#3b82f6] hover:underline font-semibold"
                          >
                            {item.session_id ? item.session_id.split('_').pop() : 'session'}
                          </Link>
                        ) : (
                          <span class="text-slate-500">
                            {item.session_id ? item.session_id.split('_').pop() : 'session'}
                          </span>
                        )}
                      </td>
                      <td class="p-3 font-mono text-slate-400 text-[11px] whitespace-nowrap">
                        <span class="bg-[#090d16] border border-[#1e293b] px-2 py-0.5 rounded">
                          {item.sync_trigger || 'auto'}
                        </span>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Inspect Detail Modal / Drawer */}
      {expandedIndex !== null && filteredEvents[expandedIndex] && (() => {
        const item = filteredEvents[expandedIndex]
        const componentsObj = parseJsonSafe(item.active_components)
        const rawObj = parseJsonSafe(item.raw_payload) || item
        const isErr = item.event_type === 'error' || item.event_type === 'network_error' || item.http_status >= 400 || Boolean(item.error_message)

        return (
          <div class="fixed inset-y-0 right-0 w-full max-w-2xl bg-[#1d2027] border-l border-[#1e293b] shadow-2xl z-50 flex flex-col font-sans">
            <div class="p-4 border-b border-[#1e293b] bg-[#090d16] flex items-center justify-between">
              <div class="flex items-center gap-2 font-mono text-xs text-white uppercase font-bold">
                <Database class="w-4 h-4 text-[#3b82f6]" />
                <span>Diagnostic Telemetry Inspection</span>
              </div>
              <button
                type="button"
                onClick={() => setExpandedIndex(null)}
                class="text-slate-400 hover:text-white p-1 rounded hover:bg-[#1e293b]"
              >
                ✕
              </button>
            </div>

            <div class="p-6 overflow-y-auto flex-1 space-y-4 text-xs">
              <div class="grid grid-cols-2 gap-3 bg-[#090d16] p-3 rounded border border-[#1e293b] font-mono text-[11px]">
                <div><span class="text-slate-500">Event Type:</span> <StatusBadge status={item.event_type} /></div>
                <div><span class="text-slate-500">Tenant ID:</span> <span class="text-white">{item.tenant_id}</span></div>
                <div><span class="text-slate-500">Timestamp (IST):</span> <span class="text-slate-300 font-semibold">{formatIST(item.timestamp)}</span></div>
                <div><span class="text-slate-500">Sync Trigger:</span> <span class="text-slate-300">{item.sync_trigger || 'auto'}</span></div>
                {item.http_method && <div><span class="text-slate-500">HTTP Method:</span> <span class="text-emerald-400 font-bold">{item.http_method}</span></div>}
                {item.duration_ms > 0 && <div><span class="text-slate-500">Latency / Lag:</span> <span class="text-amber-400 font-bold">{item.duration_ms}ms</span></div>}
                {item.http_status > 0 && <div><span class="text-slate-500">HTTP Status:</span> <span class="text-slate-300">{item.http_status}</span></div>}
                {item.memory_mb > 0 && <div><span class="text-slate-500">Memory Usage:</span> <span class="text-slate-300">{item.memory_mb} MB</span></div>}
                {item.dom_nodes > 0 && <div><span class="text-slate-500">DOM Nodes:</span> <span class="text-slate-300">{item.dom_nodes}</span></div>}
                {item.browser && <div class="col-span-2"><span class="text-slate-500">User Agent:</span> <span class="text-slate-300">{item.browser}</span></div>}
              </div>

              {hasPermission('create_ticket') && (
                <div class="p-3 bg-[#090d16] border border-[#1e293b] rounded flex items-center justify-between">
                  <span class="text-slate-400 font-mono text-[11px]">Need to assign or track progress for this telemetry item?</span>
                  <button
                    type="button"
                    onClick={() => setCreateTicketData({
                      title: item.error_message || item.url || `${item.event_type} on ${item.tenant_id}`,
                      description: item.error_stack || item.url || '',
                      tenant_id: item.tenant_id,
                      route_url: item.url,
                      event_type: item.event_type,
                      session_id: item.session_id,
                    })}
                    class="bg-[#3b82f6] hover:bg-blue-600 text-white font-mono text-xs px-3 py-1.5 rounded font-bold transition-colors inline-flex items-center gap-1.5 shadow"
                  >
                    <Tag class="w-3.5 h-3.5" /> + Create Issue Ticket
                  </button>
                </div>
              )}

              {isErr && (
                <div class="bg-red-950/40 border border-red-800 p-3 rounded flex items-center justify-between">
                  <span class="text-red-300 font-mono text-[11px]">Click to inspect occurrence dates & history:</span>
                  <button
                    type="button"
                    onClick={() => setOccurrenceTarget({ errorMessage: item.error_message || item.url, url: item.url, tenantId: item.tenant_id })}
                    class="bg-red-900 hover:bg-red-800 text-white text-[10px] px-2.5 py-1 rounded font-bold transition-colors shadow cursor-pointer font-mono inline-flex items-center gap-1"
                  >
                    🔴 View All Occurrences History
                  </button>
                </div>
              )}

              {/* Active Component Count Breakdown */}
              {componentsObj && Object.keys(componentsObj).length > 0 && (
                <div>
                  <label class="block font-mono text-[11px] uppercase text-[#adc6ff] mb-1.5 flex items-center gap-1">
                    <Layers class="w-3.5 h-3.5 text-[#3b82f6]" /> Active Components Breakdown
                  </label>
                  <div class="flex flex-wrap gap-1.5 bg-[#090d16] p-3 rounded border border-[#1e293b]">
                    {Object.entries(componentsObj).map(([compName, count]: any) => (
                      <span
                        key={compName}
                        class={`font-mono text-[11px] px-2 py-0.5 rounded border ${
                          Number(count) > 0
                            ? 'bg-[#1e293b] border-[#3a4a5f] text-slate-200'
                            : 'bg-[#090d16] border-[#1e293b] text-slate-500'
                        }`}
                      >
                        {compName}: <strong class={Number(count) > 0 ? 'text-[#3b82f6]' : 'text-slate-500'}>{count}</strong>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {item.error_message && (
                <div>
                  <label class="block font-mono text-[11px] uppercase text-red-400 mb-1">Error Exception</label>
                  <div class="bg-[#090d16] border border-red-900/40 p-3 rounded text-red-300 font-mono">
                    {item.error_message}
                  </div>
                </div>
              )}

              {item.error_stack && (
                <div>
                  <CodeBlock code={item.error_stack} title="Full Stack Trace" />
                </div>
              )}

              <div>
                <label class="block font-mono text-[11px] uppercase text-slate-400 mb-1">Raw Telemetry Event Payload</label>
                <CodeBlock code={JSON.stringify(rawObj, null, 2)} title="Ingested Event Payload" />
              </div>
            </div>
          </div>
        )
      })()}

      {/* Error Occurrence Breakdown Modal */}
      <ErrorOccurrencesModal
        isOpen={Boolean(occurrenceTarget)}
        onClose={() => setOccurrenceTarget(null)}
        errorMessage={occurrenceTarget?.errorMessage}
        url={occurrenceTarget?.url}
        tenantId={occurrenceTarget?.tenantId}
      />

      {/* Manual Issue Ticket Creation Modal */}
      <CreateIssueModal
        isOpen={Boolean(createTicketData)}
        onClose={() => setCreateTicketData(null)}
        initialData={createTicketData || undefined}
      />
    </AppShell>
  )
}
