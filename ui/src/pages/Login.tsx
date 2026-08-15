import { useState } from 'preact/hooks'
import { useAuth } from '../hooks/useAuth'
import { Terminal, Lock, Mail, Loader2, AlertCircle } from 'lucide-preact'
import { useToast } from '../hooks/useToast'
export function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const { login } = useAuth()
  const { showToast, showToastOnReload } = useToast()

  const handleSubmit = async (e: Event) => {
    e.preventDefault()
    setError('')
    setLoading(true)

    try {
      const user = await login(email, password)
      if (user.mustChangePassword) {
        showToastOnReload('You must set a new password before using the portal.')
        window.location.href = '/change-password'
        return
      }
      showToastOnReload('Successfully signed in!')
      window.location.href = '/'
    } catch (err: any) {
      const errMsg = err.message || 'Authentication failed. Please check credentials.'
      setError(errMsg)
      showToast(errMsg, 'error')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div class="bg-[#090d16] text-[#f8fafc] min-h-screen flex items-center justify-center p-4 font-sans text-xs antialiased">
      <div class="w-full max-w-sm">
        <div class="bg-[#1d2027] border border-[#1e293b] rounded p-6 flex flex-col gap-5 shadow-2xl">
          {/* Header */}
          <div class="flex flex-col items-center text-center gap-1.5 border-b border-[#1e293b] pb-4">
            <div class="w-8 h-8 rounded bg-[#3b82f6] flex items-center justify-center text-white mb-1">
              <Terminal class="w-4 h-4" />
            </div>
            <h1 class="text-lg font-bold font-mono text-white tracking-tight">Monitoring</h1>
            <p class="text-[11px] text-slate-400">Internal Observability & Diagnostics Portal</p>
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
                Email Address
              </label>
              <div class="relative">
                <Mail class="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  type="email"
                  required
                  value={email}
                  onInput={(e: any) => setEmail(e.target.value)}
                  placeholder="you@company.com"
                  class="w-full bg-[#090d16] border border-[#1e293b] rounded text-slate-200 font-mono text-xs py-2 pl-8 pr-3 focus:outline-none focus:border-[#3b82f6] transition-colors"
                />
              </div>
            </div>

            <div>
              <label class="block font-mono text-[10px] font-semibold uppercase text-slate-400 mb-1">
                Password
              </label>
              <div class="relative">
                <Lock class="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  type="password"
                  required
                  value={password}
                  onInput={(e: any) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  class="w-full bg-[#090d16] border border-[#1e293b] rounded text-slate-200 font-mono text-xs py-2 pl-8 pr-3 focus:outline-none focus:border-[#3b82f6] transition-colors"
                />
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              class="w-full bg-[#3b82f6] hover:bg-blue-600 font-semibold text-white font-mono uppercase text-xs tracking-wider py-2 rounded transition-colors flex items-center justify-center gap-1.5 mt-2"
            >
              {loading ? (
                <>
                  <Loader2 class="w-3.5 h-3.5 animate-spin" /> Authenticating...
                </>
              ) : (
                'Sign In to Portal'
              )}
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}
