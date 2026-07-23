import { useState, useCallback } from 'react'
import {
  Settings, RefreshCw, Save, AlertCircle, CheckCircle, Clock,
  GitBranch, ArrowLeftRight, Download, Upload, History
} from 'lucide-react'
import { useApi } from '@/hooks/useApi'
import { getApiClient } from '@/api/client'
import { cn } from '@/lib/utils'

type ConfigData = {
  readonly providers?: Record<string, unknown>
  readonly accounts?: readonly unknown[]
  readonly routing?: Record<string, unknown>
  readonly server?: Record<string, unknown>
  readonly security?: Record<string, unknown>
  readonly circuitBreaker?: Record<string, unknown>
  readonly retry?: Record<string, unknown>
  readonly [key: string]: unknown
}

type ValidationResult = {
  readonly valid: boolean
  readonly errors: readonly string[]
  readonly warnings: readonly string[]
}

type ConfigVersion = {
  readonly id: string
  readonly timestamp: string
  readonly description: string
  readonly appliedBy: string
}

type ConfigVersionsResponse = {
  readonly versions: readonly ConfigVersion[]
}

type DiffChange = {
  readonly key: string
  readonly type: string
  readonly from?: unknown
  readonly to?: unknown
}

type DiffResponse = {
  readonly changes: readonly DiffChange[]
  readonly totalChanges: number
}

type ConfigTab = 'editor' | 'validate' | 'versions' | 'diff'

export function Config(): React.JSX.Element {
  const { data, loading, error, refetch } = useApi<ConfigData>('/api/config')
  const { data: versionsData } = useApi<ConfigVersionsResponse>('/api/config/versions')
  const [jsonText, setJsonText] = useState<string>('')
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'success' | 'error'>('idle')
  const [saveError, setSaveError] = useState<string | null>(null)
  const [activeTab, setActiveTab] = useState<ConfigTab>('editor')
  const [validationResult, setValidationResult] = useState<ValidationResult | null>(null)
  const [diffResult, setDiffResult] = useState<DiffResponse | null>(null)
  const [diffFrom, setDiffFrom] = useState<string>('')

  const displayText = jsonText.length > 0 ? jsonText : (data != null ? JSON.stringify(data, null, 2) : '')

  const handleTextChange = useCallback((value: string): void => {
    setJsonText(value)
    setSaveStatus('idle')
  }, [])

  const handleSave = useCallback(async (): Promise<void> => {
    setSaveStatus('saving')
    setSaveError(null)

    try {
      const parsed = JSON.parse(jsonText) as unknown
      const response = await getApiClient().put('/api/config', parsed)
      if (response.error != null) {
        setSaveStatus('error')
        setSaveError(response.error)
      } else {
        setSaveStatus('success')
        setJsonText('')
      }
    } catch (err: unknown) {
      setSaveStatus('error')
      setSaveError(err instanceof Error ? err.message : 'Invalid JSON')
    }
  }, [jsonText])

  const handleValidate = useCallback(async (): Promise<void> => {
    try {
      const parsed = JSON.parse(displayText) as Record<string, unknown>
      const response = await getApiClient().post<ValidationResult>('/api/config/validate', parsed)
      if (response.data != null) {
        setValidationResult(response.data)
      }
    } catch (err: unknown) {
      setValidationResult({
        valid: false,
        errors: [err instanceof Error ? err.message : 'Invalid JSON'],
        warnings: []
      })
    }
  }, [displayText])

  const handleDiff = useCallback(async (): Promise<void> => {
    try {
      const fromParsed = diffFrom.length > 0 ? JSON.parse(diffFrom) as Record<string, unknown> : {}
      const toParsed = displayText.length > 0 ? JSON.parse(displayText) as Record<string, unknown> : {}
      const response = await getApiClient().post<DiffResponse>('/api/config/diff', {
        from: fromParsed,
        to: toParsed
      })
      if (response.data != null) {
        setDiffResult(response.data)
      }
    } catch (err: unknown) {
      setDiffResult({ changes: [], totalChanges: 0 })
    }
  }, [diffFrom, displayText])

  const handleExport = useCallback(async (): Promise<void> => {
    window.open('/api/config/export', '_blank')
  }, [])

  const sections = data != null ? Object.keys(data) : []
  const versions = versionsData?.versions ?? []

  const TABS: readonly { readonly id: ConfigTab; readonly label: string; readonly icon: typeof Settings }[] = [
    { id: 'editor', label: 'Editor', icon: Settings },
    { id: 'validate', label: 'Validate', icon: CheckCircle },
    { id: 'versions', label: 'Versions', icon: History },
    { id: 'diff', label: 'Diff', icon: ArrowLeftRight },
  ]

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Configuration Management</h1>
          <p className="text-sm text-muted-foreground">Edit, validate, and manage gateway configuration</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={refetch}
            className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm hover:bg-accent"
          >
            <RefreshCw size={14} />
            Reload
          </button>
          <button
            onClick={() => { void handleExport() }}
            className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm hover:bg-accent"
          >
            <Download size={14} />
            Export
          </button>
          <button
            onClick={handleSave}
            disabled={jsonText.length === 0 || saveStatus === 'saving'}
            className="flex items-center gap-2 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            <Save size={14} />
            {saveStatus === 'saving' ? 'Saving...' : 'Validate & Save'}
          </button>
        </div>
      </div>

      {loading && <div className="text-sm text-muted-foreground">Loading...</div>}

      {error != null && (
        <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive">
          {error}
        </div>
      )}

      {saveStatus === 'success' && (
        <div className="rounded-lg border border-green-200 bg-green-50 p-4 text-sm text-green-800 dark:border-green-800 dark:bg-green-900/20 dark:text-green-400">
          Configuration validated successfully.
        </div>
      )}

      {saveStatus === 'error' && saveError != null && (
        <div className="flex items-center gap-2 rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive">
          <AlertCircle size={16} />
          {saveError}
        </div>
      )}

      {/* Config sections overview */}
      {data != null && sections.length > 0 && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {sections.map((section) => (
            <div
              key={section}
              className="flex items-center gap-3 rounded-lg border bg-card p-4 shadow-sm"
            >
              <Settings size={18} className="text-muted-foreground" />
              <div>
                <p className="font-medium capitalize">{section}</p>
                <p className="text-xs text-muted-foreground">
                  {typeof data[section] === 'object' ? 'Object' : 'Value'}
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 border-b">
        {TABS.map((tab) => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={cn(
              'flex items-center gap-1.5 px-4 py-2 text-sm font-medium border-b-2 transition-colors',
              activeTab === tab.id
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            )}
          >
            <tab.icon size={14} />
            {tab.label}
          </button>
        ))}
      </div>

      {/* Editor tab */}
      {activeTab === 'editor' && (
        <div className="rounded-lg border bg-card shadow-sm">
          <div className="flex items-center justify-between border-b px-4 py-2">
            <span className="text-sm font-medium">gateway.config.json</span>
            <span className="text-xs text-muted-foreground">Edit and validate</span>
          </div>
          <textarea
            value={displayText}
            onChange={(e) => handleTextChange((e.target as HTMLTextAreaElement).value)}
            spellCheck={false}
            className="w-full resize-y bg-transparent p-4 font-mono text-sm leading-relaxed outline-none"
            rows={30}
          />
        </div>
      )}

      {/* Validate tab */}
      {activeTab === 'validate' && (
        <div className="space-y-4">
          <button
            onClick={() => { void handleValidate() }}
            className="flex items-center gap-2 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:bg-primary/90"
          >
            <CheckCircle size={14} />
            Run Validation
          </button>

          {validationResult != null && (
            <div className="rounded-lg border bg-card p-4 shadow-sm">
              <div className="mb-3 flex items-center gap-2">
                {validationResult.valid
                  ? <CheckCircle size={16} className="text-green-600" />
                  : <AlertCircle size={16} className="text-red-500" />}
                <span className="text-sm font-medium">
                  {validationResult.valid ? 'Configuration is valid' : 'Configuration has errors'}
                </span>
              </div>

              {validationResult.errors.length > 0 && (
                <div className="mb-3">
                  <p className="mb-1 text-xs font-semibold text-red-600">Errors</p>
                  <ul className="list-inside list-disc space-y-1">
                    {validationResult.errors.map((err, i) => (
                      <li key={i} className="text-xs text-red-600">{err}</li>
                    ))}
                  </ul>
                </div>
              )}

              {validationResult.warnings.length > 0 && (
                <div>
                  <p className="mb-1 text-xs font-semibold text-yellow-600">Warnings</p>
                  <ul className="list-inside list-disc space-y-1">
                    {validationResult.warnings.map((warn, i) => (
                      <li key={i} className="text-xs text-yellow-600">{warn}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Versions tab */}
      {activeTab === 'versions' && (
        <div className="rounded-lg border bg-card shadow-sm">
          <div className="border-b px-4 py-3">
            <h3 className="text-sm font-semibold">Configuration Version History</h3>
          </div>
          {versions.length === 0 ? (
            <div className="p-8 text-center text-sm text-muted-foreground">
              No configuration versions recorded yet.
            </div>
          ) : (
            <div className="divide-y">
              {versions.map((version) => (
                <div key={version.id} className="flex items-center justify-between px-4 py-3">
                  <div className="flex items-center gap-3">
                    <GitBranch size={14} className="text-muted-foreground" />
                    <div>
                      <p className="text-sm font-medium">{version.description}</p>
                      <p className="text-xs text-muted-foreground">
                        Applied by {version.appliedBy} at {new Date(version.timestamp).toLocaleString()}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono text-xs text-muted-foreground">{version.id}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Diff tab */}
      {activeTab === 'diff' && (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Base Config (JSON)</label>
              <textarea
                value={diffFrom}
                onChange={(e) => setDiffFrom((e.target as HTMLTextAreaElement).value)}
                placeholder="Paste base configuration JSON here..."
                spellCheck={false}
                className="w-full resize-y rounded border bg-background p-3 font-mono text-xs outline-none"
                rows={10}
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Current Config</label>
              <textarea
                value={displayText}
                readOnly
                spellCheck={false}
                className="w-full resize-y rounded border bg-muted/30 p-3 font-mono text-xs outline-none"
                rows={10}
              />
            </div>
          </div>
          <button
            onClick={() => { void handleDiff() }}
            className="flex items-center gap-2 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:bg-primary/90"
          >
            <ArrowLeftRight size={14} />
            Compare Configs
          </button>

          {diffResult != null && (
            <div className="rounded-lg border bg-card shadow-sm">
              <div className="border-b px-4 py-2">
                <span className="text-sm font-medium">
                  {diffResult.totalChanges} change{diffResult.totalChanges !== 1 ? 's' : ''} found
                </span>
              </div>
              {diffResult.changes.length === 0 ? (
                <div className="p-8 text-center text-sm text-muted-foreground">
                  No differences found.
                </div>
              ) : (
                <div className="divide-y">
                  {diffResult.changes.map((change) => (
                    <div key={change.key} className="flex items-center gap-3 px-4 py-2">
                      <span className={cn(
                        'inline-flex items-center rounded px-1.5 py-0.5 text-[10px] font-medium',
                        change.type === 'added' && 'bg-green-100 text-green-800',
                        change.type === 'removed' && 'bg-red-100 text-red-800',
                        change.type === 'modified' && 'bg-yellow-100 text-yellow-800'
                      )}>
                        {change.type.toUpperCase()}
                      </span>
                      <span className="font-mono text-xs">{change.key}</span>
                      {change.type === 'modified' && (
                        <span className="text-xs text-muted-foreground truncate max-w-md">
                          {JSON.stringify(change.from)} → {JSON.stringify(change.to)}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
