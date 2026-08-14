import { useState, useEffect, useRef } from 'preact/hooks'
import { createContext } from 'preact'
import { useContext } from 'preact/hooks'
import { AlertCircle, CheckCircle, Info, AlertTriangle } from 'lucide-preact'

export type ToastType = 'success' | 'error' | 'info' | 'warning'

export interface ToastMessage {
  id: string
  message: string
  type: ToastType
}

interface ToastContextType {
  toasts: ToastMessage[]
  showToast: (message: string, type?: ToastType) => void
  showToastOnReload: (message: string, type?: ToastType) => void
  removeToast: (id: string) => void
}

const ToastContext = createContext<ToastContextType | undefined>(undefined)

export function ToastProvider({ children }: { children: any }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([])
  const timers = useRef<ReturnType<typeof setTimeout>[]>([])

  const removeToast = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }

  const showToast = (message: string, type: ToastType = 'success') => {
    const id = Math.random().toString(36).substring(2, 9)
    setToasts((prev) => [...prev, { id, message, type }])

    // C21: track the auto-remove timer so it never fires after unmount.
    const timer = setTimeout(() => removeToast(id), 4000)
    timers.current.push(timer)
  }

  const showToastOnReload = (message: string, type: ToastType = 'success') => {
    sessionStorage.setItem('pending_toast', JSON.stringify({ message, type }))
  }

  // Check for any pending toasts from a previous page reload
  useEffect(() => {
    const pending = sessionStorage.getItem('pending_toast')
    if (pending) {
      try {
        const parsed = JSON.parse(pending)
        showToast(parsed.message, parsed.type)
      } catch (err) {
        console.error('Failed to parse pending toast', err)
      }
      sessionStorage.removeItem('pending_toast')
    }
    return () => {
      timers.current.forEach(clearTimeout)
      timers.current = []
    }
  }, [])

  return (
    <ToastContext.Provider value={{ toasts, showToast, showToastOnReload, removeToast }}>
      {children}
      {/* Toast container in Top Right Corner */}
      {toasts.length > 0 && (
        <div class="toast toast-top toast-end z-9999 p-4 flex flex-col gap-2 mt-12 mr-2">
          {toasts.map((t) => {
            let alertClass = 'alert-info'
            let Icon = Info
            if (t.type === 'success') {
              alertClass = 'bg-emerald-950/90 border-emerald-800 text-emerald-300'
              Icon = CheckCircle
            } else if (t.type === 'error') {
              alertClass = 'bg-red-950/90 border-red-800 text-red-300'
              Icon = AlertCircle
            } else if (t.type === 'warning') {
              alertClass = 'bg-amber-950/90 border-amber-800 text-amber-300'
              Icon = AlertTriangle
            } else {
              alertClass = 'bg-slate-900/95 border-slate-800 text-slate-300'
            }
            
            return (
              <div
                key={t.id}
                class={`alert ${alertClass} shadow-2xl border rounded p-3 text-xs font-mono flex items-center gap-2.5 animate-toast`}
              >
                <Icon class="w-4 h-4 shrink-0" />
                <span class="font-semibold">{t.message}</span>
              </div>
            )
          })}
        </div>
      )}
    </ToastContext.Provider>
  )
}

export function useToast() {
  const context = useContext(ToastContext)
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider')
  }
  return context
}
