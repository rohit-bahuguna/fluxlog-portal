interface DataPoint {
  label: string
  value: number
}

interface ChartCardProps {
  title: string
  data: DataPoint[]
  color?: string
  unit?: string
}

export function ChartCard({ title, data, color = '#3b82f6', unit = '' }: ChartCardProps) {
  const values = data.map((d) => d.value)
  const maxVal = Math.max(...values, 1)
  const minVal = Math.min(...values, 0)
  const range = maxVal - minVal || 1

  const width = 400
  const height = 120
  const padding = 20

  const points = data.map((d, index) => {
    const x = padding + (index / Math.max(data.length - 1, 1)) * (width - padding * 2)
    const y = height - padding - ((d.value - minVal) / range) * (height - padding * 2)
    return { x, y, label: d.label, value: d.value }
  })

  const pathD = points.reduce((acc, p, i) => `${acc} ${i === 0 ? 'M' : 'L'} ${p.x} ${p.y}`, '')

  return (
    <div class="bg-[#1d2027] border border-[#1e293b] rounded p-4 flex flex-col justify-between">
      <div class="flex items-center justify-between mb-3 border-b border-[#1e293b] pb-2">
        <span class="text-xs font-mono font-semibold uppercase tracking-wider text-slate-300">
          {title}
        </span>
        <span class="text-[11px] font-mono text-slate-500">
          Max: {maxVal}{unit}
        </span>
      </div>

      <div class="w-full relative overflow-hidden">
        <svg viewBox={`0 0 ${width} ${height}`} class="w-full h-28 overflow-visible">
          {/* Subtle Grid Lines */}
          <line x1={padding} y1={padding} x2={width - padding} y2={padding} stroke="#1e293b" stroke-dasharray="2 2" stroke-width="1" />
          <line x1={padding} y1={height / 2} x2={width - padding} y2={height / 2} stroke="#1e293b" stroke-dasharray="2 2" stroke-width="1" />
          <line x1={padding} y1={height - padding} x2={width - padding} y2={height - padding} stroke="#1e293b" stroke-width="1" />

          {/* Line Path (NO GRADIENTS) */}
          <path d={pathD} fill="none" stroke={color} stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round" />

          {/* Data Points */}
          {points.map((p) => (
            <circle key={p.label} cx={p.x} cy={p.y} r="2.5" fill={color} class="hover:r-4 transition-all">
              <title>{`${p.label}: ${p.value}${unit}`}</title>
            </circle>
          ))}
        </svg>
      </div>

      {/* Axis X Labels */}
      <div class="flex justify-between text-[10px] font-mono text-slate-500 mt-2 border-t border-[#1e293b] pt-1">
        <span>{data[0]?.label || ''}</span>
        <span>{data[Math.floor(data.length / 2)]?.label || ''}</span>
        <span>{data[data.length - 1]?.label || ''}</span>
      </div>
    </div>
  )
}
