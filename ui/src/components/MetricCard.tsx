interface MetricCardProps {
  title: string
  value: string | number
  change?: string
  changeType?: 'positive' | 'negative' | 'neutral'
  context?: string
}

export function MetricCard({ title, value, change, changeType = 'neutral', context }: MetricCardProps) {
  let changeColor = 'text-slate-400'
  if (changeType === 'positive') changeColor = 'text-emerald-400'
  if (changeType === 'negative') changeColor = 'text-red-400'

  return (
    <div class="bg-[#1d2027] border border-[#1e293b] rounded p-4 flex flex-col justify-between">
      <div class="text-[11px] font-mono font-semibold uppercase tracking-wider text-slate-400">
        {title}
      </div>

      <div class="my-2 flex items-baseline justify-between">
        <span class="text-2xl font-bold font-mono text-white tracking-tight">{value}</span>
        {change && (
          <span class={`text-xs font-mono font-medium ${changeColor}`}>
            {change}
          </span>
        )}
      </div>

      {context && (
        <div class="text-xs text-slate-500 font-sans border-t border-[#1e293b] pt-2 mt-1">
          {context}
        </div>
      )}
    </div>
  )
}
