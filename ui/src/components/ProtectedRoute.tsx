import type { ComponentChildren } from 'preact'
import { useAuth } from '../hooks/useAuth'
import { LoadingState } from './States'
import { ShieldAlert } from 'lucide-preact'
import { Link } from 'wouter'

interface ProtectedRouteProps {
  children: ComponentChildren
  allowedRoles?: Array<'ADMIN' | 'DEVELOPER' | 'TESTER'>
}

export function ProtectedRoute({ children, allowedRoles }: ProtectedRouteProps) {
  const { user, loading } = useAuth()

  if (loading) {
    return <LoadingState message="Authenticating observability portal..." />
  }

  if (!user) {
    window.location.href = '/login'
    return null
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return (
      <div class="min-h-screen bg-[#090d16] flex items-center justify-center p-6 text-slate-200">
        <div class="bg-[#1d2027] border border-red-900/40 p-8 rounded max-w-md w-full text-center">
          <ShieldAlert class="w-10 h-10 text-red-400 mx-auto mb-3" />
          <h2 class="text-lg font-bold text-white mb-2">Access Denied (403)</h2>
          <p class="text-xs text-slate-400 mb-6">
            Your role (<strong class="text-white font-mono">{user.role}</strong>) does not have sufficient permission to access this resource.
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
