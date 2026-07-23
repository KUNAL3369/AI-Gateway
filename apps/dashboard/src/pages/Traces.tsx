import { useState, useCallback } from 'react'
import { GitBranch, RefreshCw, ChevronRight, ExternalLink, Copy, Check, Clock } from 'lucide-react'
import { useApi } from '@/hooks/useApi'
import { cn } from '@/lib/utils'

type Trace = {
  readonly traceId: string
  readonly name: string
  readonly startTime: string
  readonly durationMs: number
  readonly spanCount: number
  readonly status: string
  readonly provider: string
  readonly model: string
}

type Span = {
  readonly spanId: string
  readonly name: string
  readonly startTime: string
  readonly durationMs: number
  readonly status: string
  readonly kind: string
  readonly attributes: Record<string, unknown>
  readonly events: readonly unknown[]
}

type TraceDetail = {
  readonly traceId: string
  readonly name: string
  readonly startTime: string
  readonly durationMs: number
  readonly status: string
  readonly attributes: Record<string, unknown>
  readonly spans: readonly Span[]
}

type TracesResponse = { readonly traces: readonly Trace[]; readonly total: number }

function StatusBadge({ status }: { readonly status: string }): React.JSX.Element {
  if (status === 'OK' || status === 'healthy') {
    return (
      <span className="inline-flex items-center rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800 dark:bg-green-900/30 dark:text-green-400">
        OK
      </span>
    )
  }
  return (
    <span className="inline-flex items-center rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800 dark:bg-red-900/30 dark:text-red-400">
      ERROR
    </span>
  )
}

function SpanWaterfall({ spans, traceStartMs }: { readonly spans: readonly Span[]; readonly traceStartMs: number }): React.JSX.Element {
  return (
    <div className="space-y-1">
      {spans.map((span) => {
        const spanStart = new Date(span.startTime).getTime()
        const offsetMs = spanStart - traceStartMs
        const leftPct = Math.min((offsetMs / ((new Date(spans[0]?.startTime ?? Date.now()).getTime()) + (spans[0]?.durationMs ?? 1))) * 100, 95)
        const widthPct = Math.max((span.durationMs / (spans[0]?.durationMs ?? 1)) * 100, 2)

        return (
          <div key={span.spanId} className="flex items-center gap-2">
            <div className="w-32 shrink-0 truncate text-xs text-muted-foreground" title={span.name}>
              {span.name}
            </div>
            <div className="relative h-6 flex-1 rounded bg-muted/30">
              <div
                className={cn(
                  'absolute top-0 h-full rounded',
                  span.status === 'OK' ? 'bg-green-400/60' : 'bg-red-400/60'
                )}
                style={{
                  left: `${Math.min(offsetMs / (spans[0]?.durationMs ?? 1) * 100, 90)}%`,
                  width: `${Math.max(span.durationMs / (spans[0]?.durationMs ?? 1) * 100, 3)}%`
                }}
              />
            </div>
            <span className="w-16 shrink-0 text-right text-xs font-mono text-muted-foreground">
              {span.durationMs}ms
            </span>
          </div>
        )
      })}
    </div>
  )
}

export function Traces(): React.JSX.Element {
  const { data, loading, error, refetch } = useApi<TracesResponse>('/api/traces')
  const [selectedTrace, setSelectedTrace] = useState<Trace | null>(null)
  const [traceDetail, setTraceDetail] = useState<TraceDetail | null>(null)
  const [detailLoading, setDetailLoading] = useState<boolean>(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [statusFilter, setStatusFilter] = useState<string>('all')

  const traces = data?.traces ?? []

  const filteredTraces = statusFilter === 'all'
    ? traces
    : traces.filter((t) => t.status === statusFilter)

  const handleSelectTrace = useCallback(async (trace: Trace): Promise<void> => {
    setSelectedTrace(trace)
    setDetailLoading(true)
    try {
      const response = await fetch(`/api/traces/${trace.traceId}`)
      if (response.ok) {
        const detail = await response.json() as TraceDetail
        setTraceDetail(detail)
      }
    } catch {
      // ignore
    } finally {
      setDetailLoading(false)
    }
  }, [])

  const handleCopyTraceId = useCallback((traceId: string): void => {
    void navigator.clipboard.writeText(traceId)
    setCopiedId(traceId)
    setTimeout(() => setCopiedId(null), 2000)
  }, [])

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Trace Explorer</h1>
          <p className="text-sm text-muted-foreground">Distributed trace viewer with span waterfall</p>
        </div>
        <button
          onClick={refetch}
          className="flex items-center gap-2 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:bg-primary/90"
        >
          <RefreshCw size={14} />
          Refresh
        </button>
      </div>

      {loading && <div className="text-sm text-muted-foreground">Loading traces...</div>}

      {error != null && (
        <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive">
          {error}
        </div>
      )}

      <div className="flex gap-4">
        {/* Trace list */}
        <div className={cn('rounded-lg border bg-card shadow-sm', selectedTrace != null ? 'w-1/2' : 'w-full')}>
          <div className="flex items-center justify-between border-b px-4 py-2">
            <span className="text-sm font-medium">Traces ({filteredTraces.length})</span>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter((e.target as HTMLSelectElement).value)}
              className="rounded border bg-background px-2 py-1 text-xs"
            >
              <option value="all">All</option>
              <option value="OK">OK</option>
              <option value="ERROR">Error</option>
            </select>
          </div>
          <div className="max-h-[600px] overflow-y-auto">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-muted/50">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Trace ID</th>
                  <th className="px-3 py-2 text-left font-medium">Duration</th>
                  <th className="px-3 py-2 text-left font-medium">Spans</th>
                  <th className="px-3 py-2 text-left font-medium">Status</th>
                  <th className="px-3 py-2 text-left font-medium">Provider</th>
                  <th className="px-3 py-2 text-left font-medium">Time</th>
                </tr>
              </thead>
              <tbody>
                {filteredTraces.map((trace) => (
                  <tr
                    key={trace.traceId}
                    onClick={() => { void handleSelectTrace(trace) }}
                    className={cn(
                      'cursor-pointer border-t hover:bg-muted/50',
                      selectedTrace?.traceId === trace.traceId && 'bg-accent'
                    )}
                  >
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1">
                        <code className="font-mono text-xs">{trace.traceId.slice(0, 16)}...</code>
                        <button
                          onClick={(e) => { e.stopPropagation(); handleCopyTraceId(trace.traceId) }}
                          className="text-muted-foreground hover:text-foreground"
                        >
                          {copiedId === trace.traceId
                            ? <Check size={10} className="text-green-600" />
                            : <Copy size={10} />}
                        </button>
                      </div>
                    </td>
                    <td className="px-3 py-2 font-mono text-xs">{trace.durationMs}ms</td>
                    <td className="px-3 py-2 font-mono text-xs">{trace.spanCount}</td>
                    <td className="px-3 py-2"><StatusBadge status={trace.status} /></td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{trace.provider}</td>
                    <td className="px-3 py-2 font-mono text-xs text-muted-foreground">
                      {new Date(trace.startTime).toLocaleTimeString()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Trace detail panel */}
        {selectedTrace != null && (
          <div className="w-1/2 rounded-lg border bg-card shadow-sm">
            <div className="flex items-center justify-between border-b px-4 py-2">
              <div className="flex items-center gap-2">
                <GitBranch size={14} />
                <span className="text-sm font-medium">Trace Detail</span>
              </div>
              <button
                onClick={() => { setSelectedTrace(null); setTraceDetail(null) }}
                className="rounded p-1 text-muted-foreground hover:bg-accent"
              >
                ✕
              </button>
            </div>

            <div className="max-h-[600px] overflow-y-auto p-4 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-xs text-muted-foreground">Trace ID</p>
                  <p className="font-mono text-sm">{selectedTrace.traceId}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Duration</p>
                  <p className="font-mono text-sm">{selectedTrace.durationMs}ms</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Provider</p>
                  <p className="text-sm">{selectedTrace.provider}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Model</p>
                  <p className="text-sm">{selectedTrace.model}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Status</p>
                  <StatusBadge status={selectedTrace.status} />
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Spans</p>
                  <p className="text-sm">{selectedTrace.spanCount}</p>
                </div>
              </div>

              {detailLoading && (
                <div className="text-sm text-muted-foreground">Loading trace detail...</div>
              )}

              {traceDetail != null && (
                <>
                  <div>
                    <h3 className="mb-2 text-sm font-semibold">Span Waterfall</h3>
                    <SpanWaterfall
                      spans={traceDetail.spans}
                      traceStartMs={new Date(traceDetail.spans[0]?.startTime ?? traceDetail.startTime).getTime()}
                    />
                  </div>

                  <div>
                    <h3 className="mb-2 text-sm font-semibold">Spans</h3>
                    <div className="space-y-2">
                      {traceDetail.spans.map((span) => (
                        <div key={span.spanId} className="rounded border p-3">
                          <div className="flex items-center justify-between">
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-medium">{span.name}</span>
                              <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
                                {span.kind}
                              </span>
                            </div>
                            <span className="font-mono text-xs text-muted-foreground">{span.durationMs}ms</span>
                          </div>
                          <div className="mt-2 grid grid-cols-2 gap-1">
                            {Object.entries(span.attributes).map(([key, value]) => (
                              <div key={key} className="text-xs">
                                <span className="text-muted-foreground">{key}:</span>{' '}
                                <span className="font-mono">{String(value)}</span>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div>
                    <h3 className="mb-2 text-sm font-semibold">Attributes</h3>
                    <div className="rounded border bg-muted/30 p-3">
                      <pre className="font-mono text-xs overflow-auto">
                        {JSON.stringify(traceDetail.attributes, null, 2)}
                      </pre>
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
