import {
  Activity, CheckCircle, AlertTriangle, RefreshCw, Server, Cpu,
  Database, Zap, Shield, Clock, HardDrive, Wifi, GitBranch
} from 'lucide-react'
import { useApi } from '@/hooks/useApi'
import { cn } from '@/lib/utils'

type Subsystem = {
  readonly name: string
  readonly status: 'healthy' | 'degraded' | 'unhealthy'
  readonly message: string
  readonly uptime?: number | undefined
  readonly details?: Record<string, unknown> | undefined
}

type HealthData = {
  readonly status: string
  readonly version: string
  readonly uptime: number
  readonly subsystems: readonly Subsystem[]
  readonly memory: {
    readonly heapUsed: number
    readonly heapTotal: number
    readonly rss: number
    readonly external?: number | undefined
  }
  readonly cpu?: {
    readonly loadAvg: number
  } | undefined
}

function StatusIcon({ status }: { readonly status: Subsystem['status'] }): React.JSX.Element {
  if (status === 'healthy') return <CheckCircle size={16} className="text-green-600" />
  if (status === 'degraded') return <AlertTriangle size={16} className="text-yellow-500" />
  return <AlertTriangle size={16} className="text-red-500" />
}

function StatusBadge({ status }: { readonly status: string }): React.JSX.Element {
  const isHealthy = status === 'ok' || status === 'healthy'
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium',
        isHealthy
          ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400'
          : 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-400'
      )}
    >
      <CircleDot className={isHealthy ? 'fill-green-500' : 'fill-red-500'} size={6} />
      {isHealthy ? 'Healthy' : 'Unhealthy'}
    </span>
  )
}

function CircleDot({ className, size }: { readonly className?: string; readonly size: number }): React.JSX.Element {
  return <span className={cn('inline-block rounded-full', className)} style={{ width: size, height: size }} />
}

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const mins = Math.floor((seconds % 3600) / 60)
  const secs = seconds % 60
  const parts: string[] = []
  if (days > 0) parts.push(`${days}d`)
  if (hours > 0) parts.push(`${hours}h`)
  if (mins > 0) parts.push(`${mins}m`)
  parts.push(`${secs}s`)
  return parts.join(' ')
}

function getSubsystemIcon(name: string): typeof Activity {
  const lower = name.toLowerCase()
  if (lower.includes('gateway') || lower.includes('server')) return Server
  if (lower.includes('provider') || lower.includes('registry')) return Zap
  if (lower.includes('event')) return GitBranch
  if (lower.includes('metric') || lower.includes('otel')) return Activity
  if (lower.includes('config')) return Settings
  if (lower.includes('scheduler')) return Clock
  if (lower.includes('circuit')) return Shield
  if (lower.includes('retry')) return RefreshCw
  if (lower.includes('memory')) return HardDrive
  if (lower.includes('cpu')) return Cpu
  if (lower.includes('runtime') || lower.includes('node')) return Wifi
  if (lower.includes('redis') || lower.includes('sqlite') || lower.includes('database')) return Database
  return Activity
}

// Import Settings from lucide (avoid unused import by using it in the icon function)
import { Settings } from 'lucide-react'

export function Health(): React.JSX.Element {
  const { data, loading, error, refetch } = useApi<HealthData>('/api/health/detailed')

  const healthyCount = data?.subsystems.filter((s) => s.status === 'healthy').length ?? 0
  const degradedCount = data?.subsystems.filter((s) => s.status === 'degraded').length ?? 0
  const unhealthyCount = data?.subsystems.filter((s) => s.status === 'unhealthy').length ?? 0

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">System Health</h1>
          <p className="text-sm text-muted-foreground">Comprehensive gateway subsystem monitoring</p>
        </div>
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

      {data != null && (
        <>
          {/* Top-level status */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-lg border bg-card p-4 shadow-sm">
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Activity size={14} />
                Status
              </div>
              <div className="mt-2">
                <StatusBadge status={data.status} />
              </div>
            </div>
            <div className="rounded-lg border bg-card p-4 shadow-sm">
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Server size={14} />
                Version
              </div>
              <p className="mt-2 text-2xl font-bold font-mono">v{data.version}</p>
            </div>
            <div className="rounded-lg border bg-card p-4 shadow-sm">
              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                <Cpu size={14} />
                Uptime
              </div>
              <p className="mt-2 text-2xl font-bold font-mono">{formatUptime(data.uptime)}</p>
            </div>
            <div className="rounded-lg border bg-card p-4 shadow-sm">
              <div className="text-sm text-muted-foreground">Memory (Heap)</div>
              <p className="mt-2 text-2xl font-bold">
                {data.memory.heapUsed}
                <span className="text-sm font-normal text-muted-foreground"> / {data.memory.heapTotal} MB</span>
              </p>
              <p className="text-xs text-muted-foreground">
                RSS: {data.memory.rss} MB
                {data.memory.external != null && ` | External: ${data.memory.external} MB`}
              </p>
            </div>
          </div>

          {/* Health summary */}
          <div className="flex gap-4">
            <div className="flex items-center gap-2 rounded-lg border bg-card px-4 py-2 shadow-sm">
              <CheckCircle size={14} className="text-green-600" />
              <span className="text-sm">{healthyCount} Healthy</span>
            </div>
            {degradedCount > 0 && (
              <div className="flex items-center gap-2 rounded-lg border bg-card px-4 py-2 shadow-sm">
                <AlertTriangle size={14} className="text-yellow-500" />
                <span className="text-sm">{degradedCount} Degraded</span>
              </div>
            )}
            {unhealthyCount > 0 && (
              <div className="flex items-center gap-2 rounded-lg border bg-card px-4 py-2 shadow-sm">
                <AlertTriangle size={14} className="text-red-500" />
                <span className="text-sm">{unhealthyCount} Unhealthy</span>
              </div>
            )}
            {data.cpu != null && (
              <div className="flex items-center gap-2 rounded-lg border bg-card px-4 py-2 shadow-sm">
                <Cpu size={14} className="text-muted-foreground" />
                <span className="text-sm font-mono">Load: {data.cpu.loadAvg}</span>
              </div>
            )}
          </div>

          {/* Subsystems */}
          <div className="rounded-lg border bg-card shadow-sm">
            <div className="border-b px-4 py-3">
              <h2 className="text-sm font-semibold">Subsystems ({data.subsystems.length})</h2>
            </div>
            <div className="divide-y">
              {data.subsystems.map((subsystem) => {
                const Icon = getSubsystemIcon(subsystem.name)
                return (
                  <div key={subsystem.name} className="flex items-center justify-between px-4 py-3">
                    <div className="flex items-center gap-3">
                      <StatusIcon status={subsystem.status} />
                      <Icon size={14} className="text-muted-foreground" />
                      <div>
                        <p className="text-sm font-medium">{subsystem.name}</p>
                        <p className="text-xs text-muted-foreground">{subsystem.message}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-4">
                      {subsystem.details != null && (
                        <div className="hidden text-right lg:block">
                          {Object.entries(subsystem.details).slice(0, 3).map(([key, value]) => (
                            <p key={key} className="text-[10px] text-muted-foreground">
                              {key}: <span className="font-mono">{String(value)}</span>
                            </p>
                          ))}
                        </div>
                      )}
                      {subsystem.uptime !== undefined && (
                        <span className="text-xs text-muted-foreground font-mono">
                          {formatUptime(subsystem.uptime)}
                        </span>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
