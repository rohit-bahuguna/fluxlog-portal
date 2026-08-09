import type { ComponentChildren } from "preact";
import { useState } from "preact/hooks";
import { useAuth } from "../hooks/useAuth";

interface AppShellProps {
  children: ComponentChildren;
  currentPath: string;
  pageTitle?: string;
  pageSubtitle?: string;
  onRefresh?: () => void;
}

export function AppShell({
  children,
  currentPath,
  pageTitle,
  pageSubtitle,
  onRefresh,
}: AppShellProps) {
  const { user, logout } = useAuth();
  const [globalSearch, setGlobalSearch] = useState("");

  const navItems = [
    { path: "/", label: "Overview", icon: "dashboard" },
    { path: "/diagnostics", label: "Diagnostic Stream", icon: "data_object" },
    { path: "/crash-center", label: "Crash Center", icon: "error" },
    { path: "/issues", label: "Issues & Tickets", icon: "confirmation_number" },
    { path: "/session-replay", label: "Session Replay", icon: "play_circle" },
    { path: "/action-logs", label: "Action Logs", icon: "list_alt" },
    ...(user?.role === "ADMIN"
      ? [
          { path: "/user-management", label: "User Management", icon: "group" },
          {
            path: "/client-management",
            label: "Client Management",
            icon: "dns",
          },
        ]
      : []),
  ];

  const activeNavItem = navItems.find(
    (n) =>
      currentPath === n.path ||
      (n.path !== "/" && currentPath.startsWith(n.path)),
  );
  const displayTitle = pageTitle || activeNavItem?.label || "Dashboard";

  return (
    <div class="bg-[#10131a] text-[#e1e2ec] flex h-screen w-full overflow-hidden antialiased font-body-lg">
      {/* SideNavBar - Persistent Left Sidebar */}
      <aside class="bg-[#1d2027] border-r border-[#424754] w-[240px] h-screen flex flex-col z-40 shrink-0">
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
            <span class="font-bold text-sm text-[#e1e2ec] tracking-tight truncate">
              QBH Monitoring
            </span>
          </div>
        </div>

        {/* Nav Items */}
        <nav class="flex-1 overflow-y-auto py-2 flex flex-col gap-1">
          {navItems.map((item) => {
            const isActive =
              currentPath === item.path ||
              (item.path !== "/" && currentPath.startsWith(item.path));
            return (
              <a
                key={item.path}
                href={item.path}
                class={`flex items-center gap-3 px-4 py-2.5 text-sm transition-all duration-200 ${
                  isActive
                    ? "border-l-2 border-[#adc6ff] bg-[#3a4a5f]/20 text-[#adc6ff] font-bold"
                    : "text-[#c2c6d6] hover:bg-[#32353c] hover:text-[#e1e2ec]"
                }`}
              >
                <span class="material-symbols-outlined text-[20px]">
                  {item.icon}
                </span>
                <span>{item.label}</span>
              </a>
            );
          })}
        </nav>

        {/* Footer Identity */}
        <div class="p-4 border-t border-[#424754] flex items-center justify-between bg-[#191b23]/50">
          <div class="flex flex-col min-w-0 pr-2">
            <span class="text-xs text-[#e1e2ec] font-medium truncate">
              {user?.email}
            </span>
            <span class="text-[10px] font-mono text-[#c2c6d6] uppercase">
              {user?.role}
            </span>
          </div>
          <button
            type="button"
            onClick={logout}
            title="Sign Out"
            class="text-[#8c909f] hover:text-white p-1 rounded hover:bg-[#272a31] transition-colors"
          >
            <span class="material-symbols-outlined text-[18px]">logout</span>
          </button>
        </div>
      </aside>

      {/* Main Container - Full Page Width */}
      <div class="flex-1 flex flex-col w-full h-full min-w-0 overflow-hidden">
        {/* Top Header */}
        <header class="bg-[#1d2027] border-b border-[#424754] px-6 py-2.5 flex items-center justify-between shrink-0 h-14">
          <div class="flex items-center gap-2 text-xs font-mono">
            <span class="text-[#e1e2ec] font-bold uppercase">
              {displayTitle}
            </span>
          </div>

          <div class="flex items-center gap-4">
            {/* Global Search */}
            <div class="relative w-64 hidden sm:block">
              <span class="material-symbols-outlined absolute left-2.5 top-1/2 -translate-y-1/2 text-[#8c909f] text-base">
                search
              </span>
              <input
                type="text"
                value={globalSearch}
                onInput={(e: any) => setGlobalSearch(e.target.value)}
                placeholder="Search telemetry..."
                class="w-full bg-[#0b0e15] border border-[#424754] text-[#e1e2ec] font-mono text-xs py-1.5 pl-8 pr-3 focus:outline-none focus:border-[#adc6ff] transition-colors"
              />
            </div>

            {onRefresh && (
              <button
                type="button"
                onClick={onRefresh}
                title="Refresh Metrics"
                class="p-1.5 text-[#8c909f] hover:text-white border border-[#424754] bg-[#0b0e15] rounded hover:bg-[#272a31] transition-colors flex items-center gap-1 text-xs font-mono"
              >
                <span class="material-symbols-outlined text-base">refresh</span>
              </button>
            )}

            <div class="flex items-center gap-2">
              <span class="text-[10px] font-mono uppercase bg-[#3a4a5f]/40 border border-[#424754] text-[#adc6ff] px-2 py-0.5 rounded font-bold">
                ROLE: {user?.role}
              </span>
            </div>
          </div>
        </header>

        {/* Subheader Title Banner (only rendered if pageTitle or pageSubtitle is explicitly supplied) */}
        {(pageTitle || pageSubtitle) && (
          <div class="bg-[#191b23] border-b border-[#424754] px-6 py-2.5 flex items-center justify-between shrink-0">
            <div>
              {pageTitle && (
                <h1 class="text-sm font-bold text-white tracking-tight">
                  {pageTitle}
                </h1>
              )}
              {pageSubtitle && (
                <p class="text-[11px] text-[#c2c6d6]">{pageSubtitle}</p>
              )}
            </div>
          </div>
        )}

        {/* Main Viewport Content - Full Width & Responsive */}
        <main class="flex-1 overflow-y-auto p-6 bg-[#10131a] w-full">
          {children}
        </main>
      </div>
    </div>
  );
}
