export type TimeRange = '15m' | '1h' | '6h' | '24h' | '7d'

interface TimeRangeSelectorProps {
  value: TimeRange
  onChange: (range: TimeRange) => void
}

export function TimeRangeSelector({ value, onChange }: TimeRangeSelectorProps) {
  const options: TimeRange[] = ['15m', '1h', '6h', '24h', '7d']

  return (
    <div class="inline-flex bg-[#090d16] border border-[#334155] rounded p-0.5 font-mono text-xs">
      {options.map((range) => (
        <button
          key={range}
          type="button"
          onClick={() => onChange(range)}
          class={`px-2.5 py-1 rounded-sm font-semibold transition-colors ${
            value === range
              ? 'bg-[#3b82f6] text-white'
              : 'text-slate-400 hover:text-slate-200 hover:bg-[#1e293b]'
          }`}
        >
          {range}
        </button>
      ))}
    </div>
  )
}
