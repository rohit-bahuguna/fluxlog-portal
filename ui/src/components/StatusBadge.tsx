interface StatusBadgeProps {
  status: 'healthy' | 'degraded' | 'offline' | 'new' | 'investigating' | 'resolved' | 'ignored' | 'critical' | 'active' | 'inactive' | string
  label?: string
  size?: 'sm' | 'md'
}

export function StatusBadge({ status, label, size = 'sm' }: StatusBadgeProps) {
  const normalized = (status || '').toLowerCase()
  let colorStyle = 'bg-slate-800 text-slate-300 border-slate-700'
  let dotColor = 'bg-slate-400'

  if (['healthy', 'resolved', 'active', 'success'].includes(normalized)) {
    colorStyle = 'bg-emerald-950/60 text-emerald-300 border-emerald-800/50'
    dotColor = 'bg-emerald-400'
  } else if (['degraded', 'warning', 'investigating', 'network_slow'].includes(normalized)) {
    colorStyle = 'bg-amber-950/60 text-amber-300 border-amber-800/50'
    dotColor = 'bg-amber-400'
  } else if (['memory_leak_warning', 'memory_sample'].includes(normalized)) {
    colorStyle =
      normalized === 'memory_leak_warning'
        ? 'bg-purple-950/90 text-purple-200 border-purple-600/80 font-bold'
        : 'bg-purple-950/50 text-purple-300 border-purple-800/40'
    dotColor = 'bg-purple-400'
  } else if (['offline', 'critical', 'error', 'failed', 'new', 'network_error'].includes(normalized)) {
    colorStyle = 'bg-red-950/60 text-red-300 border-red-800/50'
    dotColor = 'bg-red-400'
  } else if (['ignored', 'inactive'].includes(normalized)) {
    colorStyle = 'bg-slate-900 text-slate-400 border-slate-800'
    dotColor = 'bg-slate-500'
  }

  const displayText = label || status

  return (
    <span class={`inline-flex items-center gap-1.5 border font-mono uppercase font-semibold tracking-wider rounded ${size === 'sm' ? 'px-2 py-0.5 text-[10px]' : 'px-2.5 py-1 text-xs'} ${colorStyle}`}>
      <span class={`w-1.5 h-1.5 rounded-full ${dotColor}`} />
      <span>{displayText}</span>
    </span>
  )
}
