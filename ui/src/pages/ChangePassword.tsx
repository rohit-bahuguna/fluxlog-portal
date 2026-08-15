import { useEffect, useState } from 'preact/hooks'
import { useLocation } from 'wouter'
import { useAuth } from '../hooks/useAuth'
import { useToast } from '../hooks/useToast'
import { apiRequest } from '../api/client'
import { LoadingState } from '../components/States'
import { KeyRound, Lock, Loader2, AlertCircle } from 'lucide-preact'

export function ChangePassword() {
  const { user, loading } = useAuth()
  const { showToast, showToastOnReload } = useToast()
  const [, navigate] = useLocation()

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    if (loading) return
    if (!user) {
      navigate('/login', { replace: true })
    } else if (!user.mustChangePassword) {
      navigate('/', { replace: true })
    }
  }, [loading, user])

  if (loading || !user || !user.mustChangePassword) {
    return loading ? <LoadingState message="Checking session..." /> : null
  }

  const handleSubmit = async (e: Event) => {
    e.preventDefault()
    setError('')

    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.')
      return
    }

    setSubmitting(true)
    try {
      await apiRequest('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword, confirmPassword }),
      })
      showToastOnReload('Password changed successfully. Please sign in with your new password.')
      window.location.href = '/'
    } catch (err: any) {
      const errMsg = err.message || 'Failed to change password. Please try again.'
      setError(errMsg)
      showToast(errMsg, 'error')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div class="bg-[#090d16] text-[#f8fafc] min-h-screen flex items-center justify-center p-4 font-sans text-xs antialiased">
      <div class="w-full max-w-sm">
        <div class="bg-[#1d2027] border border-[#1e293b] rounded p-6 flex flex-col gap-5 shadow-2xl">
          {/* Header */}
          <div class="flex flex-col items-center text-center gap-1.5 border-b border-[#1e293b] pb-4">
            <div class="w-8 h-8 rounded bg-[#3b82f6] flex items-center justify-center text-white mb-1">
              <KeyRound class="w-4 h-4" />
            </div>
            <h1 class="text-lg font-bold font-mono text-white tracking-tight">Change Password</h1>
            <p class="text-[11px] text-slate-400">Set a new password to continue using the portal</p>
          </div>

          {error && (
            <div class="bg-red-950/40 border border-red-800 text-red-300 p-2.5 rounded text-[11px] flex items-center gap-2">
              <AlertCircle class="w-4 h-4 text-red-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* Form */}
          <form onSubmit={handleSubmit} class="space-y-3.5">
            <div>
              <label class="block font-mono text-[10px] font-semibold uppercase text-slate-400 mb-1">
                Current Password
              </label>
              <div class="relative">
                <Lock class="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  type="password"
                  required
                  value={currentPassword}
                  onInput={(e: any) => setCurrentPassword(e.target.value)}
                  placeholder="••••••••"
                  class="w-full bg-[#090d16] border border-[#1e293b] rounded text-slate-200 font-mono text-xs py-2 pl-8 pr-3 focus:outline-none focus:border-[#3b82f6] transition-colors"
                />
              </div>
            </div>

            <div>
              <label class="block font-mono text-[10px] font-semibold uppercase text-slate-400 mb-1">
                New Password
              </label>
              <div class="relative">
                <KeyRound class="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  type="password"
                  required
                  value={newPassword}
                  onInput={(e: any) => setNewPassword(e.target.value)}
                  placeholder="8+ chars, upper, lower, number, special"
                  class="w-full bg-[#090d16] border border-[#1e293b] rounded text-slate-200 font-mono text-xs py-2 pl-8 pr-3 focus:outline-none focus:border-[#3b82f6] transition-colors"
                />
              </div>
            </div>

            <div>
              <label class="block font-mono text-[10px] font-semibold uppercase text-slate-400 mb-1">
                Confirm New Password
              </label>
              <div class="relative">
                <KeyRound class="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  type="password"
                  required
                  value={confirmPassword}
                  onInput={(e: any) => setConfirmPassword(e.target.value)}
                  placeholder="••••••••"
                  class="w-full bg-[#090d16] border border-[#1e293b] rounded text-slate-200 font-mono text-xs py-2 pl-8 pr-3 focus:outline-none focus:border-[#3b82f6] transition-colors"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={submitting}
              class="w-full bg-[#3b82f6] hover:bg-blue-600 font-semibold text-white font-mono uppercase text-xs tracking-wider py-2 rounded transition-colors flex items-center justify-center gap-1.5 mt-2"
            >
              {submitting ? (
                <>
                  <Loader2 class="w-3.5 h-3.5 animate-spin" /> Updating...
                </>
              ) : (
                'Update Password'
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}
