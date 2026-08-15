import { Route, Switch } from 'wouter'
import { Login } from './pages/Login'
import { ChangePassword } from './pages/ChangePassword'
import { Overview } from './pages/Overview'
import { DiagnosticLogs } from './pages/DiagnosticLogs'
import { CrashCenter } from './pages/CrashCenter'
import { SessionReplay } from './pages/SessionReplay'
import { ActionLogs } from './pages/ActionLogs'
import { Issues } from './pages/Issues'
import { UserManagement } from './pages/UserManagement'
import { ClientManagement } from './pages/ClientManagement'
import { ProtectedRoute } from './components/ProtectedRoute'
import { ToastProvider } from './hooks/useToast'
import './styles/global.css'

// C25: a proper 404 page instead of silently rendering the login screen.
function NotFound() {
  return (
    <div class="min-h-screen flex items-center justify-center bg-[#0d0f14] text-center px-4">
      <div>
        <h1 class="font-mono text-5xl font-bold text-white mb-3">404</h1>
        <p class="text-slate-400 font-mono text-sm mb-6">The page you are looking for does not exist.</p>
        <a href="/" class="inline-block bg-[#3b82f6] hover:bg-blue-600 text-white text-sm font-mono font-semibold px-4 py-2 rounded">
          Back to Overview
        </a>
      </div>
    </div>
  )
}

export function App() {
  return (
    <ToastProvider>
      <Switch>
        <Route path="/login" component={Login} />

        <Route path="/change-password">
          <ChangePassword />
        </Route>

        <Route path="/">
          <ProtectedRoute requiredPermission="view_overview">
            <Overview />
          </ProtectedRoute>
        </Route>

      <Route path="/diagnostics">
        <ProtectedRoute requiredPermission="view_diagnostics">
          <DiagnosticLogs />
        </ProtectedRoute>
      </Route>

      <Route path="/crash-center">
        <ProtectedRoute requiredPermission="view_crash_center">
          <CrashCenter />
        </ProtectedRoute>
      </Route>

      <Route path="/issues">
        <ProtectedRoute requiredPermission="view_issues">
          <Issues />
        </ProtectedRoute>
      </Route>

      <Route path="/session-replay">
        <ProtectedRoute requiredPermission="view_session_replay">
          <SessionReplay />
        </ProtectedRoute>
      </Route>

      <Route path="/session/:sessionId">
        {(params: any) => {
          const sessionId = params ? params.sessionId : ''
          return (
            <ProtectedRoute requiredPermission="view_session_replay">
              <SessionReplay sessionId={sessionId} />
            </ProtectedRoute>
          )
        }}
      </Route>

      <Route path="/action-logs">
        <ProtectedRoute requiredPermission="view_action_logs">
          <ActionLogs />
        </ProtectedRoute>
      </Route>

      <Route path="/user-management">
        <ProtectedRoute requiredPermission="manage_users">
          <UserManagement />
        </ProtectedRoute>
      </Route>

      <Route path="/client-management">
        <ProtectedRoute requiredPermission="manage_clients">
          <ClientManagement />
        </ProtectedRoute>
      </Route>

      {/* Default Catch-all: proper 404 (C25) */}
      <Route>
        <NotFound />
      </Route>
    </Switch>
    </ToastProvider>
  )
}
