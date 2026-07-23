import { lazy, Suspense } from 'react'
import { Routes, Route, Navigate } from 'react-router-dom'
import { useAuth } from '@/hooks/useAuth'
import { DashboardLayout } from '@/components/layout/DashboardLayout'

// Lazy-loaded pages for code splitting and performance
const Login = lazy(() => import('@/pages/Login').then((m) => ({ default: m.Login })))
const Dashboard = lazy(() => import('@/pages/Dashboard').then((m) => ({ default: m.Dashboard })))
const Health = lazy(() => import('@/pages/Health').then((m) => ({ default: m.Health })))
const Metrics = lazy(() => import('@/pages/Metrics').then((m) => ({ default: m.Metrics })))
const Providers = lazy(() => import('@/pages/Providers').then((m) => ({ default: m.Providers })))
const Accounts = lazy(() => import('@/pages/Accounts').then((m) => ({ default: m.Accounts })))
const Config = lazy(() => import('@/pages/Config').then((m) => ({ default: m.Config })))
const LiveRequests = lazy(() => import('@/pages/LiveRequests').then((m) => ({ default: m.LiveRequests })))
const AuditLog = lazy(() => import('@/pages/AuditLog').then((m) => ({ default: m.AuditLog })))
const ApiKeys = lazy(() => import('@/pages/ApiKeys').then((m) => ({ default: m.ApiKeys })))
const Alerts = lazy(() => import('@/pages/Alerts').then((m) => ({ default: m.Alerts })))
const Traces = lazy(() => import('@/pages/Traces').then((m) => ({ default: m.Traces })))

function PageLoader(): React.JSX.Element {
  return (
    <div className="flex h-64 items-center justify-center">
      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <div className="h-4 w-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
        Loading...
      </div>
    </div>
  )
}

function ProtectedRoute({ children }: { readonly children: React.ReactNode }): React.JSX.Element {
  const { isAuthenticated } = useAuth()
  if (!isAuthenticated) {
    return <Navigate to="/dashboard/login" replace />
  }
  return <>{children}</>
}

export function App(): React.JSX.Element {
  return (
    <Suspense fallback={<PageLoader />}>
      <Routes>
        <Route path="/dashboard/login" element={<Login />} />
        <Route
          path="/dashboard"
          element={
            <ProtectedRoute>
              <DashboardLayout />
            </ProtectedRoute>
          }
        >
          <Route index element={<Dashboard />} />
          <Route path="health" element={<Health />} />
          <Route path="metrics" element={<Metrics />} />
          <Route path="providers" element={<Providers />} />
          <Route path="accounts" element={<Accounts />} />
          <Route path="config" element={<Config />} />
          <Route path="live" element={<LiveRequests />} />
          <Route path="traces" element={<Traces />} />
          <Route path="audit" element={<AuditLog />} />
          <Route path="alerts" element={<Alerts />} />
          <Route path="api-keys" element={<ApiKeys />} />
        </Route>
        <Route path="*" element={<Navigate to="/dashboard" replace />} />
      </Routes>
    </Suspense>
  )
}
