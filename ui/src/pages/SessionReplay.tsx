import { useState, useEffect, useMemo } from 'preact/hooks'
import { Link } from 'wouter'
import { AppShell } from '../components/AppShell'
import { StatusBadge } from '../components/StatusBadge'
import { CodeBlock } from '../components/CodeBlock'
import { LoadingState, EmptyState } from '../components/States'
import { apiRequest } from '../api/client'
import {
  ArrowLeft,
  Clock,
  AlertOctagon,
  MousePointer,
  Navigation,
  Wifi,
  Cpu,
  ChevronDown,
  ChevronRight,
  Layers,
  AlertTriangle,
  Tag,
} from 'lucide-preact'

import { formatISTTime } from '../utils/date'
import { ErrorOccurrencesModal } from '../components/ErrorOccurrencesModal'
import { CreateIssueModal } from '../components/CreateIssueModal'
import { useAuth } from '../hooks/useAuth'

interface SessionReplayProps {
  sessionId?: string
}

export function SessionReplay({ sessionId: propSessionId }: SessionReplayProps) {
  const { hasPermission } = useAuth()
  const querySessionId =
    typeof window !== 'undefined'
      ? new URLSearchParams(window.location.search).get('sessionId')
      : null
  const activeSessionId = propSessionId || querySessionId || ''

  const [timeline, setTimeline] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [expandedIndex, setExpandedIndex] = useState<number | null>(null)
  const [occurrenceTarget, setOccurrenceTarget] = useState<{ errorMessage?: string; url?: string; tenantId?: string } | null>(null)
  const [createTicketData, setCreateTicketData] = useState<any | null>(null)

  useEffect(() => {
    if (!activeSessionId) {
      setTimeline([])
      setLoading(false)
      return
    }
    setLoading(true)
    apiRequest<{ events: any[]; truncated?: boolean }>(`/reports/session/${activeSessionId}`)
      .then((data) => setTimeline(data?.events || []))
      .catch((err) => console.error('Failed to load session replay timeline', err))
      .finally(() => setLoading(false))
  }, [activeSessionId])

  const displayTimeline = timeline
  const firstEvent = timeline[0]
  const lastEvent = timeline[timeline.length - 1]

  // P9: rebuild the occurrence map only when the timeline changes.
  const occurrenceMap: Record<string, number> = useMemo(() => {
    const map: Record<string, number> = {}
    displayTimeline.forEach((e) => {
      const rawType = e.event_type || e.type || 'unknown'
      const isErr = rawType === 'error' || rawType === 'network_error' || e.http_status >= 400 || Boolean(e.error_message)
      if (isErr) {
        const key = e.error_message || e.url || 'unknown_error'
        map[key] = (map[key] || 0) + 1
      }
    })
    return map
  }, [displayTimeline])

  const clientTenant =
    firstEvent?.tenant_id || (activeSessionId ? activeSessionId.split('_')[0] : 'None')
  const browserOs = firstEvent?.browser || 'Unknown'

  // Derive the header status from the actual timeline instead of a hardcoded label
  const hasErrors = displayTimeline.some((e) => {
    const rawType = e.event_type || e.type || 'unknown'
    return rawType === 'error' || rawType === 'network_error' || e.http_status >= 400 || Boolean(e.error_message)
  })

  let totalDuration = '0s'
  if (firstEvent?.timestamp && lastEvent?.timestamp) {
    const diffMs =
      new Date(lastEvent.timestamp).getTime() -
      new Date(firstEvent.timestamp).getTime()
    if (diffMs > 0) {
      const seconds = Math.floor(diffMs / 1000) % 60
      const minutes = Math.floor(diffMs / (1000 * 60))
      totalDuration = minutes > 0 ? `${minutes}m ${seconds}s` : `${seconds}s`
    }
  }

  const getEventIcon = (type: string) => {
    const t = (type || '').toLowerCase()
    switch (t) {
      case 'error':
        return <AlertOctagon class="w-4 h-4 text-red-400 shrink-0" />
      case 'network_error':
        return <Wifi class="w-4 h-4 text-red-400 shrink-0" />
      case 'ui_freeze':
        return <Cpu class="w-4 h-4 text-amber-400 shrink-0" />
      case 'network_slow':
        return <Wifi class="w-4 h-4 text-amber-400 shrink-0" />
      case 'memory_sample':
        return <Cpu class="w-4 h-4 text-purple-400 shrink-0" />
      case 'memory_leak_warning':
        return <Cpu class="w-4 h-4 text-purple-400 shrink-0" />
      case 'click':
        return <MousePointer class="w-4 h-4 text-blue-400 shrink-0" />
      case 'navigation':
        return <Navigation class="w-4 h-4 text-slate-300 shrink-0" />
      default:
        return <Clock class="w-4 h-4 text-slate-400 shrink-0" />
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

  return (
    <AppShell currentPath="/session-replay">
      {/* Session Metadata Bar */}
      <div class="bg-[#1d2027] border border-[#1e293b] rounded p-4 mb-6">
        <div class="flex items-center justify-between border-b border-[#1e293b] pb-3 mb-3">
          <div class="flex items-center gap-2">
            <Link
              href="/crash-center"
              class="text-slate-400 hover:text-white p-1 rounded hover:bg-[#1e293b]"
            >
              <ArrowLeft class="w-4 h-4" />
            </Link>
            <span class="font-mono text-xs font-bold text-white uppercase">
              SESSION: {activeSessionId || 'NO SESSION SELECTED'}
            </span>
          </div>
          <StatusBadge status={activeSessionId ? (hasErrors ? 'ERROR' : 'ACTIVE') : 'INACTIVE'} />
        </div>

        <div class="grid grid-cols-2 sm:grid-cols-4 gap-4 text-xs font-mono">
          <div>
            <span class="text-slate-500 block text-[10px] uppercase">Client Tenant:</span>
            <span class="text-slate-200 font-semibold">{clientTenant}</span>
          </div>
          <div>
            <span class="text-slate-500 block text-[10px] uppercase">Events Recorded:</span>
            <span class="text-slate-200">{displayTimeline.length}</span>
          </div>
          <div>
            <span class="text-slate-500 block text-[10px] uppercase">Browser/OS:</span>
            <span class="text-slate-200">{browserOs}</span>
          </div>
          <div>
            <span class="text-slate-500 block text-[10px] uppercase">Total Duration:</span>
            <span class="text-slate-200">{totalDuration}</span>
          </div>
        </div>
      </div>

      {/* Chronological Event Timeline */}
      <div class="bg-[#1d2027] border border-[#1e293b] rounded p-5">
        <div class="text-xs font-mono font-semibold uppercase tracking-wider text-slate-400 mb-4 border-b border-[#1e293b] pb-2 flex items-center justify-between">
          <span>Chronological Event Feed ({displayTimeline.length} Telemetry Events)</span>
          <span class="text-[11px] text-slate-500 normal-case">
            Visual Color Guide: <span class="text-red-400 font-bold">Red = Error</span> | <span class="text-purple-400 font-bold">Purple = Memory Leak</span> | <span class="text-amber-400 font-bold">Yellow = Freeze / Lag</span> | <span class="text-blue-400 font-bold">Blue = Click</span> | <span class="text-slate-300 font-bold">White = Nav</span>
          </span>
        </div>

        {loading ? (
          <LoadingState message="Reconstructing session investigation timeline..." />
        ) : displayTimeline.length === 0 ? (
          <EmptyState message="No telemetry events recorded for this session. Select a session from Crash Center to investigate." />
        ) : (
          <div class="space-y-2.5 relative pl-6 border-l-2 border-[#1e293b]">
            {displayTimeline.map((item, idx) => {
              const isExpanded = expandedIndex === idx
              const rawType = item.event_type || item.type || 'unknown'
              const isHasHttpError = (item.http_status && Number(item.http_status) >= 400) || (item.status && Number(item.status) >= 400)
              const isHasErrorPayload = Boolean(item.error_message) || Boolean(item.error_stack)
              const isError = rawType === 'error' || rawType === 'network_error' || isHasHttpError || isHasErrorPayload
              const isMemLeak = rawType === 'memory_leak_warning'
              const isFreeze = (rawType === 'ui_freeze' || rawType === 'network_slow') && !isError && !isMemLeak
              const isNetwork = rawType === 'network_slow' || rawType === 'network_error' || rawType === 'network_request' || isHasHttpError
              const displayEventType = isError ? (rawType === 'error' ? 'error' : 'network_error') : rawType
              const componentsObj = parseJsonSafe(item.active_components)
              const rawObj = parseJsonSafe(item.raw_payload) || item

              const errKey = item.error_message || item.url || 'unknown_error'
              const occCount = item.total_occurrences || occurrenceMap[errKey] || 1

              return (
                <div
                  key={idx}
                  class={`relative rounded p-3 text-xs transition-all ${
                    isError
                      ? 'bg-red-950/40 border-2 border-red-800/80 shadow-lg shadow-red-950/50'
                      : isMemLeak
                        ? 'bg-purple-950/40 border-2 border-purple-600/80 shadow-lg shadow-purple-950/60'
                        : isFreeze
                          ? 'bg-amber-950/30 border border-amber-800/70 shadow-md shadow-amber-950/30'
                          : rawType === 'click'
                            ? 'bg-[#090d16] border border-blue-900/40 hover:border-blue-700/60'
                            : 'bg-[#090d16] border border-[#1e293b] hover:border-slate-700'
                  }`}
                >
                  {/* Timeline Dot */}
                  <div
                    class={`absolute -left-[31px] top-3.5 w-3 h-3 rounded-full border-2 border-[#090d16] ${
                      isError
                        ? 'bg-red-500 ring-4 ring-red-900/60'
                        : isMemLeak
                          ? 'bg-purple-500 ring-4 ring-purple-900/60'
                          : isFreeze
                            ? 'bg-amber-400 ring-4 ring-amber-900/60'
                            : rawType === 'click'
                              ? 'bg-blue-400'
                              : 'bg-slate-400'
                    }`}
                  />

                  {/* Header Row */}
                  <div
                    class="flex items-center justify-between cursor-pointer select-none"
                    onClick={() => setExpandedIndex(isExpanded ? null : idx)}
                  >
                    <div class="flex items-center gap-2 max-w-3xl truncate">
                      {getEventIcon(displayEventType)}
                      
                      <span
                        class={`font-mono uppercase font-bold text-[11px] ${
                          isError
                            ? 'text-red-400 font-extrabold'
                            : isMemLeak
                              ? 'text-purple-300 font-extrabold'
                              : isFreeze
                                ? 'text-amber-400 font-bold'
                                : rawType === 'click'
                                  ? 'text-blue-400'
                                  : 'text-slate-300'
                        }`}
                      >
                        {displayEventType}
                      </span>

                      {isError && (
                        <button
                          type="button"
                          onClick={(evt) => {
                            evt.stopPropagation()
                            setOccurrenceTarget({ errorMessage: item.error_message || item.url, url: item.url, tenantId: item.tenant_id })
                          }}
                          class="bg-red-950/90 hover:bg-red-900 text-red-200 border border-red-800 text-[10px] px-1.5 py-0.5 rounded font-mono font-bold transition-colors inline-flex items-center gap-1 shrink-0 shadow cursor-pointer"
                          title="Click to view full per-day occurrence history & details"
                        >
                          🔴 {occCount}x Occurrences
                        </button>
                      )}

                      {isMemLeak && (
                        <button
                          type="button"
                          onClick={(evt) => {
                            evt.stopPropagation()
                            setOccurrenceTarget({ errorMessage: `Memory Leak Warning: ${item.url}`, url: item.url, tenantId: item.tenant_id })
                          }}
                          class="bg-purple-950/90 hover:bg-purple-900 text-purple-200 border border-purple-600 text-[10px] px-1.5 py-0.5 rounded font-mono font-bold transition-colors inline-flex items-center gap-1 shrink-0 shadow cursor-pointer"
                          title="Click to view full per-day occurrence history & details"
                        >
                          🟣 {occCount}x Warnings
                        </button>
                      )}

                      {isNetwork && item.http_method && (
                        <span
                          class={`text-[10px] px-1.5 py-0.5 rounded font-mono font-bold uppercase ${
                            isError || (item.http_status && item.http_status >= 400)
                              ? 'bg-red-950/90 text-red-300 border border-red-800/80'
                              : 'bg-amber-950/80 text-amber-400 border border-amber-800/50'
                          }`}
                        >
                          {item.http_method}
                        </span>
                      )}

                      {item.duration_ms > 0 && (
                        <span class="text-amber-400 font-mono font-bold text-[11px]">
                          {item.duration_ms}ms
                        </span>
                      )}

                      <span
                        class={`font-sans truncate ${
                          isError
                            ? 'text-red-200 font-semibold'
                            : isMemLeak
                              ? 'text-purple-200 font-semibold'
                              : isFreeze
                                ? 'text-amber-200 font-medium'
                                : 'text-slate-300'
                        }`}
                      >
                        {item.url || item.element || item.error_message || item.text || item.message || '—'}
                      </span>
                    </div>

                    <div
                      class={`flex items-center gap-3 font-mono text-[11px] shrink-0 ${
                        isError
                          ? 'text-red-400 font-bold'
                          : isMemLeak
                            ? 'text-purple-300 font-bold'
                            : isFreeze
                              ? 'text-amber-400 font-semibold'
                              : 'text-slate-400'
                      }`}
                    >
                      <span>{formatISTTime(item.time || item.timestamp)}</span>
                      {isExpanded ? <ChevronDown class="w-3.5 h-3.5" /> : <ChevronRight class="w-3.5 h-3.5" />}
                    </div>
                  </div>

                  {/* Expandable Technical Context */}
                  {isExpanded && (
                    <div class="mt-3 pt-3 border-t border-[#1e293b] space-y-3">
                      {isMemLeak && (
                        <div class="bg-purple-950/70 border border-purple-600/80 p-3 rounded text-purple-200 font-mono flex items-start justify-between shadow-lg">
                          <div class="flex items-start gap-2">
                            <Cpu class="w-4 h-4 text-purple-400 shrink-0 mt-0.5" />
                            <div>
                              <strong class="text-purple-300 block text-[11px] uppercase tracking-wider font-bold">
                                ⚠️ Memory Leak Warning Baseline Exceeded ({item.memory_mb || item.memoryMB || 0} MB)
                              </strong>
                              <span class="text-xs text-purple-200">Active component RAM usage surpassed threshold on route: {item.url}</span>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setOccurrenceTarget({ errorMessage: `Memory Leak Warning: ${item.url}`, url: item.url, tenantId: item.tenant_id })}
                            class="bg-purple-900 hover:bg-purple-800 text-white text-[10px] px-2 py-1 rounded font-bold transition-colors shadow cursor-pointer font-mono inline-flex items-center gap-1 shrink-0"
                          >
                            🟣 View Occurrences History
                          </button>
                        </div>
                      )}
                      {(item.error_message || item.message) && isError && (
                        <div class="bg-red-950/60 border border-red-800/80 p-3 rounded text-red-200 font-mono flex items-start justify-between">
                          <div class="flex items-start gap-2">
                            <AlertTriangle class="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                            <div>
                              <strong class="text-red-400 block text-[11px] uppercase">Error Exception Detail:</strong>
                              {item.error_message || item.message}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setOccurrenceTarget({ errorMessage: item.error_message || item.url, url: item.url, tenantId: item.tenant_id })}
                            class="bg-red-900 hover:bg-red-800 text-white text-[10px] px-2 py-1 rounded font-bold transition-colors shadow cursor-pointer font-mono inline-flex items-center gap-1 shrink-0"
                          >
                            🔴 View Occurrences History
                          </button>
                        </div>
                      )}

                      {(item.error_stack || item.stack) && (
                        <div class="border border-red-900/80 rounded overflow-hidden shadow-lg">
                          <CodeBlock code={item.error_stack || item.stack} title="⚠️ Error Exception Stack Trace" />
                        </div>
                      )}

                      <div
                        class={`grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px] font-mono p-2.5 rounded border ${
                          isError
                            ? 'bg-red-950/30 border-red-900/50 text-red-300'
                            : isFreeze
                              ? 'bg-amber-950/20 border-amber-900/40 text-amber-300'
                              : 'bg-[#1d2027] border-[#1e293b] text-slate-400'
                        }`}
                      >
                        {item.http_method && (
                          <div>
                            Method:{' '}
                            <span class={isError ? 'text-red-400 font-bold' : 'text-emerald-400 font-bold'}>
                              {item.http_method}
                            </span>
                          </div>
                        )}
                        {item.duration_ms > 0 && (
                          <div>
                            Latency / Duration:{' '}
                            <span class="text-amber-400 font-bold">{item.duration_ms}ms</span>
                          </div>
                        )}
                        {item.http_status > 0 && (
                          <div>
                            HTTP Status:{' '}
                            <span
                              class={
                                item.http_status >= 400
                                  ? 'text-red-400 font-extrabold'
                                  : 'text-slate-200'
                              }
                            >
                              {item.http_status} {item.http_status >= 400 ? '(FAILED)' : ''}
                            </span>
                          </div>
                        )}
                        <div>Memory: {item.memory_mb || item.memoryMB || 0} MB</div>
                        <div>DOM Nodes: {item.dom_nodes || item.domNodes || 0}</div>
                      </div>

                      {/* Component breakdown */}
                      {componentsObj && Object.keys(componentsObj).length > 0 && (
                        <div>
                          <label class="block font-mono text-[10px] uppercase text-[#adc6ff] mb-1 flex items-center gap-1">
                            <Layers class="w-3 h-3 text-[#3b82f6]" /> Active Components Count
                          </label>
                          <div class="flex flex-wrap gap-1 bg-[#1d2027] p-2 rounded border border-[#1e293b]">
                            {Object.entries(componentsObj).map(([compName, count]: any) => (
                              <span
                                key={compName}
                                class={`font-mono text-[10px] px-1.5 py-0.5 rounded border ${
                                  Number(count) > 0
                                    ? 'bg-[#090d16] border-[#3a4a5f] text-slate-200'
                                    : 'bg-[#090d16] border-[#1e293b] text-slate-500'
                                }`}
                              >
                                {compName}:{' '}
                                <strong class={Number(count) > 0 ? 'text-[#3b82f6]' : 'text-slate-500'}>
                                  {count}
                                </strong>
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {hasPermission('create_ticket') && (
                        <div class="pt-2 flex justify-end">
                          <button
                            type="button"
                            onClick={() => setCreateTicketData({
                              title: item.error_message || item.message || `${item.event_type} on ${clientTenant}`,
                              description: item.error_stack || item.stack || item.url || '',
                              tenant_id: clientTenant,
                              route_url: item.url,
                              event_type: rawType,
                              session_id: activeSessionId,
                            })}
                            class="bg-purple-950 hover:bg-purple-900 text-purple-200 border border-purple-700 px-2.5 py-1 rounded font-mono text-[11px] font-bold transition-colors inline-flex items-center gap-1 shadow"
                          >
                            <Tag class="w-3 h-3" /> + Create Ticket
                          </button>
                        </div>
                      )}

                      <div>
                        <label class="block font-mono text-[10px] uppercase text-slate-400 mb-1">
                          Raw Event Payload
                        </label>
                        <CodeBlock code={JSON.stringify(rawObj, null, 2)} title="Ingested Event JSON" />
                      </div>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </div>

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
