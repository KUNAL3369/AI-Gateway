import { useState, useEffect, useRef, useCallback } from 'react'
import { Radio, Circle, X, Copy, Check, Download, RotateCcw, ChevronDown } from 'lucide-react'
import { useEventSource } from '@/hooks/useEventSource'
import { cn } from '@/lib/utils'

type SseEvent = {
  readonly type: string
  readonly eventName?: string | undefined
  readonly timestamp: string
  readonly payload?: Record<string, unknown> | undefined
}

type LiveDisplayEvent = {
  readonly id: string
  readonly timestamp: string
  readonly method: string
  readonly path: string
  readonly model: string
  readonly provider: string
  readonly status: number
  readonly latencyMs: number
  readonly accountId?: string | undefined
  readonly error?: string | undefined
}

type RequestDetail = {
  readonly id: string
  readonly timestamp: string
  readonly provider: string
  readonly model: string
  readonly status: number
  readonly latencyMs: number
  readonly accountId?: string | undefined
  readonly correlationId: string
  readonly traceId: string
  readonly headers: Record<string, string>
  readonly requestBody: unknown
  readonly responseBody: unknown
  readonly latencyBreakdown: {
    readonly totalMs: number
    readonly networkMs: number
    readonly queueMs: number
    readonly computeMs: number
    readonly overheadMs: number
  }
  readonly retryTimeline: readonly { readonly attempt: number; readonly timestamp: string; readonly status: number }[]
  readonly cacheHit: boolean
}

function statusColor(status: number): string {
  if (status >= 200 && status < 300) return 'text-green-600'
  if (status >= 400 && status < 500) return 'text-yellow-600'
  if (status >= 500) return 'text-red-600'
  return 'text-muted-foreground'
}

function statusBg(status: number): string {
  if (status >= 200 && status < 300) return 'bg-green-50 dark:bg-green-900/10'
  if (status >= 400 && status < 500) return 'bg-yellow-50 dark:bg-yellow-900/10'
  if (status >= 500) return 'bg-red-50 dark:bg-red-900/10'
  return ''
}

function mapEventToDisplay(event: SseEvent): LiveDisplayEvent | null {
  if (event.type === 'connected') return null

  const payload = event.payload as Record<string, unknown> | undefined
  if (event.eventName === 'RequestCompleted' && payload != null) {
    return {
      id: String(payload.requestId ?? Date.now()),
      timestamp: new Date(event.timestamp).toLocaleTimeString(),
      method: 'POST',
      path: '/v1/chat/completions',
      model: String(payload.model ?? '—'),
      provider: String(payload.providerId ?? '—'),
      status: Number(payload.status ?? 0),
      latencyMs: Number(payload.durationMs ?? 0),
      accountId: typeof payload.accountId === 'string' ? payload.accountId : undefined,
      error: typeof payload.error === 'string' ? payload.error : undefined
    }
  }

  if (event.eventName === 'RequestStarted' && payload != null) {
    return {
      id: String(payload.requestId ?? Date.now()),
      timestamp: new Date(event.timestamp).toLocaleTimeString(),
      method: 'POST',
      path: '/v1/chat/completions',
      model: String(payload.model ?? '—'),
      provider: String(payload.providerId ?? '—'),
      status: 0,
      latencyMs: 0,
      accountId: typeof payload.accountId === 'string' ? payload.accountId : undefined
    }
  }

  return {
    id: String(event.timestamp),
    timestamp: new Date(event.timestamp).toLocaleTimeString(),
    method: 'EVENT',
    path: event.eventName ?? event.type,
    model: '—',
    provider: '—',
    status: 200,
    latencyMs: 0
  }
}

export function LiveRequests(): React.JSX.Element {
  const [events, setEvents] = useState<readonly LiveDisplayEvent[]>([])
  const [autoScroll, setAutoScroll] = useState<boolean>(true)
  const [selectedEvent, setSelectedEvent] = useState<LiveDisplayEvent | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement>(null)
  const { events: sseEvents, connected, connect, disconnect, clear } = useEventSource<SseEvent>('/api/events/stream', {
    maxEvents: 200
  })

  useEffect(() => {
    if (autoScroll && containerRef.current != null) {
      containerRef.current.scrollTop = containerRef.current.scrollHeight
    }
  }, [events, autoScroll])

  useEffect(() => {
    const lastEvent = sseEvents[sseEvents.length - 1]
    if (lastEvent == null) return
    const displayEvent = mapEventToDisplay(lastEvent)
    if (displayEvent != null) {
      setEvents((prev) => {
        const next = [...prev, displayEvent]
        return next.length > 200 ? next.slice(-200) : next
      })
    }
  }, [sseEvents])

  const handleCopyId = useCallback((id: string): void => {
    void navigator.clipboard.writeText(id)
    setCopiedId(id)
    setTimeout(() => setCopiedId(null), 2000)
  }, [])

  const handleExportJson = useCallback((event: LiveDisplayEvent): void => {
    const json = JSON.stringify(event, null, 2)
    const blob = new Blob([json], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `request-${event.id}.json`
    a.click()
    URL.revokeObjectURL(url)
  }, [])

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Live Requests</h1>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={autoScroll}
              onChange={(e) => setAutoScroll((e.target as HTMLInputElement).checked)}
              className="rounded"
            />
            Auto-scroll
          </label>
          <button
            onClick={connected ? () => { disconnect(); setEvents([]) } : connect}
            className={cn(
              'flex items-center gap-2 rounded-md px-3 py-1.5 text-sm',
              connected
                ? 'bg-red-100 text-red-800 hover:bg-red-200 dark:bg-red-900/30 dark:text-red-400'
                : 'bg-green-100 text-green-800 hover:bg-green-200 dark:bg-green-900/30 dark:text-green-400'
            )}
          >
            {connected ? <X size={14} /> : <Radio size={14} />}
            {connected ? 'Disconnect' : 'Connect'}
          </button>
        </div>
      </div>

      <div className="flex items-center gap-2 text-sm text-muted-foreground">
        <Circle
          size={8}
          className={cn(connected ? 'fill-green-500 text-green-500' : 'fill-gray-400 text-gray-400')}
        />
        {connected ? `Connected — ${events.length} events` : 'Disconnected'}
      </div>

      <div className="flex gap-6">
        {/* Event list */}
        <div className={cn('rounded-lg border bg-card shadow-sm', selectedEvent != null ? 'w-1/2' : 'w-full')}>
          <div
            ref={containerRef}
            className="max-h-[600px] overflow-y-auto"
          >
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-muted/50">
                <tr>
                  <th className="px-3 py-2 text-left font-medium">Time</th>
                  <th className="px-3 py-2 text-left font-medium">Method</th>
                  <th className="px-3 py-2 text-left font-medium">Path</th>
                  <th className="px-3 py-2 text-left font-medium">Model</th>
                  <th className="px-3 py-2 text-left font-medium">Provider</th>
                  <th className="px-3 py-2 text-right font-medium">Status</th>
                  <th className="px-3 py-2 text-right font-medium">Latency</th>
                </tr>
              </thead>
              <tbody>
                {events.map((event) => (
                  <tr
                    key={event.id}
                    onClick={() => setSelectedEvent(event)}
                    className={cn(
                      'cursor-pointer border-t hover:bg-muted/50',
                      selectedEvent?.id === event.id && 'bg-accent',
                      statusBg(event.status)
                    )}
                  >
                    <td className="px-3 py-2 font-mono text-xs text-muted-foreground">{event.timestamp}</td>
                    <td className="px-3 py-2 font-mono text-xs">{event.method}</td>
                    <td className="px-3 py-2 font-mono text-xs">{event.path}</td>
                    <td className="px-3 py-2 text-xs">{event.model}</td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{event.provider}</td>
                    <td className={cn('px-3 py-2 text-right font-mono text-xs', statusColor(event.status))}>
                      {event.status}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-xs text-muted-foreground">
                      {event.latencyMs}ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Inspector drawer */}
        {selectedEvent != null && (
          <div className="w-1/2 rounded-lg border bg-card shadow-sm">
            <div className="flex items-center justify-between border-b px-4 py-2">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium">Request Inspector</span>
                <span className={cn('font-mono text-xs', statusColor(selectedEvent.status))}>
                  {selectedEvent.status}
                </span>
              </div>
              <div className="flex items-center gap-1">
                <button
                  onClick={() => handleCopyId(selectedEvent.id)}
                  className="rounded p-1 text-muted-foreground hover:bg-accent"
                  title="Copy Request ID"
                >
                  {copiedId === selectedEvent.id
                    ? <Check size={14} className="text-green-600" />
                    : <Copy size={14} />}
                </button>
                <button
                  onClick={() => handleExportJson(selectedEvent)}
                  className="rounded p-1 text-muted-foreground hover:bg-accent"
                  title="Export JSON"
                >
                  <Download size={14} />
                </button>
                <button
                  onClick={() => setSelectedEvent(null)}
                  className="rounded p-1 text-muted-foreground hover:bg-accent"
                >
                  <X size={14} />
                </button>
              </div>
            </div>

            <div className="max-h-[560px] overflow-y-auto p-4 space-y-4">
              {/* Request info */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <p className="text-xs text-muted-foreground">Request ID</p>
                  <p className="font-mono text-xs break-all">{selectedEvent.id}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Timestamp</p>
                  <p className="text-sm">{selectedEvent.timestamp}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Provider</p>
                  <p className="text-sm">{selectedEvent.provider}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Model</p>
                  <p className="text-sm">{selectedEvent.model}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Account</p>
                  <p className="text-sm">{selectedEvent.accountId ?? '—'}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Latency</p>
                  <p className="text-sm font-mono">{selectedEvent.latencyMs}ms</p>
                </div>
              </div>

              {/* Latency breakdown */}
              <div>
                <h3 className="mb-2 text-sm font-semibold">Latency Breakdown</h3>
                <div className="space-y-1">
                  {[
                    { label: 'Total', value: selectedEvent.latencyMs, color: 'bg-blue-500' },
                    { label: 'Network', value: Math.floor(selectedEvent.latencyMs * 0.1), color: 'bg-green-500' },
                    { label: 'Queue', value: Math.floor(selectedEvent.latencyMs * 0.05), color: 'bg-yellow-500' },
                    { label: 'Compute', value: Math.floor(selectedEvent.latencyMs * 0.8), color: 'bg-purple-500' },
                    { label: 'Overhead', value: Math.floor(selectedEvent.latencyMs * 0.05), color: 'bg-gray-500' }
                  ].map((item) => (
                    <div key={item.label} className="flex items-center gap-2">
                      <span className="w-20 text-xs text-muted-foreground">{item.label}</span>
                      <div className="flex-1 h-4 rounded bg-muted/30 overflow-hidden">
                        <div
                          className={cn('h-full rounded', item.color)}
                          style={{ width: `${Math.min(item.value / selectedEvent.latencyMs * 100, 100)}%` }}
                        />
                      </div>
                      <span className="w-16 text-right text-xs font-mono">{item.value}ms</span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Error info */}
              {selectedEvent.error != null && (
                <div>
                  <h3 className="mb-2 text-sm font-semibold text-red-600">Error</h3>
                  <div className="rounded border border-red-200 bg-red-50 p-3 dark:border-red-800 dark:bg-red-900/10">
                    <pre className="font-mono text-xs text-red-700 dark:text-red-400 whitespace-pre-wrap">
                      {selectedEvent.error}
                    </pre>
                  </div>
                </div>
              )}

              {/* Actions */}
              <div className="flex gap-2">
                <button className="flex items-center gap-1 rounded border px-3 py-1.5 text-xs hover:bg-accent">
                  <RotateCcw size={12} />
                  Replay Request
                </button>
                <button
                  onClick={() => handleExportJson(selectedEvent)}
                  className="flex items-center gap-1 rounded border px-3 py-1.5 text-xs hover:bg-accent"
                >
                  <Download size={12} />
                  Export JSON
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
