import Router, { Route } from 'preact-router'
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
    <Router>
      <Route path="/login" component={Login} />
      
      <Route path="/" component={() => (
        <ProtectedRoute>
          <Overview />
        </ProtectedRoute>
      )} />

      <Route path="/diagnostics" component={() => (
        <ProtectedRoute>
          <DiagnosticLogs />
        </ProtectedRoute>
      )} />

      <Route path="/crash-center" component={() => (
        <ProtectedRoute>
          <CrashCenter />
        </ProtectedRoute>
      )} />

      <Route path="/issues" component={() => (
        <ProtectedRoute>
          <Issues />
        </ProtectedRoute>
      )} />

      <Route path="/session-replay" component={() => (
        <ProtectedRoute allowedRoles={['ADMIN', 'DEVELOPER']}>
          <SessionReplay />
        </ProtectedRoute>
      )} />

      <Route path="/session/:sessionId" component={({ matches }: any) => (
        <ProtectedRoute allowedRoles={['ADMIN', 'DEVELOPER']}>
          <SessionReplay sessionId={matches?.sessionId} />
        </ProtectedRoute>
      )} />

      <Route path="/action-logs" component={() => (
        <ProtectedRoute>
          <ActionLogs />
        </ProtectedRoute>
      )} />

      <Route path="/user-management" component={() => (
        <ProtectedRoute allowedRoles={['ADMIN']}>
          <UserManagement />
        </ProtectedRoute>
      )} />

      <Route path="/client-management" component={() => (
        <ProtectedRoute allowedRoles={['ADMIN']}>
          <ClientManagement />
        </ProtectedRoute>
      )} />

      <Route default component={Login} />
    </Router>
  )
}
