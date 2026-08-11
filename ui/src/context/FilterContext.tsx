import { createContext } from 'preact'
import { useState, useContext } from 'preact/hooks'

interface FilterContextType {
  activeTenant: string
  setActiveTenant: (tenant: string) => void
  timeRange: string
  setTimeRange: (range: string) => void
}

const FilterContext = createContext<FilterContextType | undefined>(undefined)

export function FilterProvider({ children }: { children: any }) {
  const [activeTenant, setActiveTenant] = useState<string>('ALL')
  const [timeRange, setTimeRange] = useState<string>('24h')

  return (
    <FilterContext.Provider value={{ activeTenant, setActiveTenant, timeRange, setTimeRange }}>
      {children}
    </FilterContext.Provider>
  )
}

export function useGlobalFilters() {
  const context = useContext(FilterContext)
  if (!context) {
    throw new Error('useGlobalFilters must be used within a FilterProvider')
  }
  return context
}
