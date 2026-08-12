import { useEffect } from 'preact/hooks'
import { Route, Switch } from 'wouter'
import { Login } from './pages/Login'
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

export function App() {
  useEffect(() => {
    const handlePageShow = (event: PageTransitionEvent) => {
      if (event.persisted) {
        window.location.reload()
      }
    }
    window.addEventListener('pageshow', handlePageShow)
    return () => window.removeEventListener('pageshow', handlePageShow)
  }, [])
  return (
    <ToastProvider>
      <Switch>
        <Route path="/login" component={Login} />
        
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

      {/* Default Catch-all */}
      <Route>
        <Login />
      </Route>
    </Switch>
    </ToastProvider>
  )
}
