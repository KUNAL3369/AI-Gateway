import { useState, useCallback } from 'react'
import {
  Bell, Plus, AlertTriangle, CheckCircle, Info, X, Shield,
  RefreshCw, Trash2, Eye, EyeOff
} from 'lucide-react'
import { useApi } from '@/hooks/useApi'
import { getApiClient } from '@/api/client'
import { cn } from '@/lib/utils'

type AlertRule = {
  readonly id: string
  readonly name: string
  readonly type: string
  readonly severity: 'critical' | 'warning' | 'info'
  readonly enabled: boolean
  readonly condition: string
  readonly threshold: number
}

type AlertEntry = {
  readonly id: string
  readonly ruleId: string
  readonly ruleName: string
  readonly severity: 'critical' | 'warning' | 'info'
  readonly message: string
  readonly timestamp: string
  readonly acknowledged: boolean
  readonly suppressed: boolean
  readonly source: string
}

type AlertRulesResponse = { readonly rules: readonly AlertRule[] }
type AlertHistoryResponse = { readonly alerts: readonly AlertEntry[]; readonly total: number }

function SeverityBadge({ severity }: { readonly severity: AlertRule['severity'] }): React.JSX.Element {
  if (severity === 'critical') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800 dark:bg-red-900/30 dark:text-red-400">
        <AlertTriangle size={10} /> Critical
      </span>
    )
  }
  if (severity === 'warning') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full bg-yellow-100 px-2 py-0.5 text-xs font-medium text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400">
        <AlertTriangle size={10} /> Warning
      </span>
    )
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-blue-100 px-2 py-0.5 text-xs font-medium text-blue-800 dark:bg-blue-900/30 dark:text-blue-400">
      <Info size={10} /> Info
    </span>
  )
}

function ResultIcon({ acknowledged }: { readonly acknowledged: boolean }): React.JSX.Element {
  return acknowledged
    ? <CheckCircle size={14} className="text-green-600" />
    : <AlertTriangle size={14} className="text-red-500" />
}

export function Alerts(): React.JSX.Element {
  const { data: rulesData, loading: rulesLoading, refetch: refetchRules } = useApi<AlertRulesResponse>('/api/alerts/rules')
  const { data: historyData, loading: historyLoading, refetch: refetchHistory } = useApi<AlertHistoryResponse>('/api/alerts/history')
  const [showCreateForm, setShowCreateForm] = useState<boolean>(false)
  const [newRuleName, setNewRuleName] = useState<string>('')
  const [newRuleType, setNewRuleType] = useState<string>('high_error_rate')
  const [newRuleSeverity, setNewRuleSeverity] = useState<'critical' | 'warning' | 'info'>('warning')
  const [activeTab, setActiveTab] = useState<'rules' | 'history'>('rules')

  const rules = rulesData?.rules ?? []
  const history = historyData?.alerts ?? []

  const handleCreateRule = useCallback(async (): Promise<void> => {
    if (newRuleName.length === 0) return
    await getApiClient().post('/api/alerts/rules', {
      name: newRuleName,
      type: newRuleType,
      severity: newRuleSeverity,
      threshold: 10,
      condition: `${newRuleType} > threshold`
    })
    setNewRuleName('')
    setShowCreateForm(false)
    void refetchRules()
  }, [newRuleName, newRuleType, newRuleSeverity, refetchRules])

  const handleAcknowledge = useCallback(async (id: string): Promise<void> => {
    await getApiClient().post(`/api/alerts/${id}/acknowledge`, {})
    void refetchHistory()
  }, [refetchHistory])

  const handleSuppress = useCallback(async (id: string): Promise<void> => {
    await getApiClient().post(`/api/alerts/${id}/suppress`, {})
    void refetchHistory()
  }, [refetchHistory])

  const criticalCount = history.filter((a) => a.severity === 'critical' && !a.acknowledged).length
  const warningCount = history.filter((a) => a.severity === 'warning' && !a.acknowledged).length

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Alert Center</h1>
          <p className="text-sm text-muted-foreground">Manage alert rules and view alert history</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => { void refetchRules(); void refetchHistory() }}
            className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm hover:bg-accent"
          >
            <RefreshCw size={14} />
            Refresh
          </button>
          <button
            onClick={() => setShowCreateForm(!showCreateForm)}
            className="flex items-center gap-2 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:bg-primary/90"
          >
            <Plus size={14} />
            New Rule
          </button>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid gap-4 sm:grid-cols-4">
        <div className="rounded-lg border bg-card p-4 shadow-sm">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Shield size={14} />
            Active Rules
          </div>
          <p className="mt-1 text-2xl font-bold">{rules.length}</p>
        </div>
        <div className="rounded-lg border bg-card p-4 shadow-sm">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <AlertTriangle size={14} />
            Critical Alerts
          </div>
          <p className="mt-1 text-2xl font-bold text-red-600">{criticalCount}</p>
        </div>
        <div className="rounded-lg border bg-card p-4 shadow-sm">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Bell size={14} />
            Warning Alerts
          </div>
          <p className="mt-1 text-2xl font-bold text-yellow-600">{warningCount}</p>
        </div>
        <div className="rounded-lg border bg-card p-4 shadow-sm">
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <CheckCircle size={14} />
            Acknowledged
          </div>
          <p className="mt-1 text-2xl font-bold">{history.filter((a) => a.acknowledged).length}</p>
        </div>
      </div>

      {/* Create rule form */}
      {showCreateForm && (
        <div className="rounded-lg border bg-card p-4 shadow-sm">
          <h3 className="mb-3 text-sm font-semibold">Create Alert Rule</h3>
          <div className="grid gap-3 sm:grid-cols-4">
            <input
              type="text"
              placeholder="Rule name"
              value={newRuleName}
              onChange={(e) => setNewRuleName((e.target as HTMLInputElement).value)}
              className="rounded-md border bg-background px-3 py-1.5 text-sm outline-none focus:ring-1 focus:ring-ring"
            />
            <select
              value={newRuleType}
              onChange={(e) => setNewRuleType((e.target as HTMLSelectElement).value)}
              className="rounded-md border bg-background px-3 py-1.5 text-sm outline-none"
            >
              <option value="high_error_rate">High Error Rate</option>
              <option value="high_latency">High Latency</option>
              <option value="circuit_open">Circuit Open</option>
              <option value="quota_exceeded">Quota Exceeded</option>
              <option value="provider_offline">Provider Offline</option>
            </select>
            <select
              value={newRuleSeverity}
              onChange={(e) => setNewRuleSeverity((e.target as HTMLSelectElement).value as 'critical' | 'warning' | 'info')}
              className="rounded-md border bg-background px-3 py-1.5 text-sm outline-none"
            >
              <option value="critical">Critical</option>
              <option value="warning">Warning</option>
              <option value="info">Info</option>
            </select>
            <button
              onClick={() => { void handleCreateRule() }}
              className="rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:bg-primary/90"
            >
              Create
            </button>
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 border-b">
        <button
          onClick={() => setActiveTab('rules')}
          className={cn(
            'px-4 py-2 text-sm font-medium border-b-2 transition-colors',
            activeTab === 'rules'
              ? 'border-primary text-primary'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          )}
        >
          Rules ({rules.length})
        </button>
        <button
          onClick={() => setActiveTab('history')}
          className={cn(
            'px-4 py-2 text-sm font-medium border-b-2 transition-colors',
            activeTab === 'history'
              ? 'border-primary text-primary'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          )}
        >
          History ({history.length})
        </button>
      </div>

      {/* Rules tab */}
      {activeTab === 'rules' && (
        <div className="rounded-lg border bg-card shadow-sm">
          {rulesLoading && <div className="p-4 text-sm text-muted-foreground">Loading...</div>}
          {!rulesLoading && rules.length === 0 && (
            <div className="p-8 text-center text-sm text-muted-foreground">
              No alert rules configured. Create one to get started.
            </div>
          )}
          <div className="divide-y">
            {rules.map((rule) => (
              <div key={rule.id} className="flex items-center justify-between px-4 py-3">
                <div className="flex items-center gap-3">
                  <SeverityBadge severity={rule.severity} />
                  <div>
                    <p className="text-sm font-medium">{rule.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {rule.type} — threshold: {rule.threshold}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className={cn(
                    'text-xs',
                    rule.enabled ? 'text-green-600' : 'text-muted-foreground'
                  )}>
                    {rule.enabled ? 'Active' : 'Disabled'}
                  </span>
                  <button
                    onClick={async () => {
                      await getApiClient().delete(`/api/alerts/rules/${rule.id}`)
                      void refetchRules()
                    }}
                    className="rounded p-1 text-muted-foreground hover:text-red-500"
                  >
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* History tab */}
      {activeTab === 'history' && (
        <div className="rounded-lg border bg-card shadow-sm">
          {historyLoading && <div className="p-4 text-sm text-muted-foreground">Loading...</div>}
          {!historyLoading && history.length === 0 && (
            <div className="p-8 text-center text-sm text-muted-foreground">
              No alerts in history.
            </div>
          )}
          <div className="divide-y">
            {history.map((alert) => (
              <div key={alert.id} className="flex items-center justify-between px-4 py-3">
                <div className="flex items-center gap-3">
                  <ResultIcon acknowledged={alert.acknowledged} />
                  <div>
                    <div className="flex items-center gap-2">
                      <p className="text-sm font-medium">{alert.ruleName}</p>
                      <SeverityBadge severity={alert.severity} />
                    </div>
                    <p className="text-xs text-muted-foreground">{alert.message}</p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-muted-foreground">
                    {new Date(alert.timestamp).toLocaleString()}
                  </span>
                  {!alert.acknowledged && (
                    <button
                      onClick={() => { void handleAcknowledge(alert.id) }}
                      className="rounded p-1 text-muted-foreground hover:text-green-600"
                      title="Acknowledge"
                    >
                      <CheckCircle size={14} />
                    </button>
                  )}
                  {!alert.suppressed && (
                    <button
                      onClick={() => { void handleSuppress(alert.id) }}
                      className="rounded p-1 text-muted-foreground hover:text-yellow-600"
                      title="Suppress"
                    >
                      <EyeOff size={14} />
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}
