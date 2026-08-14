import { useState, useEffect } from 'preact/hooks'
import { AppShell } from '../components/AppShell'
import { SearchInput } from '../components/SearchInput'
import { CodeBlock } from '../components/CodeBlock'
import { LoadingState, EmptyState, ErrorState } from '../components/States'
import { apiRequest } from '../api/client'
import { Eye } from 'lucide-preact'

import { formatIST } from '../utils/date'

export function ActionLogs() {
  const [logs, setLogs] = useState<any[]>([])
  const [snapshot, setSnapshot] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)

  // Filters
  const [search, setSearch] = useState('')
  const [actionFilter, setActionFilter] = useState('ALL')
  const [expandedKey, setExpandedKey] = useState<string | null>(null)

  const fetchActionLogs = () => {
    setLoading(true)
    setLoadError(false)
    Promise.all([
      apiRequest<any[]>('/reports/actions'),
      apiRequest<any[]>('/reports/actions-snapshot'),
    ])
      .then(([data, snap]) => {
        setLogs(data || [])
        setSnapshot(snap || [])
      })
      .catch((err) => {
        // C22: surface the failure instead of silently showing an empty page.
        console.error('Failed to load audit logs', err)
        setLoadError(true)
      })
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    fetchActionLogs()
  }, [])

  // action_logs has no unique id column — build a stable composite key
  const keyFor = (log: any, index: number) => `${log.timestamp}-${log.entity_id || ''}-${index}`

  const filteredLogs = logs.map((log, i) => ({ ...log, _key: keyFor(log, i) })).filter((log) => {
    const matchesSearch =
      (log.entity || '').toLowerCase().includes(search.toLowerCase()) ||
      (log.entity_id || '').toLowerCase().includes(search.toLowerCase()) ||
      (log.tenant_id || '').toLowerCase().includes(search.toLowerCase()) ||
      (log.user_id || '').toLowerCase().includes(search.toLowerCase()) ||
      (log.module || '').toLowerCase().includes(search.toLowerCase())
    const matchesAction = actionFilter === 'ALL' || log.action === actionFilter
    return matchesSearch && matchesAction
  })

  const distinctActions = Array.from(new Set(logs.map((l) => l.action)))

  return (
    <AppShell currentPath="/action-logs" onRefresh={fetchActionLogs}>
      {/* Sticky Control Filter Bar */}
      <div class="sticky top-0 z-30 bg-[#10131a] pb-3 pt-1 mb-4 border-b border-[#1e293b]">
        <div class="bg-[#1d2027] border border-[#1e293b] rounded p-3 flex flex-wrap items-center justify-between gap-3 shadow-lg">
          <div class="flex flex-wrap items-center gap-2">
            <SearchInput value={search} onInput={setSearch} placeholder="Search entity, record, tenant, user..." />

            <select
              value={actionFilter}
              onChange={(e: any) => setActionFilter(e.target.value)}
              class="bg-[#090d16] border border-[#334155] rounded text-slate-300 font-mono text-xs py-1.5 px-2 focus:outline-none"
            >
              <option value="ALL">Action: All</option>
              {distinctActions.map((a) => (
                <option key={a} value={a}>{a}</option>
              ))}
            </select>
          </div>

          <div class="text-xs font-mono text-slate-400">
            Total Audit Records: <strong class="text-white">{filteredLogs.length}</strong>
          </div>
        </div>
      </div>

      {/* 24h activity snapshot */}
      {snapshot.length > 0 && (
        <div class="flex flex-wrap gap-2 mb-4">
          {snapshot.map((s) => (
            <div
              key={`${s.tenant_id}-${s.module}-${s.action}`}
              class="bg-[#1d2027] border border-[#1e293b] rounded px-3 py-1.5 font-mono text-[11px] flex items-center gap-2"
            >
              <span class="text-slate-400 uppercase text-[10px]">{s.module}</span>
              <span class="text-slate-200">{s.action}</span>
              <span class="text-[#3b82f6] font-bold">{s.calls}</span>
            </div>
          ))}
        </div>
      )}

      {/* Audit Log Table */}
      <div class="bg-[#1d2027] border border-[#1e293b] rounded overflow-hidden">
        {loading ? (
          <LoadingState message="Fetching ERP business audit stream..." />
        ) : loadError ? (
          <ErrorState message="Failed to load audit logs. Please try again." action={
            <button type="button" onClick={fetchActionLogs} class="mt-2 bg-[#3b82f6] hover:bg-blue-600 text-white text-xs font-mono font-semibold px-3 py-1.5 rounded">
              Retry
            </button>
          } />
        ) : filteredLogs.length === 0 ? (
          <EmptyState message="No audit logs found for the selected criteria." description="Audit records will be stream-ingested automatically from ERP backend transactions." />
        ) : (
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs border-collapse">
              <thead>
                <tr class="bg-[#090d16] border-b border-[#1e293b] text-slate-400 font-mono text-[11px] uppercase">
                  <th class="p-3 text-center w-24">Action</th>
                  <th class="p-3">Timestamp</th>
                  <th class="p-3">Operation</th>
                  <th class="p-3">Module / Entity</th>
                  <th class="p-3">Record ID</th>
                  <th class="p-3">Client Tenant</th>
                  <th class="p-3">Operator User</th>
                  <th class="p-3">IP Address</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-[#1e293b] font-sans">
                {filteredLogs.map((log) => {
                  const isExpanded = expandedKey === log._key
                  return (
                    <>
                      <tr key={log._key} class="hover:bg-[#1e293b]/40 transition-colors">
                        <td class="p-3 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setExpandedKey(isExpanded ? null : log._key)}
                            class="bg-[#3b82f6] hover:bg-blue-600 text-white border border-blue-500/50 px-2.5 py-1 rounded text-[11px] font-mono inline-flex items-center gap-1 font-semibold transition-colors shadow"
                          >
                            <Eye class="w-3 h-3" /> {isExpanded ? 'Hide' : 'Inspect'}
                          </button>
                        </td>
                        <td class="p-3 font-mono text-slate-300 text-[11px] whitespace-nowrap">
                          {formatIST(log.timestamp)}
                        </td>
                        <td class="p-3 font-mono font-semibold text-white whitespace-nowrap">{log.action}</td>
                        <td class="p-3 font-mono text-slate-300 whitespace-nowrap">
                          {log.module ? `${log.module} / ` : ''}{log.entity}
                        </td>
                        <td class="p-3 font-mono text-[#3b82f6] font-semibold whitespace-nowrap">{log.entity_id || '—'}</td>
                        <td class="p-3 font-mono text-slate-300 whitespace-nowrap">{log.tenant_id || '—'}</td>
                        <td class="p-3 font-mono text-slate-400 whitespace-nowrap">{log.user_id || '—'}</td>
                        <td class="p-3 font-mono text-slate-500 whitespace-nowrap">{log.ip_address || '—'}</td>
                      </tr>

                      {/* Expandable Transaction Payload */}
                      {isExpanded && (
                        <tr class="bg-[#090d16]">
                          <td colSpan={8} class="p-4 border-b border-[#1e293b]">
                            <div class="space-y-2">
                              <div class="flex items-center justify-between text-xs font-mono text-slate-400">
                                <span>Action ID: {log._key}</span>
                                <span>Module: {log.module || 'ERP Core'}</span>
                              </div>
                              <CodeBlock code={log.payload} title="Transaction Payload" />
                            </div>
                          </td>
                        </tr>
                      )}
                    </>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  )
}
