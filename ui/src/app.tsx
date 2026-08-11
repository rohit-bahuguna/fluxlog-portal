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
import './styles/global.css'

export function App() {
  return (
    <Switch>
      <Route path="/login" component={Login} />
      
      <Route path="/">
        <ProtectedRoute>
          <Overview />
        </ProtectedRoute>
      </Route>

      <Route path="/diagnostics">
        <ProtectedRoute>
          <DiagnosticLogs />
        </ProtectedRoute>
      </Route>

      <Route path="/crash-center">
        <ProtectedRoute>
          <CrashCenter />
        </ProtectedRoute>
      </Route>

      <Route path="/issues">
        <ProtectedRoute>
          <Issues />
        </ProtectedRoute>
      </Route>

      <Route path="/session-replay">
        <ProtectedRoute allowedRoles={['ADMIN', 'DEVELOPER']}>
          <SessionReplay />
        </ProtectedRoute>
      </Route>

      <Route path="/session/:sessionId">
        {(params: any) => {
          const sessionId = params ? params.sessionId : ''
          return (
            <ProtectedRoute allowedRoles={['ADMIN', 'DEVELOPER']}>
              <SessionReplay sessionId={sessionId} />
            </ProtectedRoute>
          )
        }}
      </Route>

      <Route path="/action-logs">
        <ProtectedRoute>
          <ActionLogs />
        </ProtectedRoute>
      </Route>

      <Route path="/user-management">
        <ProtectedRoute allowedRoles={['ADMIN']}>
          <UserManagement />
        </ProtectedRoute>
      </Route>

      <Route path="/client-management">
        <ProtectedRoute allowedRoles={['ADMIN']}>
          <ClientManagement />
        </ProtectedRoute>
      </Route>

      {/* Default Catch-all */}
      <Route>
        <Login />
      </Route>
    </Switch>
  )
}
