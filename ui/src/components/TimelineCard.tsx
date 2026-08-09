import { formatISTTime } from '../utils/date'

interface EventItem {
  timestamp: string
  event_type: string
  url?: string
  memory_mb?: number
  dom_nodes?: number
  duration_ms?: number
  element?: string
  text?: string
  error_message?: string
  error_stack?: string
  http_status?: number
}

export function TimelineCard({ item }: { item: EventItem }) {
  const isError = item.event_type === 'error'
  const isFreeze = item.event_type === 'ui_freeze'
  const dateStr = formatISTTime(item.timestamp)

  return (
    <div class="card bg-[#1d2027] border border-[#424754] p-4 text-sm shadow-sm relative">
      <div class="flex items-center justify-between mb-2">
        <span class={`badge font-bold uppercase text-xs ${isError ? 'badge-error' : isFreeze ? 'badge-warning' : 'badge-info'}`}>
          {item.event_type}
        </span>
        <span class="text-xs text-[#8c909f] font-mono">{dateStr}</span>
      </div>

      {item.url && <div class="text-xs text-[#e1e2ec] mb-1 font-mono">URL: {item.url}</div>}

      {item.event_type === 'click' && (
        <div class="text-xs text-[#8c909f]">
          Target: <code class="text-[#3b82f6] font-mono bg-[#10131a] px-1 py-0.5 rounded">{item.element}</code> {item.text ? `("${item.text}")` : ''}
        </div>
      )}

      {isFreeze && (
        <div class="text-xs text-warning font-semibold">
          UI Lagged for {item.duration_ms}ms
        </div>
      )}

      {isError && (
        <div class="alert alert-error bg-error/10 border-error/30 text-error-content p-3 mt-2 text-xs flex flex-col items-start gap-1">
          <div class="font-bold text-red-300">{item.error_message}</div>
          {item.error_stack && (
            <pre class="font-mono text-[11px] text-slate-300 bg-[#10131a] p-2 rounded w-full overflow-x-auto max-h-32 mt-1">
              {item.error_stack}
            </pre>
          )}
        </div>
      )}

      {item.memory_mb ? (
        <div class="text-[11px] text-[#8c909f] font-mono mt-2 pt-2 border-t border-[#424754]">
          RAM: {item.memory_mb} MB | DOM Nodes: {item.dom_nodes}
        </div>
      ) : null}
    </div>
  )
}
