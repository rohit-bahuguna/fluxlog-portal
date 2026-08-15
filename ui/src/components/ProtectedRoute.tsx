import type { ComponentChildren } from 'preact'
import { useEffect } from 'preact/hooks'
import { useAuth } from '../hooks/useAuth'
import { ShieldAlert } from 'lucide-preact'
import { LoadingState } from './States'
import { Link, useLocation } from 'wouter'

interface ProtectedRouteProps {
  children: ComponentChildren
  requiredPermission?: string
}

export function ProtectedRoute({ children, requiredPermission }: ProtectedRouteProps) {
  const { user, loading, logout, hasPermission } = useAuth()
  const [, navigate] = useLocation()

  // Redirect to login if user session is invalid
  useEffect(() => {
    if (!loading && !user) {
      navigate('/login', { replace: true })
    }
  }, [loading, user])

  // S7: a user who must change their password cannot use the portal until they do.
  useEffect(() => {
    if (!loading && user && user.mustChangePassword) {
      navigate('/change-password', { replace: true })
    }
  }, [loading, user])

  // Determine allowed pages for root redirection
  const isRoot = window.location.pathname === '/' || window.location.pathname === ''
  const hasRootAccess = requiredPermission ? hasPermission(requiredPermission) : true

  const allowedPages = [
    { permission: 'view_diagnostics', path: '/diagnostics' },
    { permission: 'view_crash_center', path: '/crash-center' },
    { permission: 'view_issues', path: '/issues' },
    { permission: 'view_session_replay', path: '/session-replay' },
    { permission: 'view_action_logs', path: '/action-logs' },
    { permission: 'manage_users', path: '/user-management' },
    { permission: 'manage_clients', path: '/client-management' },
  ]

  const firstAllowed = isRoot && !hasRootAccess
    ? allowedPages.find((p) => hasPermission(p.permission))
    : null

  // Perform client-side redirect if landing on root without view_overview
  useEffect(() => {
    if (firstAllowed) {
      navigate(firstAllowed.path, { replace: true })
    }
  }, [firstAllowed])

  if (loading) {
    return <LoadingState message="Authenticating observability portal..." />
  }

  if (!user) {
    return null
  }

  // Check if the user has absolutely no page permissions assigned
  const pagePermissions = [
    'view_overview',
    'view_diagnostics',
    'view_crash_center',
    'view_issues',
    'view_session_replay',
    'view_action_logs',
    'manage_users',
    'manage_clients',
  ]
  const hasAnyPagePermission = pagePermissions.some((p) => hasPermission(p))

  if (!hasAnyPagePermission) {
    return (
      <div class="min-h-screen bg-[#090d16] flex items-center justify-center p-6 text-slate-200">
        <div class="bg-[#1d2027] border border-yellow-900/40 p-8 rounded max-w-md w-full text-center shadow-2xl">
          <ShieldAlert class="w-12 h-12 text-yellow-500 mx-auto mb-4 animate-pulse" />
          <h2 class="text-xl font-bold text-white mb-2">Account Pending Configuration</h2>
          <p class="text-xs text-slate-400 mb-6 leading-relaxed font-mono">
            No permissions have been assigned to your portal account yet. Please contact your system administrator to assign the appropriate page access roles.
          </p>
          <button
            type="button"
            onClick={logout}
            class="inline-block bg-[#1e293b] hover:bg-[#334155] border border-[#334155] text-slate-300 text-xs font-semibold px-4 py-2 rounded transition-colors cursor-pointer font-mono"
          >
            Sign Out of Account
          </button>
        </div>
      </div>
    )
  }

  // If redirecting to another permitted page, render null to prevent flash of 403 content
  if (firstAllowed) {
    return null
  }

  if (requiredPermission && !hasPermission(requiredPermission)) {
    return (
      <div class="min-h-screen bg-[#090d16] flex items-center justify-center p-6 text-slate-200">
        <div class="bg-[#1d2027] border border-red-900/40 p-8 rounded max-w-md w-full text-center">
          <ShieldAlert class="w-10 h-10 text-red-400 mx-auto mb-3" />
          <h2 class="text-lg font-bold text-white mb-2">Access Denied (403)</h2>
          <p class="text-xs text-slate-400 mb-6">
            Your permissions do not allow you to access this page. Please request the <strong class="text-white font-mono">{requiredPermission}</strong> permission from your administrator.
          </p>
          <Link
            href="/"
            class="inline-block bg-[#3b82f6] hover:bg-blue-600 text-white text-xs font-semibold px-4 py-2 rounded transition-colors"
          >
            Return to System Overview
          </Link>
        </div>
      </div>
    )
  }

  return <>{children}</>
}
