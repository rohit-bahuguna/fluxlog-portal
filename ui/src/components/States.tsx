import { AlertCircle, Inbox, Loader2 } from 'lucide-preact'

interface StateProps {
  message?: string
  description?: string
  action?: any
}

export function LoadingState({ message = 'Loading telemetry data...' }: { message?: string }) {
  return (
    <div class="flex items-center justify-center p-12 text-slate-400 text-xs font-mono gap-2">
      <Loader2 class="w-4 h-4 animate-spin text-[#3b82f6]" />
      <span>{message}</span>
    </div>
  )
}

export function EmptyState({ message = 'No records found for the selected filters.', description }: StateProps) {
  return (
    <div class="flex flex-col items-center justify-center p-12 text-center border border-dashed border-[#1e293b] rounded bg-[#090d16]/50">
      <Inbox class="w-6 h-6 text-slate-600 mb-2" />
      <span class="text-xs font-semibold text-slate-300 font-mono">{message}</span>
      {description && <span class="text-[11px] text-slate-500 font-sans mt-1 max-w-sm">{description}</span>}
    </div>
  )
}

export function ErrorState({ message = 'Failed to load telemetry stream from backend service.', action }: StateProps) {
  return (
    <div class="flex flex-col items-center justify-center p-8 text-center border border-red-900/40 rounded bg-red-950/20 text-red-300">
      <AlertCircle class="w-6 h-6 text-red-400 mb-2" />
      <span class="text-xs font-mono font-semibold">{message}</span>
      {action && <div class="mt-3">{action}</div>}
    </div>
  )
}
