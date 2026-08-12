import type { ComponentChildren } from 'preact'
import { X } from 'lucide-preact'

interface ModalProps {
  isOpen: boolean
  title: string
  onClose: () => void
  children: ComponentChildren
  maxWidth?: string
}

export function Modal({ isOpen, title, onClose, children, maxWidth = 'max-w-md' }: ModalProps) {
  if (!isOpen) return null

  return (
    <div class="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 overflow-hidden animate-fadeIn">
      {/* Click outside backdrop */}
      <div class="fixed inset-0" onClick={onClose} />

      {/* Modal Dialog Card */}
      <div class={`relative bg-[#1d2027] border border-[#1e293b] text-[#f8fafc] rounded shadow-2xl w-full ${maxWidth} z-10 font-sans transition-all duration-300 max-h-[90vh] flex flex-col`}>
        {/* Header */}
        <div class="flex items-center justify-between border-b border-[#1e293b] p-6 pb-3 shrink-0">
          <h3 class="font-bold text-sm text-white font-mono uppercase tracking-wider">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            class="text-slate-400 hover:text-white p-1 rounded hover:bg-[#1e293b] transition-colors"
          >
            <X class="w-4 h-4" />
          </button>
        </div>
        
        {/* Scrollable Children Body */}
        <div class="flex-1 min-h-0 p-6 pt-0 flex flex-col overflow-hidden">
          {children}
        </div>
      </div>
    </div>
  )
}
