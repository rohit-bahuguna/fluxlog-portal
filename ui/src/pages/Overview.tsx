import { useState, useEffect } from 'preact/hooks'
import { AppShell } from '../components/AppShell'
import { MetricCard } from '../components/MetricCard'
import { ChartCard } from '../components/ChartCard'
import { TimeRangeSelector, type TimeRange } from '../components/TimeRangeSelector'
import { StatusBadge } from '../components/StatusBadge'
import { SearchInput } from '../components/SearchInput'
import { LoadingState, ErrorState } from '../components/States'
import { apiRequest } from '../api/client'
import { getClients } from '../api/clients'
import { useGlobalFilters } from '../context/FilterContext'
import { Server, ArrowUpDown } from 'lucide-preact'
import { Link } from 'wouter'

import { formatIST, parseUTCDate } from '../utils/date'

const RANGE_HOURS: Record<TimeRange, number> = {
  '15m': 0.25,
  '1h': 1,
  '6h': 6,
  '24h': 24,
  '7d': 168,
}

const RANGE_MINUTES: Record<TimeRange, number> = {
  '15m': 60,
  '1h': 60,
  '6h': 360,
  '24h': 1440,
  '7d': 10080,
}

// C17: delegate to the shared UTC-aware parser instead of always appending 'Z'.
function parseChDate(value: string): Date | null {
  if (!value) return null
  const d = parseUTCDate(value)
  return isNaN(d.getTime()) ? null : d
}

function bucketLabel(value: string): string {
  const d = parseChDate(value)
  if (!d) return value
  return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false })
}

export function Overview() {
  const [timeRange, setTimeRange] = useState<TimeRange>('24h')
  const { activeTenant } = useGlobalFilters()
  const [overviewData, setOverviewData] = useState<any[]>([])
  const [clientCards, setClientCards] = useState<any[]>([])
  const [clients, setClients] = useState<any[]>([])
  const [trends, setTrends] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState(false)

  // Filters & Table state
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState('ALL')
  const [sortColumn, setSortColumn] = useState('name')
  const [sortDirection, setSortDirection] = useState<'asc' | 'desc'>('asc')

  const fetchData = () => {
    setLoading(true)
    setLoadError(false)
    Promise.all([
      apiRequest<any[]>(`/reports/overview?minutes=${RANGE_MINUTES[timeRange]}`),
      apiRequest<any[]>(`/reports/trends?hours=${RANGE_HOURS[timeRange]}`),
      apiRequest<any[]>('/reports/client-card'),
      getClients(),
    ])
      .then(([overview, trendRows, cards, clientList]) => {
        setOverviewData(overview || [])
        setTrends(trendRows || [])
        setClientCards(cards || [])
        setClients(clientList || [])
      })
      .catch((err) => {
        // C22: surface the failure instead of silently showing an empty page.
        console.error('Failed to load system overview', err)
        setLoadError(true)
      })
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    fetchData()
  }, [timeRange])

  // Calculated stats
  const totalErrors = overviewData.reduce((acc, curr) => acc + (Number(curr.error_count) || 0), 0)
  const totalFreezes = overviewData.reduce((acc, curr) => acc + (Number(curr.freeze_count) || 0), 0)
  const totalLeaks = overviewData.reduce((acc, curr) => acc + (Number(curr.leak_count) || 0), 0)
  const maxMemory = overviewData.reduce((acc, curr) => Math.max(acc, Number(curr.max_memory_mb) || 0), 0)
  const totalEvents = overviewData.reduce((acc, curr) => acc + (Number(curr.event_count) || 0), 0)

  // Real time-series datasets straight from ClickHouse
  const errorTrend = trends.map((t) => ({
    label: bucketLabel(t.bucket),
    value: Number(t.error_count) || 0,
  }))

  const freezeTrend = trends.map((t) => ({
    label: bucketLabel(t.bucket),
    value: Number(t.freeze_count) || 0,
  }))

  const memoryTrend = trends.map((t) => ({
    label: bucketLabel(t.bucket),
    value: Number(t.max_memory_mb) || 0,
  }))

  // Derived client list based on real ClickHouse telemetry (client-card)
  const rangeMinutes = RANGE_MINUTES[timeRange]
  const staleMs = rangeMinutes * 60 * 1000 + 5 * 60 * 1000
  const now = Date.now()

  const enrichedClients = clients.map((c) => {
    const card = clientCards.find((m) => m.tenant_id === c.tenant_id) || {}
    const errCount = Number(card.error_count) || 0
    const lastSeenRaw = card.last_seen as string | undefined
    const lastSeenAt = parseChDate(lastSeenRaw || '')
    const lastSeen = lastSeenAt ? formatIST(lastSeenAt.toISOString()) : 'Never'

    let status = 'offline'
    if (lastSeenAt) {
      if (now - lastSeenAt.getTime() > staleMs) {
        status = 'offline'
      } else if (errCount > 10) {
        status = 'degraded'
      } else {
        status = 'healthy'
      }
    }

    return {
      ...c,
      status,
      lastSeen,
      lastSeenAt,
      errors: errCount,
      sessions: Number(card.sessions) || 0,
      memory: card.max_memory_mb ? `${card.max_memory_mb} MB` : '0 MB',
    }
  })

  // C5: the global Active Project dropdown narrows the client table.
  const filteredClients = enrichedClients
    .filter((c) => activeTenant === 'ALL' || c.tenant_id === activeTenant)
    .filter((c) => {
    const matchesSearch =
      c.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.tenant_id.toLowerCase().includes(searchQuery.toLowerCase())
    const matchesStatus = statusFilter === 'ALL' || c.status.toUpperCase() === statusFilter
    return matchesSearch && matchesStatus
  })

  const sortedClients = [...filteredClients].sort((a: any, b: any) => {
    let valA = a[sortColumn]
    let valB = b[sortColumn]
    if (typeof valA === 'string') valA = valA.toLowerCase()
    if (typeof valB === 'string') valB = valB.toLowerCase()

    if (valA < valB) return sortDirection === 'asc' ? -1 : 1
    if (valA > valB) return sortDirection === 'asc' ? 1 : -1
    return 0
  })

  const handleSort = (col: string) => {
    if (sortColumn === col) {
      setSortDirection(sortDirection === 'asc' ? 'desc' : 'asc')
    } else {
      setSortColumn(col)
      setSortDirection('asc')
    }
  }

  const healthyCount = enrichedClients.filter((c) => c.status === 'healthy').length
  const degradedCount = enrichedClients.filter((c) => c.status === 'degraded').length
  const offlineCount = enrichedClients.filter((c) => c.status === 'offline').length

  return (
    <AppShell
      currentPath="/"
      onRefresh={fetchData}
    >
      {/* Top Header Time Range Bar */}
      <div class="flex items-center justify-between mb-6 pb-4 border-b border-[#1e293b]">
        <div class="text-xs font-mono text-slate-400">
          Showing telemetry metrics window:
        </div>
        <TimeRangeSelector value={timeRange} onChange={setTimeRange} />
      </div>

      {/* Primary Metrics 4-Grid */}
      <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <MetricCard
          title="Total Registered ERP Clients"
          value={clients.length}
          change={`${healthyCount} reporting`}
          changeType="neutral"
          context="Active tenant deployments"
        />
        <MetricCard
          title={`Errors Captured — ${timeRange}`}
          value={totalErrors}
          change={totalErrors > 5 ? 'Elevated rate' : 'Baseline normal'}
          changeType={totalErrors > 5 ? 'negative' : 'neutral'}
          context="Captured JavaScript crashes"
        />
        <MetricCard
          title={`UI Freezes — ${timeRange}`}
          value={totalFreezes}
          change={totalFreezes === 0 ? '0 severe lags' : `${totalFreezes} events`}
          changeType={totalFreezes > 0 ? 'negative' : 'positive'}
          context="Browser main-thread lag >100ms"
        />
        <MetricCard
          title="Peak Memory Footprint"
          value={`${maxMemory} MB`}
          change={totalLeaks > 0 ? `${totalLeaks} leak warnings` : 'Normal heap range'}
          changeType={totalLeaks > 0 ? 'negative' : 'neutral'}
          context="Highest memory allocation recorded"
        />
      </div>

      {/* System Health Section */}
      <div class="bg-[#1d2027] border border-[#1e293b] rounded p-4 mb-6">
        <div class="text-xs font-mono font-semibold uppercase tracking-wider text-slate-400 mb-3 border-b border-[#1e293b] pb-2">
          System Operational Health Status
        </div>
        <div class="grid grid-cols-2 sm:grid-cols-5 gap-4 text-center font-mono">
          <div class="bg-[#090d16] border border-[#1e293b] p-3 rounded">
            <div class="text-[10px] text-slate-500 uppercase">Operational Status</div>
            <div class="text-sm font-bold text-emerald-400 mt-1">ALL SYSTEMS GO</div>
          </div>
          <div class="bg-[#090d16] border border-[#1e293b] p-3 rounded">
            <div class="text-[10px] text-slate-500 uppercase">Healthy Clients</div>
            <div class="text-base font-bold text-emerald-400 mt-1">{healthyCount}</div>
          </div>
          <div class="bg-[#090d16] border border-[#1e293b] p-3 rounded">
            <div class="text-[10px] text-slate-500 uppercase">Degraded Clients</div>
            <div class="text-base font-bold text-amber-400 mt-1">{degradedCount}</div>
          </div>
          <div class="bg-[#090d16] border border-[#1e293b] p-3 rounded">
            <div class="text-[10px] text-slate-500 uppercase">Offline Clients</div>
            <div class="text-base font-bold text-red-400 mt-1">{offlineCount}</div>
          </div>
          <div class="bg-[#090d16] border border-[#1e293b] p-3 rounded">
            <div class="text-[10px] text-slate-500 uppercase">Events in Window</div>
            <div class="text-base font-bold text-slate-200 mt-1">{totalEvents}</div>
          </div>
        </div>
      </div>

      {/* Telemetry Line Charts (real ClickHouse time series) */}
      <div class="grid grid-cols-1 md:grid-cols-3 gap-4 mb-6">
        <ChartCard title="Error Rate Over Time" data={errorTrend} color="#ef4444" unit=" errs" />
        <ChartCard title="UI Freezes Over Time" data={freezeTrend} color="#f59e0b" unit=" freeze" />
        <ChartCard title="Heap Memory Allocation" data={memoryTrend} color="#3b82f6" unit=" MB" />
      </div>

      {/* Active Client Instances Table */}
      <div class="bg-[#1d2027] border border-[#1e293b] rounded overflow-hidden">
        {/* Table Controls */}
        <div class="p-4 border-b border-[#1e293b] flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-[#090d16]/40">
          <div class="flex items-center gap-2">
            <Server class="w-4 h-4 text-slate-400" />
            <span class="text-xs font-mono font-bold uppercase tracking-wider text-slate-200">
              Active Monitored Client Instances ({filteredClients.length})
            </span>
          </div>

          <div class="flex flex-wrap items-center gap-2">
            <SearchInput value={searchQuery} onInput={setSearchQuery} placeholder="Filter client name/ID..." />

            <select
              value={statusFilter}
              onChange={(e: any) => setStatusFilter(e.target.value)}
              class="bg-[#090d16] border border-[#334155] rounded text-slate-300 font-mono text-xs py-1.5 px-2 focus:outline-none"
            >
              <option value="ALL">Status: All</option>
              <option value="HEALTHY">Healthy</option>
              <option value="DEGRADED">Degraded</option>
              <option value="OFFLINE">Offline</option>
            </select>
          </div>
        </div>

        {loading ? (
          <LoadingState message="Loading ERP client telemetries..." />
        ) : loadError ? (
          <ErrorState message="Failed to load the overview. Please try again." action={
            <button type="button" onClick={fetchData} class="mt-2 bg-[#3b82f6] hover:bg-blue-600 text-white text-xs font-mono font-semibold px-3 py-1.5 rounded">
              Retry
            </button>
          } />
        ) : (
          <div class="overflow-x-auto">
            <table class="w-full text-left text-xs border-collapse">
              <thead>
                <tr class="bg-[#090d16] border-b border-[#1e293b] text-slate-400 font-mono text-[11px] uppercase">
                  <th class="p-3 cursor-pointer select-none hover:text-white" onClick={() => handleSort('name')}>
                    <span class="flex items-center gap-1">Client <ArrowUpDown class="w-3 h-3" /></span>
                  </th>
                  <th class="p-3 cursor-pointer select-none hover:text-white" onClick={() => handleSort('status')}>
                    <span class="flex items-center gap-1">Status <ArrowUpDown class="w-3 h-3" /></span>
                  </th>
                  <th class="p-3">Last Seen</th>
                  <th class="p-3 cursor-pointer select-none hover:text-white" onClick={() => handleSort('errors')}>
                    <span class="flex items-center gap-1">Errors ({timeRange}) <ArrowUpDown class="w-3 h-3" /></span>
                  </th>
                  <th class="p-3 cursor-pointer select-none hover:text-white" onClick={() => handleSort('sessions')}>
                    <span class="flex items-center gap-1">Sessions (24h) <ArrowUpDown class="w-3 h-3" /></span>
                  </th>
                  <th class="p-3">Memory</th>
                  <th class="p-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody class="divide-y divide-[#1e293b] font-sans">
                {sortedClients.length === 0 ? (
                  <tr>
                    <td colSpan={7} class="p-8 text-center text-slate-500 font-mono">
                      No ERP client instances match the selected filter query.
                    </td>
                  </tr>
                ) : (
                  sortedClients.map((c) => (
                    <tr key={c.id} class="hover:bg-[#1e293b]/40 transition-colors">
                      <td class="p-3 font-semibold text-white">
                        {c.name}
                        <div class="text-[10px] font-mono text-slate-500">{c.tenant_id}</div>
                      </td>
                      <td class="p-3">
                        <StatusBadge status={c.status} />
                      </td>
                      <td class="p-3 font-mono text-slate-400 text-[11px]">{c.lastSeen}</td>
                      <td class="p-3 font-mono font-semibold">
                        <span class={c.errors > 0 ? 'text-red-400' : 'text-slate-400'}>{c.errors}</span>
                      </td>
                      <td class="p-3 font-mono text-slate-400">{c.sessions}</td>
                      <td class="p-3 font-mono text-slate-400">{c.memory}</td>
                      <td class="p-3 text-right">
                        <Link
                          href={`/crash-center?client=${c.tenant_id}`}
                          class="inline-block bg-[#1e293b] hover:bg-[#334155] text-slate-200 border border-[#334155] px-2.5 py-1 rounded text-[11px] font-medium transition-colors"
                        >
                          View Logs
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </AppShell>
  )
}
