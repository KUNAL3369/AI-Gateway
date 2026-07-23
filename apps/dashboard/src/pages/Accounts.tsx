import { Key, RefreshCw, CheckCircle, XCircle, AlertTriangle } from 'lucide-react'
import { useApi } from '@/hooks/useApi'
import { cn } from '@/lib/utils'

type Account = {
  readonly id: string
  readonly provider: string
  readonly enabled: boolean
  readonly status: 'active' | 'cooldown' | 'disabled'
  readonly requestCount: number
  readonly errorCount: number
  readonly lastUsed?: string | undefined
}

type AccountResponse = {
  readonly accounts: readonly Account[]
}

function StatusBadge({ status }: { readonly status: Account['status'] }): React.JSX.Element {
  if (status === 'active') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-green-100 px-2 py-0.5 text-xs font-medium text-green-800 dark:bg-green-900/30 dark:text-green-400">
        <CheckCircle size={12} /> Active
      </span>
    )
  }
  if (status === 'cooldown') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-yellow-100 px-2 py-0.5 text-xs font-medium text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400">
        <AlertTriangle size={12} /> Cooldown
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600 dark:bg-gray-800 dark:text-gray-400">
      <XCircle size={12} /> Disabled
    </span>
  )
}

export function Accounts(): React.JSX.Element {
  const { data, loading, error, refetch } = useApi<AccountResponse>('/api/accounts')

  const accounts = data?.accounts ?? []

  const activeCount = accounts.filter((a) => a.status === 'active').length
  const totalRequests = accounts.reduce((sum, a) => sum + a.requestCount, 0)

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Accounts</h1>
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

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="rounded-lg border bg-card p-4 shadow-sm">
          <p className="text-sm text-muted-foreground">Total Accounts</p>
          <p className="mt-1 text-2xl font-bold">{accounts.length}</p>
        </div>
        <div className="rounded-lg border bg-card p-4 shadow-sm">
          <p className="text-sm text-muted-foreground">Active</p>
          <p className="mt-1 text-2xl font-bold">{activeCount}</p>
        </div>
        <div className="rounded-lg border bg-card p-4 shadow-sm">
          <p className="text-sm text-muted-foreground">Total Requests</p>
          <p className="mt-1 text-2xl font-bold">{totalRequests.toLocaleString()}</p>
        </div>
      </div>

      <div className="rounded-lg border bg-card shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/50">
                <th className="px-4 py-3 text-left font-medium">Account</th>
                <th className="px-4 py-3 text-left font-medium">Provider</th>
                <th className="px-4 py-3 text-left font-medium">Status</th>
                <th className="px-4 py-3 text-right font-medium">Requests</th>
                <th className="px-4 py-3 text-right font-medium">Errors</th>
                <th className="px-4 py-3 text-left font-medium">Last Used</th>
              </tr>
            </thead>
            <tbody>
              {accounts.map((account) => (
                <tr
                  key={account.id}
                  className={cn(
                    'border-b last:border-b-0',
                    account.status === 'cooldown' && 'bg-yellow-50/50 dark:bg-yellow-900/5'
                  )}
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <Key size={14} className="text-muted-foreground" />
                      <span className="font-medium">{account.id}</span>
                    </div>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{account.provider}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={account.status} />
                  </td>
                  <td className="px-4 py-3 text-right font-mono">{account.requestCount.toLocaleString()}</td>
                  <td className="px-4 py-3 text-right">
                    <span className={cn('font-mono', account.errorCount > 5 ? 'text-red-600' : 'text-muted-foreground')}>
                      {account.errorCount}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-muted-foreground">{account.lastUsed ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
