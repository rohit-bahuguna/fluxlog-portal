import { useState, useEffect, useRef } from 'preact/hooks'
import { AppShell } from '../components/AppShell'
import { SearchInput } from '../components/SearchInput'
import { LoadingState, EmptyState } from '../components/States'
import { apiRequest } from '../api/client'
import { formatIST } from '../utils/date'
import { useDebouncedValue } from '../hooks/useDebouncedValue'
import { useGlobalFilters } from '../context/FilterContext'
import { CreateIssueModal } from '../components/CreateIssueModal'
import {
  Tag,
  AlertTriangle,
  CheckCircle,
  Clock,
  Plus,
  Play,
  Trash2,
  Cpu,
} from 'lucide-preact'
import { useAuth } from '../hooks/useAuth'
import { useToast } from '../hooks/useToast'
import { ChevronLeft, ChevronRight } from 'lucide-preact'
import { Link } from 'wouter'

export function Issues() {
  const { hasPermission } = useAuth()
  const { showToast } = useToast()
  const [issues, setIssues] = useState<any[]>([])
  const [metrics, setMetrics] = useState({
    total: 0,
    open: 0,
    inProgress: 0,
    resolved: 0,
    criticalOpen: 0,
  })
  const [clients, setClients] = useState<any[]>([])
  const [users, setUsers] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const fetchSeqRef = useRef(0)

  // Filters — C5: the global Active Project dropdown drives this page.
  const { activeTenant: tenantFilter, setActiveTenant: setTenantFilter } = useGlobalFilters()
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [severityFilter, setSeverityFilter] = useState('ALL')
  const [search, setSearch] = useState('')
  const debouncedSearch = useDebouncedValue(search, 400)

  // Pagination
  const [currentPage, setCurrentPage] = useState(1)
  const [pageSize] = useState(25)
  const [totalPages, setTotalPages] = useState(1)

  // Modals & Drawers
  const [createModalOpen, setCreateModalOpen] = useState(false)
  const [selectedIssue, setSelectedIssue] = useState<any | null>(null)

  const fetchIssues = () => {
    // C14: only the latest request may write state.
    const seq = ++fetchSeqRef.current
    setLoading(true)
    const params = new URLSearchParams()
    if (tenantFilter !== 'ALL') params.set('tenantId', tenantFilter)
    if (statusFilter !== 'ALL') params.set('status', statusFilter)
    if (severityFilter !== 'ALL') params.set('severity', severityFilter)
    if (debouncedSearch.trim()) params.set('search', debouncedSearch.trim())
    params.set('page', String(currentPage))
    params.set('limit', String(pageSize))

    Promise.all([
      apiRequest<any>(`/issues?${params.toString()}`),
      apiRequest<any[]>('/clients'),
      apiRequest<any[]>('/users'),
    ])
      .then(([res, clientList, userList]) => {
        if (seq !== fetchSeqRef.current) return
        setIssues(res?.tickets || [])
        if (res?.metrics) setMetrics(res.metrics)
        setTotalPages(res?.totalPages || 1)
        setClients(clientList || [])
        setUsers(userList || [])
      })
      .catch((err) => { if (seq === fetchSeqRef.current) console.error('Failed to load issues', err) })
      .finally(() => { if (seq === fetchSeqRef.current) setLoading(false) })
  }

  useEffect(() => {
    fetchIssues()
  }, [statusFilter, tenantFilter, severityFilter, debouncedSearch, currentPage, pageSize])

  const handleStatusChange = (issueId: number, newStatus: string) => {
    apiRequest<any>(`/issues/${issueId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: newStatus }),
    })
      .then(() => {
        fetchIssues()
        showToast(`Ticket status updated to ${newStatus}`)
      })
      .catch((err) => {
        console.error('Failed to update issue status', err)
        showToast(`Failed to update status: ${err.message || 'Access denied'}`, 'error')
      })
  }

  const handleAssigneeChange = (issueId: number, userId: string) => {
    apiRequest<any>(`/issues/${issueId}`, {
      method: 'PATCH',
      body: JSON.stringify({ assigned_to: userId ? Number(userId) : null }),
    })
      .then(() => {
        fetchIssues()
        showToast(userId ? 'Ticket assignee updated successfully' : 'Ticket unassigned')
      })
      .catch((err) => {
        console.error('Failed to update issue assignee', err)
        showToast(`Failed to update assignee: ${err.message || 'Access denied'}`, 'error')
      })
  }

  const handleDeleteIssue = (issueId: number) => {
    if (!confirm('Are you sure you want to delete this issue ticket?')) return
    apiRequest<any>(`/issues/${issueId}`, { method: 'DELETE' })
      .then(() => {
        if (selectedIssue?.id === issueId) setSelectedIssue(null)
        fetchIssues()
      })
      .catch((err) => console.error('Failed to delete issue ticket', err))
  }

  const getSeverityBadge = (sev: string) => {
    switch (sev) {
      case 'CRITICAL':
        return (
          <span class="bg-red-950/90 text-red-200 border border-red-700/80 text-[10px] px-2 py-0.5 rounded font-mono font-extrabold uppercase">
            🔴 CRITICAL
          </span>
        )
      case 'HIGH':
        return (
          <span class="bg-orange-950/90 text-orange-300 border border-orange-700/80 text-[10px] px-2 py-0.5 rounded font-mono font-bold uppercase">
            🟠 HIGH
          </span>
        )
      case 'MEDIUM':
        return (
          <span class="bg-amber-950/90 text-amber-300 border border-amber-700/80 text-[10px] px-2 py-0.5 rounded font-mono font-semibold uppercase">
            🟡 MEDIUM
          </span>
        )
      default:
        return (
          <span class="bg-slate-800 text-slate-300 border border-slate-700 text-[10px] px-2 py-0.5 rounded font-mono uppercase">
            🔵 LOW
          </span>
        )
    }
  }

  const getCategoryBadge = (type: string) => {
    if (type === 'memory_leak_warning') {
      return (
        <span class="bg-purple-950/90 text-purple-200 border border-purple-600/80 text-[10px] px-1.5 py-0.5 rounded font-mono font-bold inline-flex items-center gap-1">
          <Cpu class="w-3 h-3 text-purple-400" /> Memory Leak
        </span>
      )
    }
    if (type === 'ui_freeze') {
      return (
        <span class="bg-amber-950/90 text-amber-300 border border-amber-700/80 text-[10px] px-1.5 py-0.5 rounded font-mono font-bold inline-flex items-center gap-1">
          <Clock class="w-3 h-3 text-amber-400" /> UI Freeze
        </span>
      )
    }
    return (
      <span class="bg-red-950/90 text-red-300 border border-red-800/80 text-[10px] px-1.5 py-0.5 rounded font-mono font-bold inline-flex items-center gap-1">
        <AlertTriangle class="w-3 h-3 text-red-400" /> Error
      </span>
    )
  }

  return (
    <AppShell currentPath="/issues" onRefresh={fetchIssues}>
      {/* Overview Metrics Cards */}
      <div class="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
        <div class="bg-[#1d2027] border border-[#1e293b] p-4 rounded-lg shadow flex items-center justify-between">
          <div>
            <span class="text-slate-400 text-xs font-mono uppercase block">Total Tickets</span>
            <strong class="text-2xl font-mono text-white mt-1 block">{metrics.total}</strong>
          </div>
          <div class="p-2.5 bg-[#090d16] border border-[#1e293b] rounded-lg">
            <Tag class="w-5 h-5 text-[#3b82f6]" />
          </div>
        </div>

        <div class="bg-[#1d2027] border border-red-900/60 p-4 rounded-lg shadow flex items-center justify-between">
          <div>
            <span class="text-red-400 text-xs font-mono uppercase block font-semibold">Open Critical</span>
            <strong class="text-2xl font-mono text-red-300 mt-1 block">{metrics.criticalOpen}</strong>
          </div>
          <div class="p-2.5 bg-red-950/60 border border-red-800 rounded-lg">
            <AlertTriangle class="w-5 h-5 text-red-400" />
          </div>
        </div>

        <div class="bg-[#1d2027] border border-amber-900/60 p-4 rounded-lg shadow flex items-center justify-between">
          <div>
            <span class="text-amber-400 text-xs font-mono uppercase block font-semibold">In Progress</span>
            <strong class="text-2xl font-mono text-amber-300 mt-1 block">{metrics.inProgress}</strong>
          </div>
          <div class="p-2.5 bg-amber-950/60 border border-amber-800 rounded-lg">
            <Clock class="w-5 h-5 text-amber-400" />
          </div>
        </div>

        <div class="bg-[#1d2027] border border-emerald-900/60 p-4 rounded-lg shadow flex items-center justify-between">
          <div>
            <span class="text-emerald-400 text-xs font-mono uppercase block font-semibold">Resolved / Closed</span>
            <strong class="text-2xl font-mono text-emerald-300 mt-1 block">{metrics.resolved}</strong>
          </div>
          <div class="p-2.5 bg-emerald-950/60 border border-emerald-800 rounded-lg">
            <CheckCircle class="w-5 h-5 text-emerald-400" />
          </div>
        </div>
      </div>

      {/* Filter & Action Control Bar */}
      <div class="bg-[#1d2027] border border-[#1e293b] rounded-lg p-3 mb-4 flex flex-wrap items-center justify-between gap-3 shadow-lg">
        <div class="flex flex-wrap items-center gap-2">
          {/* Status Tabs */}
          <div class="flex items-center bg-[#090d16] border border-[#334155] rounded p-0.5 text-xs font-mono">
            {['ALL', 'OPEN', 'IN_PROGRESS', 'PENDING', 'RESOLVED', 'CLOSED'].map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => {
                  setStatusFilter(st)
                  setCurrentPage(1)
                }}
                class={`px-2.5 py-1 rounded font-bold transition-colors ${
                  statusFilter === st
                    ? 'bg-[#3b82f6] text-white shadow'
                    : 'text-slate-400 hover:text-slate-200 hover:bg-[#1e293b]'
                }`}
              >
                {st.replace('_', ' ')}
              </button>
            ))}
          </div>

          <SearchInput
            value={search}
            onInput={(val) => {
              setSearch(val)
              setCurrentPage(1)
            }}
            placeholder="Search ticket key, title, route..."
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

          {/* Severity Filter */}
          <select
            value={severityFilter}
            onChange={(e: any) => {
              setSeverityFilter(e.target.value)
              setCurrentPage(1)
            }}
            class="bg-[#090d16] border border-[#334155] rounded text-slate-300 font-mono text-xs py-1.5 px-2.5 focus:outline-none"
          >
            <option value="ALL">Severity: All</option>
            <option value="CRITICAL">🔴 CRITICAL</option>
            <option value="HIGH">🟠 HIGH</option>
            <option value="MEDIUM">🟡 MEDIUM</option>
            <option value="LOW">🔵 LOW</option>
          </select>
        </div>

        {hasPermission('create_ticket') && (
          <button
            type="button"
            onClick={() => setCreateModalOpen(true)}
            class="bg-[#3b82f6] hover:bg-blue-600 text-white font-mono text-xs px-3.5 py-1.5 rounded font-bold transition-colors inline-flex items-center gap-1.5 shadow"
          >
            <Plus class="w-4 h-4" /> Create Ticket
          </button>
        )}
      </div>

      {/* Main Issue Tickets Data Table */}
      <div class="bg-[#1d2027] border border-[#1e293b] rounded-lg overflow-hidden">
        {loading ? (
          <LoadingState message="Fetching active issue tickets from portal DB..." />
        ) : issues.length === 0 ? (
          <EmptyState
            message="No issue tickets match your filter criteria."
            description="Tickets are created automatically when errors or memory leaks exceed thresholds, or manually from the diagnostic stream."
          />
        ) : (
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs border-collapse">
              <thead>
                <tr class="bg-[#090d16] border-b border-[#1e293b] text-slate-400 font-mono text-[11px] uppercase">
                  <th class="p-3 text-center">Actions</th>
                  <th class="p-3">Ticket ID & Title</th>
                  <th class="p-3">Category</th>
                  <th class="p-3">Tenant ID</th>
                  <th class="p-3">Severity</th>
                  <th class="p-3">Status Lifecycle</th>
                  <th class="p-3">Assignee</th>
                  <th class="p-3 text-center">Occurrences</th>
                  <th class="p-3">Last Occurred (IST)</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-[#1e293b] font-sans">
                {issues.map((item) => {
                  const isMemLeak = item.event_type === 'memory_leak_warning'
                  const formattedTime = formatIST(item.last_occurred_at || item.created_at)

                  return (
                    <tr
                      key={item.id}
                      class={`transition-colors ${
                        item.severity === 'CRITICAL' && item.status !== 'CLOSED'
                          ? 'bg-red-950/20 hover:bg-red-950/35'
                          : isMemLeak
                            ? 'bg-purple-950/20 hover:bg-purple-950/35'
                            : 'hover:bg-[#1e293b]/40'
                      }`}
                    >
                      {/* Action Column #1 */}
                      <td class="p-3 text-center whitespace-nowrap">
                        <div class="flex items-center justify-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedIssue(item)}
                            class="bg-[#1e293b] hover:bg-[#334155] text-slate-300 border border-[#3a4a5f] px-2 py-1 rounded text-[11px] font-mono font-semibold transition-colors shadow"
                            title="Inspect ticket context"
                          >
                            Inspect
                          </button>

                          {item.session_id && hasPermission('view_session_replay') && (
                            <Link
                              href={`/session-replay?sessionId=${item.session_id}`}
                              class="bg-[#3b82f6] hover:bg-blue-600 text-white px-2 py-1 rounded text-[11px] font-mono font-semibold inline-flex items-center gap-1 transition-colors shadow"
                              title="Launch Session Replay"
                            >
                              <Play class="w-3 h-3 fill-current" />
                              Replay
                            </Link>
                          )}

                          {hasPermission('delete_ticket') && (
                            <button
                              type="button"
                              onClick={() => handleDeleteIssue(item.id)}
                              class="text-slate-500 hover:text-red-400 p-1 rounded hover:bg-red-950/40 transition-colors"
                              title="Delete issue ticket"
                            >
                              <Trash2 class="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </td>

                      <td class="p-3 max-w-sm">
                        <div class="flex items-center gap-2">
                          <span class="font-mono font-bold text-[#3b82f6] text-[11px] shrink-0">
                            {item.ticket_key}
                          </span>
                          <span class="font-semibold text-white truncate" title={item.title}>
                            {item.title}
                          </span>
                        </div>
                        {item.route_url && (
                          <div class="text-[11px] font-mono text-slate-400 truncate mt-0.5" title={item.route_url}>
                            {item.route_url}
                          </div>
                        )}
                      </td>

                      <td class="p-3 whitespace-nowrap">{getCategoryBadge(item.event_type)}</td>
                      <td class="p-3 font-mono text-white font-semibold whitespace-nowrap">{item.tenant_id}</td>
                      <td class="p-3 whitespace-nowrap">{getSeverityBadge(item.severity)}</td>

                      {/* Interactive Status Selector */}
                      <td class="p-3 whitespace-nowrap">
                        <select
                          value={item.status}
                          disabled={!hasPermission('change_ticket_status')}
                          onChange={(e: any) => handleStatusChange(item.id, e.target.value)}
                          class={`font-mono text-[11px] font-bold px-2 py-1 rounded border focus:outline-none cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                            item.status === 'OPEN'
                              ? 'bg-red-950 text-red-200 border-red-800'
                              : item.status === 'IN_PROGRESS'
                                ? 'bg-amber-950 text-amber-300 border-amber-800'
                                : item.status === 'PENDING'
                                  ? 'bg-blue-950 text-blue-300 border-blue-800'
                                  : 'bg-emerald-950 text-emerald-300 border-emerald-800'
                          }`}
                        >
                          <option value="OPEN">🔴 OPEN</option>
                          <option value="IN_PROGRESS">🟡 IN_PROGRESS</option>
                          <option value="PENDING">🔵 PENDING</option>
                          <option value="RESOLVED">🟢 RESOLVED</option>
                          <option value="CLOSED">⚫ CLOSED</option>
                        </select>
                      </td>

                      {/* Assignee Selector */}
                      <td class="p-3 whitespace-nowrap font-mono">
                        <select
                          value={item.assigned_to || ''}
                          disabled={!hasPermission('assign_ticket')}
                          onChange={(e: any) => handleAssigneeChange(item.id, e.target.value)}
                          class="bg-[#090d16] border border-[#334155] rounded text-slate-300 text-[11px] py-1 px-1.5 focus:outline-none disabled:opacity-60 disabled:cursor-not-allowed"
                        >
                          <option value="">Unassigned</option>
                          {users.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.email.split('@')[0]}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td class="p-3 text-center whitespace-nowrap font-mono font-bold text-xs">
                        <span
                          class={`px-2 py-0.5 rounded border ${
                            isMemLeak
                              ? 'bg-purple-950 text-purple-200 border-purple-600'
                              : 'bg-red-950 text-red-300 border-red-800'
                          }`}
                        >
                          {isMemLeak ? '🟣' : '🔴'} {item.occurrence_count || 1}x
                        </span>
                      </td>

                      <td class="p-3 font-mono text-slate-300 text-[11px] whitespace-nowrap">{formattedTime}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Footer */}
        <div class="p-3 border-t border-[#1e293b] flex items-center justify-between bg-[#090d16]/40">
          <span class="text-xs font-mono text-slate-400">
            Page <strong class="text-white">{currentPage}</strong> of{' '}
            <strong class="text-white">{totalPages}</strong>
          </span>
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

      {/* Create Issue Modal */}
      <CreateIssueModal
        isOpen={createModalOpen}
        onClose={() => setCreateModalOpen(false)}
        onSuccess={() => fetchIssues()}
      />

      {/* Inspect Issue Ticket Detail Drawer */}
      {selectedIssue && (
        <div class="fixed inset-y-0 right-0 w-full max-w-2xl bg-[#1d2027] border-l border-[#1e293b] shadow-2xl z-50 flex flex-col font-sans">
          <div class="p-4 border-b border-[#1e293b] bg-[#090d16] flex items-center justify-between">
            <div class="flex items-center gap-2 font-mono text-xs text-white uppercase font-bold">
              <Tag class="w-4 h-4 text-[#3b82f6]" />
              <span>{selectedIssue.ticket_key}: Issue Details</span>
            </div>
            <button
              type="button"
              onClick={() => setSelectedIssue(null)}
              class="text-slate-400 hover:text-white p-1 rounded hover:bg-[#1e293b]"
            >
              ✕
            </button>
          </div>

          <div class="p-6 overflow-y-auto flex-1 space-y-4 text-xs">
            <div class="bg-[#090d16] p-4 rounded border border-[#1e293b] space-y-2">
              <div class="flex items-center justify-between">
                <span class="font-mono text-xs font-bold text-white">{selectedIssue.ticket_key}</span>
                {getSeverityBadge(selectedIssue.severity)}
              </div>
              <h3 class="text-sm font-semibold text-white">{selectedIssue.title}</h3>
              {selectedIssue.route_url && (
                <p class="font-mono text-xs text-slate-300 truncate" title={selectedIssue.route_url}>
                  Route: {selectedIssue.route_url}
                </p>
              )}
            </div>

            <div class="grid grid-cols-2 gap-3 bg-[#090d16] p-3 rounded border border-[#1e293b] font-mono text-[11px]">
              <div><span class="text-slate-500">Tenant:</span> <span class="text-white font-bold">{selectedIssue.tenant_id}</span></div>
              <div><span class="text-slate-500">Status:</span> <span class="text-slate-200 font-bold">{selectedIssue.status}</span></div>
              <div><span class="text-slate-500">Created By:</span> <span class="text-slate-300">{selectedIssue.created_by}</span></div>
              <div><span class="text-slate-500">Assignee:</span> <span class="text-slate-300">{selectedIssue.assignee_email || 'Unassigned'}</span></div>
              <div><span class="text-slate-500">Occurrences:</span> <span class="text-red-400 font-bold">{selectedIssue.occurrence_count}x</span></div>
              <div><span class="text-slate-500">Last Occurred:</span> <span class="text-slate-300">{formatIST(selectedIssue.last_occurred_at)}</span></div>
            </div>

            {selectedIssue.description && (
              <div>
                <label class="block font-mono text-[11px] uppercase text-slate-400 mb-1">Description / Diagnostics Notes</label>
                <div class="bg-[#090d16] border border-[#1e293b] p-3 rounded text-slate-200 font-mono space-y-1 overflow-x-auto whitespace-pre-wrap">
                  {selectedIssue.description}
                </div>
              </div>
            )}

            <div class="pt-4 flex justify-end gap-2 border-t border-[#1e293b]">
              {selectedIssue.session_id && hasPermission('view_session_replay') && (
                <Link
                  href={`/session-replay?sessionId=${selectedIssue.session_id}`}
                  class="bg-[#3b82f6] hover:bg-blue-600 text-white px-3 py-1.5 rounded text-xs font-mono font-semibold transition-colors inline-flex items-center gap-1.5 shadow"
                >
                  <Play class="w-3.5 h-3.5 fill-current" /> Launch Session Replay
                </Link>
              )}
            </div>
          </div>
        </div>
      )}
    </AppShell>
  )
}
