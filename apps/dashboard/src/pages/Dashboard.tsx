import { LayoutDashboard, Server, Key, AlertTriangle } from 'lucide-react'
import { useApi } from '@/hooks/useApi'

type HealthStatus = {
  readonly status: string
  readonly version: string
  readonly uptime: number
}

type ProviderData = {
  readonly providers: readonly { readonly id: string; readonly enabled: boolean }[]
}

type AccountData = {
  readonly accounts: readonly { readonly id: string; readonly enabled: boolean }[]
}

type MetricData = {
  readonly totalRequests: number
  readonly errorRate: number
}

type MetricCardProps = {
  readonly title: string
  readonly value: string
  readonly icon: typeof LayoutDashboard
  readonly description?: string | undefined
}

function MetricCard({ title, value, icon: Icon, description }: MetricCardProps): React.JSX.Element {
  return (
    <div className="rounded-lg border bg-card p-6 shadow-sm">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-muted-foreground">{title}</p>
          <p className="mt-1 text-2xl font-bold">{value}</p>
          {description != null && (
            <p className="mt-1 text-xs text-muted-foreground">{description}</p>
          )}
        </div>
        <div className="rounded-md bg-accent p-3">
          <Icon size={20} className="text-muted-foreground" />
        </div>
      </div>
    </div>
  )
}

export function Dashboard(): React.JSX.Element {
  const { data: health, loading, error } = useApi<HealthStatus>('/health')
  const { data: providerData } = useApi<ProviderData>('/api/providers')
  const { data: accountData } = useApi<AccountData>('/api/accounts')
  const { data: metricsData } = useApi<MetricData>('/api/metrics/summary')

  const statusLabel = health?.status === 'ok' ? 'Healthy' : 'Unhealthy'
  const providerCount = providerData?.providers?.length ?? 0
  const accountCount = accountData?.accounts?.length ?? 0

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Dashboard</h1>

      {loading && (
        <div className="text-sm text-muted-foreground">Loading...</div>
      )}

      {error != null && (
        <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive">
          {error}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <MetricCard
          title="Gateway Status"
          value={health != null ? statusLabel : '—'}
          icon={LayoutDashboard}
          description={health?.version != null ? `v${health.version}` : undefined}
        />
        <MetricCard
          title="Providers"
          value={providerCount > 0 ? String(providerCount) : '—'}
          icon={Server}
          description={`${providerCount} adapters registered`}
        />
        <MetricCard
          title="Accounts"
          value={accountCount > 0 ? String(accountCount) : '—'}
          icon={Key}
          description={`${accountCount} provider accounts`}
        />
        <MetricCard
          title="Error Rate"
          value={metricsData != null ? `${metricsData.errorRate.toFixed(1)}%` : '—'}
          icon={AlertTriangle}
          description="Current error rate"
        />
      </div>

      {health != null && (
        <div className="text-sm text-muted-foreground">
          Uptime: {Math.floor(health.uptime / 60)}m {health.uptime % 60}s
        </div>
      )}
    </div>
  )
}
