import type { ComponentChildren } from 'preact'
import { useAuth } from '../hooks/useAuth'
import { Link } from 'wouter'

interface LayoutProps {
  children: ComponentChildren
  currentPath: string
}

export function Layout({ children, currentPath }: LayoutProps) {
  const { user, logout } = useAuth()

  const navItems = [
    { path: '/', label: 'Overview', icon: 'dashboard' },
    { path: '/crash-center', label: 'Crash Center', icon: 'error' },
    { path: '/action-logs', label: 'Action Logs', icon: 'list_alt' },
    ...(user?.role === 'ADMIN' ? [{ path: '/user-management', label: 'User & Clients', icon: 'group' }] : []),
  ]

  return (
    <div class="bg-[#10131a] text-[#e1e2ec] flex h-screen overflow-hidden antialiased">
      {/* Sidebar Navigation */}
      <aside class="bg-[#1d2027] border-r border-[#424754] w-60 h-full flex flex-col z-40 shrink-0">
        {/* Brand */}
        <div class="p-4 border-b border-[#424754] flex items-center gap-3">
          <div class="w-8 h-8 rounded-full bg-[#3b82f6] flex items-center justify-center shrink-0">
            <span class="material-symbols-outlined text-white text-[20px]" style={{ fontVariationSettings: "'FILL' 1" }}>
              monitor
            </span>
          </div>
          <div class="flex flex-col overflow-hidden">
            <span class="font-bold text-sm text-[#e1e2ec] tracking-tight truncate">FluxLog</span>
            <span class="text-[10px] font-mono text-[#8c909f] uppercase tracking-wider">v2.3.1-PRO</span>
          </div>
        </div>

        {/* Links */}
        <nav class="flex-1 overflow-y-auto py-2 flex flex-col gap-1">
          {navItems.map((item) => {
            const isActive = currentPath === item.path
            return (
              <Link
                key={item.path}
                href={item.path}
                class={`flex items-center gap-3 px-4 py-2.5 text-sm transition-all duration-150 ${
                  isActive
                    ? 'border-l-2 border-[#3b82f6] bg-[#3a4a5f]/20 text-[#3b82f6] font-semibold'
                    : 'text-[#8c909f] hover:bg-[#32353c] hover:text-[#e1e2ec]'
                }`}
              >
                <span class="material-symbols-outlined text-[20px]">{item.icon}</span>
                <span>{item.label}</span>
              </Link>
            )
          })}
        </nav>

        {/* Footer User Info */}
        <div class="p-4 border-t border-[#424754] flex flex-col gap-2">
          <div class="flex items-center justify-between">
            <div class="flex flex-col min-w-0 pr-2">
              <span class="text-xs text-[#e1e2ec] font-medium truncate">{user?.email}</span>
              <span class="text-[10px] font-mono text-[#8c909f] uppercase">{user?.role}</span>
            </div>
            <button
              onClick={logout}
              title="Sign Out"
              class="btn btn-ghost btn-xs text-[#8c909f] hover:text-white p-1"
            >
              <span class="material-symbols-outlined text-[18px]">logout</span>
            </button>
          </div>
        </div>
      </aside>

      {/* Main Workspace Area */}
      <div class="flex-1 flex flex-col min-w-0 h-full overflow-hidden">
        {/* Top Navbar */}
        <header class="bg-[#1d2027] border-b border-[#424754] px-6 py-3 flex items-center justify-between shrink-0">
          <div class="flex items-center gap-3">
            <span class="text-xs font-mono text-[#8c909f] uppercase tracking-wider flex items-center gap-1.5">
              <span class="w-2 h-2 rounded-full bg-emerald-400 animate-pulse"></span>
              ENVIRONMENT: PRODUCTION
            </span>
          </div>

          <div class="flex items-center gap-3">
            <span class={`badge text-[10px] font-bold uppercase font-mono py-2 px-2.5 ${
              user?.role === 'ADMIN' ? 'badge-error' : user?.role === 'DEVELOPER' ? 'badge-info' : 'badge-success'
            }`}>
              ROLE: {user?.role}
            </span>
          </div>
        </header>

        {/* Page Content Viewport */}
        <main class="flex-1 overflow-y-auto p-6 bg-[#10131a]">
          {children}
        </main>
      </div>
    </div>
  )
}
