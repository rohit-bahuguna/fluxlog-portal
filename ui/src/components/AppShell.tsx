import type { ComponentChildren } from 'preact'
import { useState, useEffect } from 'preact/hooks'
import { useAuth } from '../hooks/useAuth'
import { useGlobalFilters } from '../context/FilterContext'
import { getClients } from '../api/clients'
import { LogOut, RefreshCw } from 'lucide-preact'
import { Link } from 'wouter'

interface AppShellProps {
  children: ComponentChildren
  currentPath: string
  pageTitle?: string
  pageSubtitle?: string
  onRefresh?: () => void
}

export function AppShell({
  children,
  currentPath,
  pageTitle,
  pageSubtitle,
  onRefresh,
}: AppShellProps) {
  const { user, logout, hasPermission } = useAuth()
  const { activeTenant, setActiveTenant } = useGlobalFilters()
  const [clients, setClients] = useState<any[]>([])
  const [refreshing, setRefreshing] = useState(false)

  useEffect(() => {
    // Fetch registered clients/projects for dropdown (memoized module-level cache
    // so Overview, Issues, modals & this shell don't fire N parallel /clients calls).
    // C24: refetch on navigation so a newly registered client appears without a reload.
    getClients()
      .then((data) => setClients(data || []))
      .catch((err) => console.error('Failed to load projects list', err))
  }, [currentPath])

  const handleRefresh = async () => {
    if (!onRefresh) return
    setRefreshing(true)
    try {
      await onRefresh()
    } finally {
      setRefreshing(false)
    }
  }

  const navItems = [
    { path: '/', label: 'Overview', icon: 'dashboard', permission: 'view_overview' },
    { path: '/diagnostics', label: 'Diagnostic Stream', icon: 'data_object', permission: 'view_diagnostics' },
    { path: '/crash-center', label: 'Crash Center', icon: 'error', permission: 'view_crash_center' },
    { path: '/issues', label: 'Issues & Tickets', icon: 'confirmation_number', permission: 'view_issues' },
    { path: '/session-replay', label: 'Session Replay', icon: 'play_circle', permission: 'view_session_replay' },
    { path: '/action-logs', label: 'Action Logs', icon: 'list_alt', permission: 'view_action_logs' },
    { path: '/user-management', label: 'User Management', icon: 'group', permission: 'manage_users' },
    { path: '/client-management', label: 'Client Management', icon: 'dns', permission: 'manage_clients' },
  ]

  const filteredNavItems = navItems.filter((item) => hasPermission(item.permission))

  const activeNavItem = filteredNavItems.find(
    (n) => currentPath === n.path || (n.path !== '/' && currentPath.startsWith(n.path))
  )
  const displayTitle = pageTitle || activeNavItem?.label || 'Dashboard'

  return (
    <div class="bg-[#10131a] text-[#e1e2ec] flex h-screen w-full overflow-hidden antialiased font-body-lg">
      {/* SideNavBar - Persistent Left Sidebar */}
      <aside class="bg-[#1d2027] border-r border-[#424754] w-60 h-screen flex flex-col z-40 shrink-0">
        {/* Logo / Header */}
        <div class="p-4 border-b border-[#424754] flex items-center gap-2.5">
          <div class="w-8 h-8 rounded-full bg-[#adc6ff] flex items-center justify-center shrink-0">
            <span
              class="material-symbols-outlined text-[#002e6a] text-[20px]"
              style={{ fontVariationSettings: "'FILL' 1" }}
            >
              monitor
            </span>
          </div>
          <div class="flex flex-col overflow-hidden">
            <span class="font-bold text-sm text-[#e1e2ec] tracking-tight truncate">FluxLog</span>
          </div>
        </div>

        {/* Global Project Selector */}
        <div class="px-4 py-3.5 border-b border-[#424754] bg-[#191b23]/30">
          <label class="block font-mono text-[9px] font-bold uppercase tracking-wider text-slate-400 mb-1.5">
            Active Project
          </label>
          <select
            value={activeTenant}
            onChange={(e: any) => setActiveTenant(e.target.value)}
            class="w-full bg-[#090d16] border border-[#3a4a5f] rounded text-slate-200 font-mono text-xs py-1.5 px-2 focus:outline-none focus:border-[#adc6ff] transition-all"
          >
            <option value="ALL">All Projects</option>
            {clients.map((c) => (
              <option key={c.tenant_id} value={c.tenant_id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>

        {/* Nav Items */}
        <nav class="flex-1 overflow-y-auto py-2 flex flex-col gap-1">
          {filteredNavItems.map((item) => {
            const isActive =
              currentPath === item.path ||
              (item.path !== '/' && currentPath.startsWith(item.path))
            return (
              <Link
                key={item.path}
                href={item.path}
                class={`flex items-center gap-3 px-4 py-2.5 text-sm transition-all duration-200 ${
                  isActive
                    ? 'border-l-2 border-[#adc6ff] bg-[#3a4a5f]/20 text-[#adc6ff] font-bold'
                    : 'text-[#c2c6d6] hover:bg-[#32353c] hover:text-[#e1e2ec]'
                }`}
              >
                <span class="material-symbols-outlined text-[20px]">{item.icon}</span>
                <span>{item.label}</span>
              </Link>
            )
          })}
        </nav>

        {/* Footer Identity */}
        <div class="p-4 border-t border-[#424754] flex items-center justify-between bg-[#191b23]/50">
          <div class="flex flex-col min-w-0 pr-2">
            <span class="text-xs text-[#e1e2ec] font-medium truncate">{user?.email}</span>
            <span class="text-[10px] text-slate-400 font-mono uppercase">{user?.role}</span>
          </div>
          <button
            onClick={logout}
            class="p-1.5 rounded hover:bg-[#32353c] text-slate-400 hover:text-red-400 transition-colors"
            title="Sign Out"
          >
            <LogOut class="w-4 h-4" />
          </button>
        </div>
      </aside>

      {/* Main Workspace Area */}
      <div class="flex-1 flex flex-col min-w-0 relative">
        {/* Top Header Bar */}
        <header class="bg-[#1d2027] border-b border-[#424754] h-14 flex items-center justify-between px-6 z-30 shrink-0">
          <div class="flex flex-col">
            <h2 class="text-sm font-bold text-white tracking-tight">{displayTitle}</h2>
            {pageSubtitle && <span class="text-[10px] text-slate-400 mt-0.5">{pageSubtitle}</span>}
          </div>

          <div class="flex items-center gap-2">
            {onRefresh && (
              <button
                onClick={handleRefresh}
                disabled={refreshing}
                class="flex items-center gap-1.5 bg-[#232731] hover:bg-[#2d313d] border border-[#424754] text-xs font-mono text-slate-300 py-1.5 px-3 rounded select-none transition-colors disabled:opacity-50"
              >
                <RefreshCw class={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                Sync
              </button>
            )}
          </div>
        </header>

        {/* Page Content Wrapper */}
        <main class="flex-1 overflow-y-auto p-6 bg-[#10131a]">{children}</main>
      </div>
    </div>
  )
}
