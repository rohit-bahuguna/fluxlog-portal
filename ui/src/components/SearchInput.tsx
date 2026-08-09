import { Search } from 'lucide-preact'

interface SearchInputProps {
  value: string
  onInput: (val: string) => void
  placeholder?: string
}

export function SearchInput({ value, onInput, placeholder = 'Search...' }: SearchInputProps) {
  return (
    <div class="relative w-full max-w-xs">
      <Search class="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
      <input
        type="text"
        value={value}
        onInput={(e: any) => onInput(e.target.value)}
        placeholder={placeholder}
        class="w-full bg-[#090d16] border border-[#334155] rounded text-slate-200 font-sans text-xs py-1.5 pl-8 pr-3 focus:outline-none focus:border-[#3b82f6] placeholder-slate-600 transition-colors"
      />
    </div>
  )
}
