import { useState, useEffect } from 'preact/hooks'
import { AppShell } from '../components/AppShell'
import { SearchInput } from '../components/SearchInput'
import { StatusBadge } from '../components/StatusBadge'
import { CodeBlock } from '../components/CodeBlock'
import { LoadingState, EmptyState } from '../components/States'
import { apiRequest } from '../api/client'
import { Eye } from 'lucide-preact'

import { formatIST } from '../utils/date'

export function ActionLogs() {
  const [logs, setLogs] = useState<any[]>([])
  const [loading, setLoading] = useState(true)

  // Filters
  const [search, setSearch] = useState('')
  const [actionFilter, setActionFilter] = useState('ALL')
  const [resultFilter, setResultFilter] = useState('ALL')
  const [expandedId, setExpandedId] = useState<string | null>(null)

  const fetchActionLogs = () => {
    setLoading(true)
    apiRequest<any[]>('/reports/actions')
      .then((data) => setLogs(data || []))
      .catch((err) => console.error('Failed to load audit logs', err))
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    fetchActionLogs()
  }, [])

  const displayLogs = logs

  const filteredLogs = displayLogs.filter((log) => {
    const matchesSearch =
      (log.entity || '').toLowerCase().includes(search.toLowerCase()) ||
      (log.record || '').toLowerCase().includes(search.toLowerCase()) ||
      (log.client || log.tenant_id || '').toLowerCase().includes(search.toLowerCase()) ||
      (log.user || log.user_id || '').toLowerCase().includes(search.toLowerCase())
    const matchesAction = actionFilter === 'ALL' || log.action === actionFilter
    const matchesResult = resultFilter === 'ALL' || (log.result || 'SUCCESS') === resultFilter
    return matchesSearch && matchesAction && matchesResult
  })

  return (
    <AppShell currentPath="/action-logs" onRefresh={fetchActionLogs}>
      {/* Sticky Control Filter Bar */}
      <div class="sticky top-0 z-30 bg-[#10131a] pb-3 pt-1 mb-4 border-b border-[#1e293b]">
        <div class="bg-[#1d2027] border border-[#1e293b] rounded p-3 flex flex-wrap items-center justify-between gap-3 shadow-lg">
          <div class="flex flex-wrap items-center gap-2">
            <SearchInput value={search} onInput={setSearch} placeholder="Search record, entity, client..." />

            <select
              value={actionFilter}
              onChange={(e: any) => setActionFilter(e.target.value)}
              class="bg-[#090d16] border border-[#334155] rounded text-slate-300 font-mono text-xs py-1.5 px-2 focus:outline-none"
            >
              <option value="ALL">Action: All</option>
              <option value="CREATE">CREATE</option>
              <option value="UPDATE">UPDATE</option>
              <option value="DELETE">DELETE</option>
              <option value="APPROVE">APPROVE</option>
            </select>

            <select
              value={resultFilter}
              onChange={(e: any) => setResultFilter(e.target.value)}
              class="bg-[#090d16] border border-[#334155] rounded text-slate-300 font-mono text-xs py-1.5 px-2 focus:outline-none"
            >
              <option value="ALL">Result: All</option>
              <option value="SUCCESS">SUCCESS</option>
              <option value="FAILED">FAILED</option>
            </select>
          </div>

          <div class="text-xs font-mono text-slate-400">
            Total Audit Records: <strong class="text-white">{filteredLogs.length}</strong>
          </div>
        </div>
      </div>

      {/* Audit Log Table */}
      <div class="bg-[#1d2027] border border-[#1e293b] rounded overflow-hidden">
        {loading ? (
          <LoadingState message="Fetching ERP business audit stream..." />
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
                  <th class="p-3">Business Entity</th>
                  <th class="p-3">Record ID</th>
                  <th class="p-3">Client Tenant</th>
                  <th class="p-3">Operator User</th>
                  <th class="p-3">Result</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-[#1e293b] font-sans">
                {filteredLogs.map((log) => {
                  const isExpanded = expandedId === log.id
                  return (
                    <>
                      <tr key={log.id} class="hover:bg-[#1e293b]/40 transition-colors">
                        {/* Action Column Placed Front & Center (Column 1) */}
                        <td class="p-3 text-center whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => setExpandedId(isExpanded ? null : log.id)}
                            class="bg-[#3b82f6] hover:bg-blue-600 text-white border border-blue-500/50 px-2.5 py-1 rounded text-[11px] font-mono inline-flex items-center gap-1 font-semibold transition-colors shadow"
                          >
                            <Eye class="w-3 h-3" /> {isExpanded ? 'Hide' : 'Inspect'}
                          </button>
                        </td>
                        <td class="p-3 font-mono text-slate-300 text-[11px] whitespace-nowrap">
                          {formatIST(log.timestamp)}
                        </td>
                        <td class="p-3 font-mono font-semibold text-white whitespace-nowrap">{log.action}</td>
                        <td class="p-3 font-mono text-slate-300 whitespace-nowrap">{log.entity}</td>
                        <td class="p-3 font-mono text-[#3b82f6] font-semibold whitespace-nowrap">{log.record || log.entity_id}</td>
                        <td class="p-3 font-mono text-slate-300 whitespace-nowrap">{log.client || log.tenant_id}</td>
                        <td class="p-3 font-mono text-slate-400 whitespace-nowrap">{log.user || log.user_id}</td>
                        <td class="p-3 whitespace-nowrap">
                          <StatusBadge status={log.result || 'SUCCESS'} />
                        </td>
                      </tr>

                      {/* Expandable Transaction Payload */}
                      {isExpanded && (
                        <tr class="bg-[#090d16]">
                          <td colSpan={8} class="p-4 border-b border-[#1e293b]">
                            <div class="space-y-2">
                              <div class="flex items-center justify-between text-xs font-mono text-slate-400">
                                <span>Request ID: {log.requestId || 'req_live_session'}</span>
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
