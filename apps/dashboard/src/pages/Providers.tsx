import { useState, useCallback } from 'react'
import {
  Server, CheckCircle, XCircle, RefreshCw, ChevronRight, X,
  Activity, Zap, Clock, Shield, RotateCcw, Trash2, Power
} from 'lucide-react'
import { useApi } from '@/hooks/useApi'
import { getApiClient } from '@/api/client'
import { cn } from '@/lib/utils'

type Provider = {
  readonly id: string
  readonly type: string
  readonly enabled: boolean
  readonly healthy: boolean
  readonly models: readonly string[]
  readonly accountCount: number
}

type ProviderDetail = {
  readonly id: string
  readonly type: string
  readonly enabled: boolean
  readonly healthy: boolean
  readonly baseUrl: string
  readonly models: readonly string[]
  readonly accounts: readonly { readonly id: string; readonly enabled: boolean }[]
  readonly accountCount: number
  readonly health: {
    readonly lastSuccessAt: string | undefined
    readonly lastFailureAt: string | undefined
    readonly consecutiveFailures: number
    readonly consecutiveSuccesses: number
    readonly totalRequests: number
    readonly totalErrors: number
    readonly errorRate: number
    readonly avgLatencyMs: number
    readonly p50Latency: number
    readonly p95Latency: number
    readonly p99Latency: number
    readonly circuitState: string
    readonly retryCount: number
  }
  readonly uptime: number
  readonly dailyCost: number
  readonly monthlyCost: number
  readonly tokensToday: number
  readonly tokensThisMonth: number
}

type ProviderResponse = { readonly providers: readonly Provider[] }

function StatusBadge({ enabled }: { readonly enabled: boolean }): React.JSX.Element {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium',
        enabled
          ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400'
          : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'
      )}
    >
      {enabled ? 'Enabled' : 'Disabled'}
    </span>
  )
}

function CircuitBadge({ state }: { readonly state: string }): React.JSX.Element {
  const color = state === 'closed'
    ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400'
    : state === 'open'
      ? 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400'
      : 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400'
  return (
    <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium capitalize', color)}>
      {state}
    </span>
  )
}

export function Providers(): React.JSX.Element {
  const { data, loading, error, refetch } = useApi<ProviderResponse>('/api/providers')
  const [selectedProvider, setSelectedProvider] = useState<string | null>(null)
  const [detail, setDetail] = useState<ProviderDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState<boolean>(false)
  const [actionLoading, setActionLoading] = useState<string | null>(null)

  const providers = data?.providers ?? []

  const handleSelectProvider = useCallback(async (id: string): Promise<void> => {
    setSelectedProvider(id)
    setDetailLoading(true)
    try {
      const response = await getApiClient().get<ProviderDetail>(`/api/providers/${id}`)
      if (response.data != null) {
        setDetail(response.data)
      }
    } finally {
      setDetailLoading(false)
    }
  }, [])

  const handleAction = useCallback(async (providerId: string, action: string): Promise<void> => {
    setActionLoading(`${providerId}-${action}`)
    try {
      await getApiClient().post(`/api/providers/${providerId}/${action}`, {})
      void refetch()
      if (selectedProvider === providerId) {
        void handleSelectProvider(providerId)
      }
    } finally {
      setActionLoading(null)
    }
  }, [selectedProvider, refetch, handleSelectProvider])

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Providers</h1>
        <button
          onClick={refetch}
          className="flex items-center gap-2 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:bg-primary/90"
        >
          <RefreshCw size={14} />
          Refresh
        </button>
      </div>

      {loading && <div className="text-sm text-muted-foreground">Loading...</div>}

      {error != null && (
        <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive">
          {error}
        </div>
      )}

      <div className="flex gap-6">
        {/* Provider list */}
        <div className={cn('rounded-lg border bg-card shadow-sm', selectedProvider != null ? 'w-1/2' : 'w-full')}>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="px-4 py-3 text-left font-medium">Provider</th>
                  <th className="px-4 py-3 text-left font-medium">Status</th>
                  <th className="px-4 py-3 text-left font-medium">Health</th>
                  <th className="px-4 py-3 text-left font-medium">Models</th>
                  <th className="px-4 py-3 text-left font-medium">Accounts</th>
                  <th className="px-4 py-3 w-8"></th>
                </tr>
              </thead>
              <tbody>
                {providers.map((provider) => (
                  <tr
                    key={provider.id}
                    onClick={() => { void handleSelectProvider(provider.id) }}
                    className={cn(
                      'cursor-pointer border-b last:border-b-0 hover:bg-muted/50',
                      selectedProvider === provider.id && 'bg-accent'
                    )}
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Server size={16} className="text-muted-foreground" />
                        <div>
                          <span className="font-medium">{provider.id}</span>
                          <span className="ml-2 text-xs text-muted-foreground">{provider.type}</span>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge enabled={provider.enabled} />
                    </td>
                    <td className="px-4 py-3">
                      {provider.healthy ? (
                        <CheckCircle size={16} className="text-green-600" />
                      ) : (
                        <XCircle size={16} className="text-red-500" />
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-wrap gap-1">
                        {provider.models.slice(0, 3).map((model) => (
                          <span key={model} className="rounded bg-muted px-1.5 py-0.5 text-xs">
                            {model}
                          </span>
                        ))}
                        {provider.models.length > 3 && (
                          <span className="text-xs text-muted-foreground">
                            +{provider.models.length - 3}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">{provider.accountCount}</td>
                    <td className="px-4 py-3">
                      <ChevronRight size={14} className="text-muted-foreground" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Detail panel */}
        {selectedProvider != null && (
          <div className="w-1/2 rounded-lg border bg-card shadow-sm">
            <div className="flex items-center justify-between border-b px-4 py-2">
              <div className="flex items-center gap-2">
                <Server size={14} />
                <span className="text-sm font-medium">
                  {detail?.id ?? selectedProvider}
                </span>
              </div>
              <button
                onClick={() => { setSelectedProvider(null); setDetail(null) }}
                className="rounded p-1 text-muted-foreground hover:bg-accent"
              >
                <X size={14} />
              </button>
            </div>

            <div className="max-h-[600px] overflow-y-auto p-4 space-y-4">
              {detailLoading && (
                <div className="text-sm text-muted-foreground">Loading details...</div>
              )}

              {detail != null && (
                <>
                  {/* Status row */}
                  <div className="flex items-center gap-4">
                    <StatusBadge enabled={detail.enabled} />
                    {detail.healthy
                      ? <CheckCircle size={16} className="text-green-600" />
                      : <XCircle size={16} className="text-red-500" />}
                    <CircuitBadge state={detail.health.circuitState} />
                  </div>

                  {/* Health metrics */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="rounded border p-3">
                      <p className="text-xs text-muted-foreground">Total Requests</p>
                      <p className="text-lg font-bold">{detail.health.totalRequests.toLocaleString()}</p>
                    </div>
                    <div className="rounded border p-3">
                      <p className="text-xs text-muted-foreground">Error Rate</p>
                      <p className="text-lg font-bold">{detail.health.errorRate}%</p>
                    </div>
                    <div className="rounded border p-3">
                      <p className="text-xs text-muted-foreground">Avg Latency</p>
                      <p className="text-lg font-bold">{detail.health.avgLatencyMs}ms</p>
                    </div>
                    <div className="rounded border p-3">
                      <p className="text-xs text-muted-foreground">P95 / P99</p>
                      <p className="text-lg font-bold">{detail.health.p95Latency}ms / {detail.health.p99Latency}ms</p>
                    </div>
                    <div className="rounded border p-3">
                      <p className="text-xs text-muted-foreground">Consecutive Success</p>
                      <p className="text-lg font-bold text-green-600">{detail.health.consecutiveSuccesses}</p>
                    </div>
                    <div className="rounded border p-3">
                      <p className="text-xs text-muted-foreground">Consecutive Failures</p>
                      <p className="text-lg font-bold text-red-600">{detail.health.consecutiveFailures}</p>
                    </div>
                    <div className="rounded border p-3">
                      <p className="text-xs text-muted-foreground">Retry Count</p>
                      <p className="text-lg font-bold">{detail.health.retryCount}</p>
                    </div>
                    <div className="rounded border p-3">
                      <p className="text-xs text-muted-foreground">Last Success</p>
                      <p className="text-sm font-mono">{detail.health.lastSuccessAt ?? '—'}</p>
                    </div>
                  </div>

                  {/* Accounts */}
                  {detail.accounts.length > 0 && (
                    <div>
                      <h3 className="mb-2 text-sm font-semibold">Accounts</h3>
                      <div className="space-y-1">
                        {detail.accounts.map((account) => (
                          <div key={account.id} className="flex items-center justify-between rounded border px-3 py-2">
                            <span className="font-mono text-xs">{account.id}</span>
                            <StatusBadge enabled={account.enabled} />
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {/* Operations */}
                  <div>
                    <h3 className="mb-2 text-sm font-semibold">Operations</h3>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        onClick={() => { void handleAction(selectedProvider, detail.enabled ? 'disable' : 'enable') }}
                        disabled={actionLoading === `${selectedProvider}-${detail.enabled ? 'disable' : 'enable'}`}
                        className="flex items-center justify-center gap-2 rounded border px-3 py-2 text-xs hover:bg-accent disabled:opacity-50"
                      >
                        <Power size={12} />
                        {detail.enabled ? 'Disable' : 'Enable'}
                      </button>
                      <button
                        onClick={() => { void handleAction(selectedProvider, 'health-check') }}
                        disabled={actionLoading === `${selectedProvider}-health-check`}
                        className="flex items-center justify-center gap-2 rounded border px-3 py-2 text-xs hover:bg-accent disabled:opacity-50"
                      >
                        <Activity size={12} />
                        Health Check
                      </button>
                      <button
                        onClick={() => { void handleAction(selectedProvider, 'reset-circuit') }}
                        disabled={actionLoading === `${selectedProvider}-reset-circuit`}
                        className="flex items-center justify-center gap-2 rounded border px-3 py-2 text-xs hover:bg-accent disabled:opacity-50"
                      >
                        <RotateCcw size={12} />
                        Reset Circuit
                      </button>
                      <button
                        onClick={() => { void handleAction(selectedProvider, 'clear-cache') }}
                        disabled={actionLoading === `${selectedProvider}-clear-cache`}
                        className="flex items-center justify-center gap-2 rounded border px-3 py-2 text-xs hover:bg-accent disabled:opacity-50"
                      >
                        <Trash2 size={12} />
                        Clear Cache
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
