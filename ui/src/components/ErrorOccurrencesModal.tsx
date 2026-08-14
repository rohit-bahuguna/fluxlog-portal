import { useState, useEffect } from 'preact/hooks'
import { apiRequest } from '../api/client'
import { formatIST } from '../utils/date'
import { AlertTriangle, X, Play, Calendar, Globe, Cpu } from 'lucide-preact'
import { Link } from 'wouter'

interface ErrorOccurrencesModalProps {
  isOpen: boolean
  onClose: () => void
  errorMessage?: string
  url?: string
  tenantId?: string
}

export function ErrorOccurrencesModal({
  isOpen,
  onClose,
  errorMessage,
  url,
  tenantId,
}: ErrorOccurrencesModalProps) {
  // C3: hooks must run unconditionally — gate only the render below.
  const [loading, setLoading] = useState(true)
  const [data, setData] = useState<{
    totalCount: number
    dailyBreakdown: any[]
    occurrences: any[]
  }>({
    totalCount: 0,
    dailyBreakdown: [],
    occurrences: [],
  })

  useEffect(() => {
    if (!isOpen) return
    setLoading(true)

    const queryParams = new URLSearchParams()
    if (errorMessage) queryParams.set('errorMessage', errorMessage)
    if (url) queryParams.set('url', url)
    if (tenantId) queryParams.set('tenantId', tenantId)

    apiRequest<any>(`/reports/error-occurrences?${queryParams.toString()}`)
      .then((res) => {
        setData(res || { totalCount: 0, dailyBreakdown: [], occurrences: [] })
      })
      .catch((err) => console.error('Failed to load error occurrence breakdown', err))
      .finally(() => setLoading(false))
  }, [isOpen, errorMessage, url, tenantId])

  const targetTitle = errorMessage || url || 'Error Occurrence History'
  const isMemLeak = Boolean(
    (targetTitle || '').toLowerCase().includes('memory_leak') ||
    (targetTitle || '').toLowerCase().includes('memory leak')
  )

  if (!isOpen) return null

  return (
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fadeIn">
      <div
        class={`bg-[#1d2027] border rounded-lg shadow-2xl w-full max-w-4xl max-h-[90vh] flex flex-col font-sans overflow-hidden ${
          isMemLeak ? 'border-purple-600/80 shadow-purple-950/60' : 'border-red-900/80 shadow-red-950/50'
        }`}
      >
        {/* Header */}
        <div
          class={`p-4 border-b flex items-center justify-between ${
            isMemLeak
              ? 'bg-purple-950/90 border-purple-800/80 text-purple-200'
              : 'bg-red-950/80 border-red-800/80 text-red-200'
          }`}
        >
          <div class="flex items-center gap-2">
            {isMemLeak ? (
              <Cpu class="w-5 h-5 text-purple-400 shrink-0" />
            ) : (
              <AlertTriangle class="w-5 h-5 text-red-400 shrink-0" />
            )}
            <div>
              <h3 class="font-mono text-sm font-bold uppercase text-white tracking-wider flex items-center gap-2">
                <span>{isMemLeak ? 'Memory Leak Occurrence Analysis' : 'Error Occurrence Analysis'}</span>
                <span
                  class={`text-[11px] px-2 py-0.5 rounded font-mono font-extrabold border ${
                    isMemLeak
                      ? 'bg-purple-900/90 text-purple-200 border-purple-600/80'
                      : 'bg-red-900/90 text-red-200 border-red-700/80'
                  }`}
                >
                  {data.totalCount} Occurrences
                </span>
              </h3>
              <p
                class={`text-xs font-mono truncate max-w-2xl mt-0.5 ${
                  isMemLeak ? 'text-purple-300/90' : 'text-red-300/80'
                }`}
                title={targetTitle}
              >
                {targetTitle}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            class={`p-1 rounded transition-colors ${
              isMemLeak ? 'text-purple-400 hover:text-white hover:bg-purple-900/50' : 'text-red-400 hover:text-white hover:bg-red-900/50'
            }`}
          >
            <X class="w-5 h-5" />
          </button>
        </div>

        {/* Modal Body */}
        <div class="p-6 overflow-y-auto flex-1 space-y-6 text-xs text-slate-300">
          {loading ? (
            <div class="py-12 text-center font-mono text-slate-400">
              Fetching complete occurrence timeline...
            </div>
          ) : (
            <>
              {/* Daily Frequency Breakdown Cards */}
              <div>
                <h4 class="font-mono text-xs font-bold uppercase text-slate-400 mb-3 flex items-center gap-1.5">
                  <Calendar class={`w-4 h-4 ${isMemLeak ? 'text-purple-400' : 'text-red-400'}`} />
                  Per-Day Occurrence Breakdown ({data.dailyBreakdown.length} Active Days)
                </h4>
                {data.dailyBreakdown.length === 0 ? (
                  <div class="bg-[#090d16] p-3 rounded text-slate-500 font-mono">
                    No daily frequency data recorded.
                  </div>
                ) : (
                  <div class="grid grid-cols-2 sm:grid-cols-4 gap-3 font-mono">
                    {data.dailyBreakdown.map((item: any, idx: number) => {
                      const formattedDate = formatIST(item.day_date || item.date).split(',')[0]
                      return (
                        <div
                          key={idx}
                          class={`bg-[#090d16] p-3 rounded flex flex-col justify-between border ${
                            isMemLeak ? 'border-purple-900/60' : 'border-red-900/40'
                          }`}
                        >
                          <span class="text-[10px] uppercase text-slate-500 font-semibold">
                            Date (IST):
                          </span>
                          <span class="text-slate-200 font-bold text-xs mt-0.5">{formattedDate}</span>
                          <div class="mt-2 pt-2 border-t border-slate-800 flex items-center justify-between">
                            <span class="text-slate-400 text-[10px]">Occurrences:</span>
                            <span
                              class={`font-bold text-xs px-2 py-0.5 rounded border ${
                                isMemLeak
                                  ? 'bg-purple-950 text-purple-200 border-purple-600/80'
                                  : 'bg-red-950 text-red-300 border-red-800/60'
                              }`}
                            >
                              {item.count}x
                            </span>
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* Individual Occurrences List */}
              <div>
                <h4 class="font-mono text-xs font-bold uppercase text-slate-400 mb-3 flex items-center gap-1.5">
                  <Globe class="w-4 h-4 text-[#3b82f6]" />
                  All Timestamped Occurrences ({data.occurrences.length} Logged Events)
                </h4>
                <div class="bg-[#090d16] border border-[#1e293b] rounded overflow-hidden">
                  <div class="overflow-x-auto">
                    <table class="w-full text-left text-xs border-collapse">
                      <thead>
                        <tr class="bg-[#10131a] border-b border-[#1e293b] text-slate-400 font-mono text-[10px] uppercase">
                          <th class="p-2.5">Date & Time (IST)</th>
                          <th class="p-2.5">Target Route / URL</th>
                          <th class="p-2.5">Tenant ID</th>
                          <th class="p-2.5">Status / Type</th>
                          <th class="p-2.5 text-center">Session Replay</th>
                        </tr>
                      </thead>
                      <tbody class="divide-y divide-[#1e293b] font-mono text-[11px]">
                        {data.occurrences.length === 0 ? (
                          <tr>
                            <td colSpan={5} class="p-4 text-center text-slate-500">
                              No detailed occurrence logs available.
                            </td>
                          </tr>
                        ) : (
                          data.occurrences.map((occ: any, idx: number) => (
                            <tr key={idx} class="hover:bg-[#1e293b]/40 transition-colors">
                              <td class="p-2.5 text-[#3b82f6] whitespace-nowrap font-semibold">
                                {formatIST(occ.timestamp)}
                              </td>
                              <td class="p-2.5 text-slate-200 max-w-xs truncate" title={occ.url}>
                                {occ.url || '—'}
                              </td>
                              <td class="p-2.5 text-white font-bold whitespace-nowrap">
                                {occ.tenant_id}
                              </td>
                              <td class="p-2.5 whitespace-nowrap">
                                {isMemLeak ? (
                                  <span class="bg-purple-950 text-purple-200 border border-purple-600 px-1.5 py-0.5 rounded text-[10px] font-bold">
                                    MEMORY LEAK
                                  </span>
                                ) : occ.http_status ? (
                                  <span
                                    class={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                      occ.http_status >= 400
                                        ? 'bg-red-950 text-red-300 border border-red-800'
                                        : 'bg-emerald-950 text-emerald-300'
                                    }`}
                                  >
                                    HTTP {occ.http_status}
                                  </span>
                                ) : (
                                  <span class="bg-red-950 text-red-300 border border-red-800 px-1.5 py-0.5 rounded text-[10px] font-bold">
                                    ERROR
                                  </span>
                                )}
                              </td>
                              <td class="p-2.5 text-center whitespace-nowrap">
                                <Link
                                  href={`/session-replay?sessionId=${occ.session_id}`}
                                  class="bg-[#3b82f6] hover:bg-blue-600 text-white px-2 py-1 rounded text-[10px] inline-flex items-center gap-1 font-semibold transition-colors shadow"
                                >
                                  <Play class="w-3 h-3 fill-current" />
                                  Replay
                                </Link>
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
