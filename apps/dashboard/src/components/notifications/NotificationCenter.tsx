import { useState, useCallback } from 'react'
import { Bell, X, CheckCircle, AlertTriangle, Info } from 'lucide-react'
import { useApi } from '@/hooks/useApi'
import { cn } from '@/lib/utils'

type AuditEntry = {
  readonly id: string
  readonly timestamp: string
  readonly action: string
  readonly actor: string
  readonly resource: string
  readonly result: 'success' | 'failure' | 'info'
  readonly details?: string | undefined
}

type AuditResponse = {
  readonly entries: readonly AuditEntry[]
}

function ResultIcon({ result }: { readonly result: AuditEntry['result'] }): React.JSX.Element {
  if (result === 'success') return <CheckCircle size={12} className="text-green-600" />
  if (result === 'failure') return <AlertTriangle size={12} className="text-red-500" />
  return <Info size={12} className="text-blue-500" />
}

function formatTimeAgo(timestamp: string): string {
  const diff = Date.now() - new Date(timestamp).getTime()
  const seconds = Math.floor(diff / 1000)
  if (seconds < 60) return `${seconds}s ago`
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `${minutes}m ago`
  const hours = Math.floor(minutes / 60)
  return `${hours}h ago`
}

export function NotificationCenter(): React.JSX.Element {
  const [isOpen, setIsOpen] = useState<boolean>(false)
  const { data } = useApi<AuditResponse>('/api/audit')

  const entries = data?.entries?.slice(0, 20) ?? []
  const recentFailures = entries.filter((e) => e.result === 'failure').length

  const toggle = useCallback((): void => {
    setIsOpen((prev) => !prev)
  }, [])

  return (
    <div className="relative">
      <button
        onClick={toggle}
        className="relative rounded-md p-2 text-muted-foreground hover:bg-accent"
      >
        <Bell size={18} />
        {recentFailures > 0 && (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-[10px] text-white">
            {recentFailures > 9 ? '9+' : recentFailures}
          </span>
        )}
      </button>

      {isOpen && (
        <>
          <div
            className="fixed inset-0 z-40"
            onClick={toggle}
          />
          <div className="absolute right-0 top-full z-50 mt-2 w-80 rounded-lg border bg-card shadow-lg">
            <div className="flex items-center justify-between border-b px-3 py-2">
              <span className="text-sm font-semibold">Recent Events</span>
              <button onClick={toggle} className="rounded p-1 hover:bg-accent">
                <X size={14} />
              </button>
            </div>
            <div className="max-h-80 overflow-y-auto">
              {entries.length === 0 && (
                <div className="px-3 py-6 text-center text-sm text-muted-foreground">
                  No events yet
                </div>
              )}
              {entries.map((entry) => (
                <div
                  key={entry.id}
                  className="flex items-start gap-2 border-b px-3 py-2 last:border-b-0"
                >
                  <ResultIcon result={entry.result} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-xs font-medium">{entry.action}</p>
                    <p className="truncate text-xs text-muted-foreground">
                      {entry.resource}
                      {entry.details != null && ` — ${entry.details}`}
                    </p>
                  </div>
                  <span className="shrink-0 text-[10px] text-muted-foreground">
                    {formatTimeAgo(entry.timestamp)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  )
}
