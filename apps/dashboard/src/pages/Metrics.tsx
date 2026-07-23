import { useState } from 'react'
import { useApi } from '@/hooks/useApi'
import { LineChart } from '@/components/charts/LineChart'
import { BarChart } from '@/components/charts/BarChart'
import { cn } from '@/lib/utils'

type MetricsData = {
  readonly totalRequests: number
  readonly errorRate: number
  readonly avgLatencyMs: number
  readonly activeConnections: number
  readonly requestsPerMinute: readonly number[]
  readonly errorsByProvider: readonly { readonly provider: string; readonly count: number }[]
  readonly latencyByProvider: readonly { readonly provider: string; readonly latency: number }[]
}

type HourlyData = {
  readonly hourly: readonly { readonly hour: string; readonly requests: number; readonly errors: number; readonly avgLatency: number }[]
}

type DailyData = {
  readonly daily: readonly { readonly date: string; readonly requests: number; readonly errors: number; readonly avgLatency: number; readonly tokens: number; readonly cost: number }[]
}

type TrendsData = {
  readonly trends: readonly { readonly hour: string; readonly success: number; readonly failure: number; readonly retry: number; readonly circuitOpen: number }[]
}

type TopData = {
  readonly category: string
  readonly items: readonly { readonly name: string; readonly requests: number; readonly cost: number }[]
}

type MetricsTab = 'overview' | 'hourly' | 'daily' | 'trends' | 'top'

function generateTimeLabels(count: number): readonly string[] {
  const labels: string[] = []
  const now = new Date()
  for (let i = count - 1; i >= 0; i--) {
    const t = new Date(now.getTime() - i * 60_000)
    labels.push(`${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`)
  }
  return labels
}

function StatCard({ title, value, subtitle, trend }: {
  readonly title: string
  readonly value: string
  readonly subtitle?: string | undefined
  readonly trend?: string | undefined
}): React.JSX.Element {
  return (
    <div className="rounded-lg border bg-card p-4 shadow-sm">
      <p className="text-sm text-muted-foreground">{title}</p>
      <p className="mt-1 text-2xl font-bold">{value}</p>
      {subtitle != null && (
        <p className="mt-1 text-xs text-muted-foreground">{subtitle}</p>
      )}
      {trend != null && (
        <p className={cn('mt-1 text-xs', trend.startsWith('+') ? 'text-red-500' : 'text-green-500')}>
          {trend}
        </p>
      )}
    </div>
  )
}

export function Metrics(): React.JSX.Element {
  const { data: metrics } = useApi<MetricsData>('/api/metrics/summary')
  const { data: hourlyData } = useApi<HourlyData>('/api/metrics/hourly')
  const { data: dailyData } = useApi<DailyData>('/api/metrics/daily')
  const { data: trendsData } = useApi<TrendsData>('/api/metrics/trends')
  const [activeTab, setActiveTab] = useState<MetricsTab>('overview')
  const [topCategory, setTopCategory] = useState<string>('models')
  const { data: topData } = useApi<TopData>(`/api/metrics/top?category=${topCategory}`)

  const timeLabels = generateTimeLabels(12)
  const rpmData = (metrics?.requestsPerMinute ?? []).map((value, i) => ({
    time: timeLabels[i] ?? '',
    requests: value,
  }))

  const errorData = (metrics?.errorsByProvider ?? []).map((e) => ({
    provider: e.provider,
    errors: e.count,
  }))

  const latencyData = (metrics?.latencyByProvider ?? []).map((l) => ({
    provider: l.provider,
    latency: l.latency,
  }))

  const TABS: readonly { readonly id: MetricsTab; readonly label: string }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'hourly', label: 'Hourly' },
    { id: 'daily', label: 'Daily' },
    { id: 'trends', label: 'Trends' },
    { id: 'top', label: 'Top' },
  ]

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Metrics & Analytics</h1>

      {/* Summary stats */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Total Requests"
          value={String(metrics?.totalRequests ?? 0)}
          subtitle="Last 60 minutes"
        />
        <StatCard
          title="Error Rate"
          value={`${(metrics?.errorRate ?? 0).toFixed(1)}%`}
          trend={metrics !== null && metrics.errorRate > 5 ? `+${metrics.errorRate.toFixed(1)}%` : undefined}
        />
        <StatCard
          title="Avg Latency"
          value={`${metrics?.avgLatencyMs ?? 0}ms`}
          subtitle="Across all providers"
        />
        <StatCard
          title="Active Connections"
          value={String(metrics?.activeConnections ?? 0)}
        />
      </div>

      {/* Tabs */}
      <div className="flex gap-1 border-b">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              'px-4 py-2 text-sm font-medium border-b-2 transition-colors',
              activeTab === tab.id
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Overview tab */}
      {activeTab === 'overview' && (
        <div className="space-y-6">
          <div className="rounded-lg border bg-card p-6 shadow-sm">
            <h2 className="mb-4 text-lg font-semibold">Requests per Minute</h2>
            <LineChart
              data={rpmData}
              series={[{ key: 'requests', color: '#3b82f6', name: 'Requests' }]}
              xKey="time"
              height={250}
            />
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-lg border bg-card p-6 shadow-sm">
              <h2 className="mb-4 text-lg font-semibold">Errors by Provider</h2>
              <BarChart
                data={errorData}
                series={[{ key: 'errors', color: '#ef4444', name: 'Errors' }]}
                xKey="provider"
                height={250}
              />
            </div>
            <div className="rounded-lg border bg-card p-6 shadow-sm">
              <h2 className="mb-4 text-lg font-semibold">Latency by Provider (ms)</h2>
              <BarChart
                data={latencyData}
                series={[{ key: 'latency', color: '#8b5cf6', name: 'Latency' }]}
                xKey="provider"
                height={250}
              />
            </div>
          </div>
        </div>
      )}

      {/* Hourly tab */}
      {activeTab === 'hourly' && hourlyData != null && (
        <div className="space-y-6">
          <div className="rounded-lg border bg-card p-6 shadow-sm">
            <h2 className="mb-4 text-lg font-semibold">Requests per Hour (24h)</h2>
            <LineChart
              data={hourlyData.hourly.map((h) => ({ time: h.hour, requests: h.requests }))}
              series={[{ key: 'requests', color: '#3b82f6', name: 'Requests' }]}
              xKey="time"
              height={300}
            />
          </div>
          <div className="rounded-lg border bg-card p-6 shadow-sm">
            <h2 className="mb-4 text-lg font-semibold">Errors per Hour (24h)</h2>
            <BarChart
              data={hourlyData.hourly.map((h) => ({ time: h.hour, errors: h.errors }))}
              series={[{ key: 'errors', color: '#ef4444', name: 'Errors' }]}
              xKey="time"
              height={250}
            />
          </div>
        </div>
      )}

      {/* Daily tab */}
      {activeTab === 'daily' && dailyData != null && (
        <div className="space-y-6">
          <div className="rounded-lg border bg-card p-6 shadow-sm">
            <h2 className="mb-4 text-lg font-semibold">Requests per Day (30d)</h2>
            <BarChart
              data={dailyData.daily.map((d) => ({ date: d.date.slice(5), requests: d.requests }))}
              series={[{ key: 'requests', color: '#3b82f6', name: 'Requests' }]}
              xKey="date"
              height={300}
            />
          </div>
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="rounded-lg border bg-card p-6 shadow-sm">
              <h2 className="mb-4 text-lg font-semibold">Token Usage (30d)</h2>
              <LineChart
                data={dailyData.daily.map((d) => ({ date: d.date.slice(5), tokens: Math.round(d.tokens / 1000) }))}
                series={[{ key: 'tokens', color: '#10b981', name: 'Tokens (K)' }]}
                xKey="date"
                height={250}
              />
            </div>
            <div className="rounded-lg border bg-card p-6 shadow-sm">
              <h2 className="mb-4 text-lg font-semibold">Cost per Day ($)</h2>
              <BarChart
                data={dailyData.daily.map((d) => ({ date: d.date.slice(5), cost: d.cost }))}
                series={[{ key: 'cost', color: '#f59e0b', name: 'Cost ($)' }]}
                xKey="date"
                height={250}
              />
            </div>
          </div>
        </div>
      )}

      {/* Trends tab */}
      {activeTab === 'trends' && trendsData != null && (
        <div className="space-y-6">
          <div className="rounded-lg border bg-card p-6 shadow-sm">
            <h2 className="mb-4 text-lg font-semibold">Success / Failure / Retry Trend</h2>
            <LineChart
              data={trendsData.trends.map((t) => ({
                time: t.hour,
                success: t.success,
                failure: t.failure,
                retry: t.retry
              }))}
              series={[
                { key: 'success', color: '#10b981', name: 'Success' },
                { key: 'failure', color: '#ef4444', name: 'Failure' },
                { key: 'retry', color: '#f59e0b', name: 'Retry' }
              ]}
              xKey="time"
              height={300}
            />
          </div>
          <div className="rounded-lg border bg-card p-6 shadow-sm">
            <h2 className="mb-4 text-lg font-semibold">Circuit Breaker Activity</h2>
            <BarChart
              data={trendsData.trends.map((t) => ({ time: t.hour, opens: t.circuitOpen }))}
              series={[{ key: 'opens', color: '#ef4444', name: 'Circuit Opens' }]}
              xKey="time"
              height={250}
            />
          </div>
        </div>
      )}

      {/* Top tab */}
      {activeTab === 'top' && (
        <div className="space-y-6">
          <div className="flex gap-2">
            {['models', 'keys', 'tenants', 'users'].map((cat) => (
              <button
                key={cat}
                onClick={() => setTopCategory(cat)}
                className={cn(
                  'rounded-full px-3 py-1 text-xs font-medium transition-colors',
                  topCategory === cat
                    ? 'bg-primary text-primary-foreground'
                    : 'bg-muted text-muted-foreground hover:bg-accent'
                )}
              >
                {cat.charAt(0).toUpperCase() + cat.slice(1)}
              </button>
            ))}
          </div>

          {topData != null && (
            <div className="rounded-lg border bg-card shadow-sm">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b bg-muted/50">
                      <th className="px-4 py-3 text-left font-medium">#</th>
                      <th className="px-4 py-3 text-left font-medium">Name</th>
                      <th className="px-4 py-3 text-right font-medium">Requests</th>
                      <th className="px-4 py-3 text-right font-medium">Cost</th>
                    </tr>
                  </thead>
                  <tbody>
                    {topData.items.map((item, i) => (
                      <tr key={item.name} className="border-b last:border-b-0">
                        <td className="px-4 py-3 text-muted-foreground">{i + 1}</td>
                        <td className="px-4 py-3 font-mono text-xs">{item.name}</td>
                        <td className="px-4 py-3 text-right font-mono">{item.requests.toLocaleString()}</td>
                        <td className="px-4 py-3 text-right font-mono">${item.cost.toFixed(2)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
