import { useState, useEffect } from 'preact/hooks'
import { apiRequest } from '../api/client'
import { X, Tag, AlertTriangle } from 'lucide-preact'

interface CreateIssueModalProps {
  isOpen: boolean
  onClose: () => void
  onSuccess?: () => void
  initialData?: {
    title?: string
    description?: string
    tenant_id?: string
    route_url?: string
    event_type?: string
    session_id?: string
  }
}

export function CreateIssueModal({
  isOpen,
  onClose,
  onSuccess,
  initialData,
}: CreateIssueModalProps) {
  // C3: hooks must run unconditionally — gate only the render below.
  const [title, setTitle] = useState(initialData?.title || '')
  const [description, setDescription] = useState(initialData?.description || '')
  const [tenantId, setTenantId] = useState(initialData?.tenant_id || 'Localhost')
  const [routeUrl, setRouteUrl] = useState(initialData?.route_url || '')
  const [eventType, setEventType] = useState(initialData?.event_type || 'error')
  const [severity, setSeverity] = useState<'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW'>('HIGH')
  const [assignedTo, setAssignedTo] = useState<number | ''>('')
  const [users, setUsers] = useState<any[]>([])
  const [submitting, setSubmitting] = useState(false)
  const [errorMsg, setErrorMsg] = useState('')

  useEffect(() => {
    if (initialData) {
      setTitle(initialData.title || '')
      setDescription(initialData.description || '')
      setTenantId(initialData.tenant_id || 'Localhost')
      setRouteUrl(initialData.route_url || '')
      setEventType(initialData.event_type || 'error')
      if (initialData.event_type === 'memory_leak_warning') {
        setSeverity('CRITICAL')
      }
    }
    apiRequest<any[]>('/users')
      .then((data) => setUsers(data || []))
      .catch(() => setUsers([]))
  }, [isOpen, initialData])

  const handleSubmit = (e: any) => {
    e.preventDefault()
    if (!title.trim() || !tenantId.trim()) {
      setErrorMsg('Title and Tenant ID are required.')
      return
    }

    setSubmitting(true)
    setErrorMsg('')

    apiRequest<any>('/issues', {
      method: 'POST',
      body: JSON.stringify({
        title,
        description,
        tenant_id: tenantId,
        route_url: routeUrl,
        event_type: eventType,
        severity,
        assigned_to: assignedTo ? Number(assignedTo) : null,
        session_id: initialData?.session_id,
        created_by: 'MANUAL',
      }),
    })
      .then(() => {
        setSubmitting(false)
        if (onSuccess) onSuccess()
        onClose()
      })
      .catch((err) => {
        setSubmitting(false)
        setErrorMsg(err.message || 'Failed to create issue ticket')
      })
  }

  if (!isOpen) return null

  return (
    <div class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm animate-fadeIn font-sans">
      <div class="bg-[#1d2027] border border-[#1e293b] rounded-lg shadow-2xl w-full max-w-lg overflow-hidden flex flex-col">
        {/* Modal Header */}
        <div class="p-4 bg-[#090d16] border-b border-[#1e293b] flex items-center justify-between">
          <div class="flex items-center gap-2">
            <Tag class="w-4 h-4 text-[#3b82f6]" />
            <span class="font-mono text-xs font-bold text-white uppercase tracking-wider">
              Create New Issue Ticket
            </span>
          </div>
          <button
            type="button"
            onClick={onClose}
            class="text-slate-400 hover:text-white p-1 rounded hover:bg-[#1e293b] transition-colors"
          >
            <X class="w-4 h-4" />
          </button>
        </div>

        {/* Modal Form */}
        <form onSubmit={handleSubmit} class="p-5 space-y-4 text-xs text-slate-300">
          {errorMsg && (
            <div class="bg-red-950/60 border border-red-800 p-2.5 rounded text-red-300 font-mono text-[11px] flex items-center gap-2">
              <AlertTriangle class="w-4 h-4 text-red-400 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          <div>
            <label class="block font-mono text-[11px] uppercase text-slate-400 mb-1">
              Issue Title <span class="text-red-400">*</span>
            </label>
            <input
              type="text"
              required
              value={title}
              onInput={(e: any) => setTitle(e.target.value)}
              placeholder="e.g. Uncaught TypeError in Expense Component"
              class="w-full bg-[#090d16] border border-[#334155] rounded px-3 py-2 text-white font-sans text-xs focus:outline-none focus:border-[#3b82f6]"
            />
          </div>

          <div class="grid grid-cols-2 gap-3 font-mono">
            <div>
              <label class="block text-[10px] uppercase text-slate-400 mb-1">Tenant ID <span class="text-red-400">*</span></label>
              <input
                type="text"
                required
                value={tenantId}
                onInput={(e: any) => setTenantId(e.target.value)}
                class="w-full bg-[#090d16] border border-[#334155] rounded px-2.5 py-1.5 text-slate-200 text-xs focus:outline-none"
              />
            </div>
            <div>
              <label class="block text-[10px] uppercase text-slate-400 mb-1">Severity</label>
              <select
                value={severity}
                onChange={(e: any) => setSeverity(e.target.value)}
                class="w-full bg-[#090d16] border border-[#334155] rounded px-2.5 py-1.5 text-slate-200 text-xs focus:outline-none"
              >
                <option value="CRITICAL">🔴 CRITICAL</option>
                <option value="HIGH">🟠 HIGH</option>
                <option value="MEDIUM">🟡 MEDIUM</option>
                <option value="LOW">🔵 LOW</option>
              </select>
            </div>
          </div>

          <div class="grid grid-cols-2 gap-3 font-mono">
            <div>
              <label class="block text-[10px] uppercase text-slate-400 mb-1">Assign Developer</label>
              <select
                value={assignedTo}
                onChange={(e: any) => setAssignedTo(e.target.value)}
                class="w-full bg-[#090d16] border border-[#334155] rounded px-2.5 py-1.5 text-slate-200 text-xs focus:outline-none"
              >
                <option value="">Unassigned</option>
                {users.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.email} ({u.role})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label class="block text-[10px] uppercase text-slate-400 mb-1">Event Category</label>
              <select
                value={eventType}
                onChange={(e: any) => setEventType(e.target.value)}
                class="w-full bg-[#090d16] border border-[#334155] rounded px-2.5 py-1.5 text-slate-200 text-xs focus:outline-none"
              >
                <option value="error">error</option>
                <option value="network_error">network_error</option>
                <option value="memory_leak_warning">memory_leak_warning</option>
                <option value="ui_freeze">ui_freeze</option>
              </select>
            </div>
          </div>

          <div>
            <label class="block font-mono text-[11px] uppercase text-slate-400 mb-1">Target Route / URL</label>
            <input
              type="text"
              value={routeUrl}
              onInput={(e: any) => setRouteUrl(e.target.value)}
              placeholder="http://localhost:3000/api/v1/expense-claim/master-table"
              class="w-full bg-[#090d16] border border-[#334155] rounded px-3 py-1.5 text-slate-300 font-mono text-xs focus:outline-none"
            />
          </div>

          <div>
            <label class="block font-mono text-[11px] uppercase text-slate-400 mb-1">Description / Notes</label>
            <textarea
              rows={3}
              value={description}
              onInput={(e: any) => setDescription(e.target.value)}
              placeholder="Additional investigation notes, steps to reproduce, or V8 stack trace snippet..."
              class="w-full bg-[#090d16] border border-[#334155] rounded px-3 py-2 text-slate-300 font-mono text-xs focus:outline-none"
            />
          </div>

          <div class="pt-3 flex justify-end gap-2 border-t border-[#1e293b]">
            <button
              type="button"
              onClick={onClose}
              class="bg-[#1e293b] hover:bg-[#334155] text-slate-300 px-3 py-1.5 rounded font-mono text-xs font-semibold transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              class="bg-[#3b82f6] hover:bg-blue-600 text-white px-4 py-1.5 rounded font-mono text-xs font-semibold transition-colors inline-flex items-center gap-1.5 shadow disabled:opacity-50"
            >
              <Tag class="w-3.5 h-3.5" />
              {submitting ? 'Creating Ticket...' : 'Create Ticket'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
