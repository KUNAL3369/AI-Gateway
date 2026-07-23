import { useState, useCallback } from 'react'
import {
  RefreshCw, AlertTriangle, CheckCircle, Info, Search, Download,
  Bookmark, Pin, Filter, X, FileJson, FileText
} from 'lucide-react'
import { useApi } from '@/hooks/useApi'
import { getApiClient } from '@/api/client'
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
  readonly total?: number
}

function ResultIcon({ result }: { readonly result: AuditEntry['result'] }): React.JSX.Element {
  if (result === 'success') return <CheckCircle size={14} className="text-green-600" />
  if (result === 'failure') return <AlertTriangle size={14} className="text-red-500" />
  return <Info size={14} className="text-blue-500" />
}

function SeverityFromResult({ result }: { readonly result: AuditEntry['result'] }): React.JSX.Element {
  if (result === 'failure') {
    return (
      <span className="inline-flex items-center rounded-full bg-red-100 px-1.5 py-0.5 text-[10px] font-medium text-red-800 dark:bg-red-900/30 dark:text-red-400">
        HIGH
      </span>
    )
  }
  if (result === 'success') {
    return (
      <span className="inline-flex items-center rounded-full bg-green-100 px-1.5 py-0.5 text-[10px] font-medium text-green-800 dark:bg-green-900/30 dark:text-green-400">
        LOW
      </span>
    )
  }
  return (
    <span className="inline-flex items-center rounded-full bg-blue-100 px-1.5 py-0.5 text-[10px] font-medium text-blue-800 dark:bg-blue-900/30 dark:text-blue-400">
      INFO
    </span>
  )
}

export function AuditLog(): React.JSX.Element {
  const [searchQuery, setSearchQuery] = useState<string>('')
  const [resultFilter, setResultFilter] = useState<string>('')
  const [actionFilter, setActionFilter] = useState<string>('')
  const [bookmarked, setBookmarked] = useState<Set<string>>(new Set())
  const [showFilters, setShowFilters] = useState<boolean>(false)

  const queryParams = new URLSearchParams()
  if (searchQuery.length > 0) queryParams.set('q', searchQuery)
  if (resultFilter.length > 0) queryParams.set('result', resultFilter)
  if (actionFilter.length > 0) queryParams.set('action', actionFilter)

  const apiUrl = queryParams.toString().length > 0 ? `/api/audit/search?${queryParams.toString()}` : '/api/audit'
  const { data, loading, error, refetch } = useApi<AuditResponse>(apiUrl)

  const entries = data?.entries ?? []

  const handleExportJson = useCallback(async (): Promise<void> => {
    const response = await getApiClient().get<readonly AuditEntry[]>('/api/audit/export?format=json')
    if (response.data != null) {
      const blob = new Blob([JSON.stringify(response.data, null, 2)], { type: 'application/json' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'audit-export.json'
      a.click()
      URL.revokeObjectURL(url)
    }
  }, [])

  const handleExportCsv = useCallback(async (): Promise<void> => {
    window.open('/api/audit/export?format=csv', '_blank')
  }, [])

  const toggleBookmark = useCallback((id: string): void => {
    setBookmarked((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }, [])

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Security Center</h1>
          <p className="text-sm text-muted-foreground">Audit log with search, filter, and export</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={refetch}
            className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm hover:bg-accent"
          >
            <RefreshCw size={14} />
            Refresh
          </button>
          <button
            onClick={() => { void handleExportJson() }}
            className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm hover:bg-accent"
          >
            <FileJson size={14} />
            JSON
          </button>
          <button
            onClick={() => { void handleExportCsv() }}
            className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm hover:bg-accent"
          >
            <FileText size={14} />
            CSV
          </button>
        </div>
      </div>

      {/* Search and filters */}
      <div className="flex items-center gap-3">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search audit entries..."
            value={searchQuery}
            onChange={(e) => setSearchQuery((e.target as HTMLInputElement).value)}
            className="w-full rounded-md border bg-background pl-9 pr-3 py-1.5 text-sm outline-none focus:ring-1 focus:ring-ring"
          />
        </div>
        <button
          onClick={() => setShowFilters(!showFilters)}
          className={cn(
            'flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm',
            showFilters ? 'bg-accent' : 'hover:bg-accent'
          )}
        >
          <Filter size={14} />
          Filters
        </button>
      </div>

      {showFilters && (
        <div className="flex items-center gap-3 rounded-lg border bg-card p-3">
          <select
            value={resultFilter}
            onChange={(e) => setResultFilter((e.target as HTMLSelectElement).value)}
            className="rounded border bg-background px-3 py-1.5 text-sm"
          >
            <option value="">All Results</option>
            <option value="success">Success</option>
            <option value="failure">Failure</option>
            <option value="info">Info</option>
          </select>
          <input
            type="text"
            placeholder="Action filter (e.g. request, circuit)"
            value={actionFilter}
            onChange={(e) => setActionFilter((e.target as HTMLInputElement).value)}
            className="rounded border bg-background px-3 py-1.5 text-sm outline-none"
          />
          {(resultFilter.length > 0 || actionFilter.length > 0) && (
            <button
              onClick={() => { setResultFilter(''); setActionFilter('') }}
              className="flex items-center gap-1 rounded px-2 py-1 text-xs text-muted-foreground hover:bg-accent"
            >
              <X size={12} />
              Clear
            </button>
          )}
        </div>
      )}

      {loading && <div className="text-sm text-muted-foreground">Loading...</div>}

      {error != null && (
        <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive">
          {error}
        </div>
      )}

      {/* Stats */}
      <div className="grid gap-4 sm:grid-cols-4">
        <div className="rounded-lg border bg-card p-3 shadow-sm">
          <p className="text-xs text-muted-foreground">Total Events</p>
          <p className="text-lg font-bold">{entries.length}</p>
        </div>
        <div className="rounded-lg border bg-card p-3 shadow-sm">
          <p className="text-xs text-muted-foreground">Failures</p>
          <p className="text-lg font-bold text-red-600">{entries.filter((e) => e.result === 'failure').length}</p>
        </div>
        <div className="rounded-lg border bg-card p-3 shadow-sm">
          <p className="text-xs text-muted-foreground">Successes</p>
          <p className="text-lg font-bold text-green-600">{entries.filter((e) => e.result === 'success').length}</p>
        </div>
        <div className="rounded-lg border bg-card p-3 shadow-sm">
          <p className="text-xs text-muted-foreground">Bookmarked</p>
          <p className="text-lg font-bold">{bookmarked.size}</p>
        </div>
      </div>

      <div className="rounded-lg border bg-card shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="px-4 py-3 w-8"></th>
                <th className="px-4 py-3 text-left font-medium">Time</th>
                <th className="px-4 py-3 text-left font-medium">Severity</th>
                <th className="px-4 py-3 text-left font-medium">Action</th>
                <th className="px-4 py-3 text-left font-medium">Actor</th>
                <th className="px-4 py-3 text-left font-medium">Resource</th>
                <th className="px-4 py-3 text-left font-medium">Result</th>
                <th className="px-4 py-3 text-left font-medium">Details</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((entry) => {
                const time = new Date(entry.timestamp)
                const timeStr = `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}:${String(time.getSeconds()).padStart(2, '0')}`

                return (
                  <tr key={entry.id} className="border-b last:border-b-0">
                    <td className="px-4 py-3">
                      <button
                        onClick={() => toggleBookmark(entry.id)}
                        className={cn(
                          'text-muted-foreground hover:text-foreground',
                          bookmarked.has(entry.id) && 'text-yellow-500'
                        )}
                      >
                        <Bookmark size={14} fill={bookmarked.has(entry.id) ? 'currentColor' : 'none'} />
                      </button>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{timeStr}</td>
                    <td className="px-4 py-3">
                      <SeverityFromResult result={entry.result} />
                    </td>
                    <td className="px-4 py-3">
                      <span className="rounded bg-muted px-1.5 py-0.5 text-xs font-medium">
                        {entry.action}
                      </span>
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{entry.actor}</td>
                    <td className="px-4 py-3 font-mono text-xs text-muted-foreground">{entry.resource}</td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1">
                        <ResultIcon result={entry.result} />
                        <span
                          className={cn(
                            'text-xs capitalize',
                            entry.result === 'success' && 'text-green-600',
                            entry.result === 'failure' && 'text-red-500',
                            entry.result === 'info' && 'text-blue-500'
                          )}
                        >
                          {entry.result}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-xs text-muted-foreground max-w-[200px] truncate">
                      {entry.details ?? '—'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
