import { useState } from 'preact/hooks'
import { Copy, Check } from 'lucide-preact'

interface CodeBlockProps {
  code: string
  title?: string
}

export function CodeBlock({ code, title }: CodeBlockProps) {
  const [copied, setCopied] = useState(false)

  const handleCopy = () => {
    navigator.clipboard.writeText(code)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  return (
    <div class="bg-[#090d16] border border-[#1e293b] rounded overflow-hidden text-xs">
      <div class="bg-[#1d2027] border-b border-[#1e293b] px-3 py-1.5 flex items-center justify-between font-mono text-slate-400">
        <span class="text-[11px] font-medium text-slate-400">{title || 'Trace / Log Payload'}</span>
        <button
          type="button"
          onClick={handleCopy}
          class="flex items-center gap-1 text-[11px] text-slate-400 hover:text-white transition-colors"
        >
          {copied ? (
            <>
              <Check class="w-3 h-3 text-emerald-400" />
              <span class="text-emerald-400">Copied</span>
            </>
          ) : (
            <>
              <Copy class="w-3 h-3" />
              <span>Copy</span>
            </>
          )}
        </button>
      </div>
      <pre class="p-3 font-mono text-slate-300 leading-relaxed overflow-x-auto whitespace-pre font-normal text-[11px]">
        {code}
      </pre>
    </div>
  )
}
