import { useState, useCallback } from 'react'
import {
  KeyRound, Plus, Eye, EyeOff, RefreshCw, Trash2, Copy, Check,
  Power, Shield, Clock, AlertTriangle
} from 'lucide-react'
import { useApi } from '@/hooks/useApi'
import { getApiClient } from '@/api/client'
import { cn } from '@/lib/utils'

type ApiKeyEntry = {
  readonly id: string
  readonly name: string
  readonly keyPreview: string
  readonly scopes: readonly string[]
  readonly createdAt: string
  readonly lastUsed?: string | undefined
  readonly enabled: boolean
}

type ApiKeysResponse = {
  readonly keys: readonly ApiKeyEntry[]
}

type CreateKeyResponse = {
  readonly id: string
  readonly key: string
  readonly name: string
  readonly message: string
}

export function ApiKeys(): React.JSX.Element {
  const { data, loading, error, refetch } = useApi<ApiKeysResponse>('/api/keys')
  const [showKeys, setShowKeys] = useState<Record<string, boolean>>({})
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [newKeyRaw, setNewKeyRaw] = useState<string | null>(null)
  const [creating, setCreating] = useState<boolean>(false)
  const [selectedKeys, setSelectedKeys] = useState<Set<string>>(new Set())
  const [newKeyName, setNewKeyName] = useState<string>('')
  const [newKeyScopes, setNewKeyScopes] = useState<string>('developer')

  const keys = data?.keys ?? []

  const toggleShow = useCallback((id: string): void => {
    setShowKeys((prev) => ({ ...prev, [id]: !(prev[id] ?? false) }))
  }, [])

  const handleCopy = useCallback((id: string): void => {
    void navigator.clipboard.writeText(id)
    setCopiedId(id)
    setTimeout(() => setCopiedId(null), 2000)
  }, [])

  const handleCreateKey = useCallback(async (): Promise<void> => {
    setCreating(true)
    try {
      const response = await getApiClient().post<CreateKeyResponse>('/api/keys', {
        name: newKeyName.length > 0 ? newKeyName : `Key ${new Date().toISOString().slice(0, 10)}`,
        scopes: [newKeyScopes]
      })
      if (response.data != null) {
        setNewKeyRaw(response.data.key)
        setNewKeyName('')
        void refetch()
      }
    } finally {
      setCreating(false)
    }
  }, [newKeyName, newKeyScopes, refetch])

  const handleDeleteKey = useCallback(async (id: string): Promise<void> => {
    await getApiClient().delete(`/api/keys/${id}`)
    void refetch()
  }, [refetch])

  const handleToggleKey = useCallback(async (id: string, enabled: boolean): Promise<void> => {
    await getApiClient().post(`/api/keys/${id}/toggle`, { enabled })
    void refetch()
  }, [refetch])

  const handleBulkRevoke = useCallback(async (): Promise<void> => {
    if (selectedKeys.size === 0) return
    await getApiClient().post('/api/keys/bulk/revoke', { ids: Array.from(selectedKeys) })
    setSelectedKeys(new Set())
    void refetch()
  }, [selectedKeys, refetch])

  const toggleSelectKey = useCallback((id: string): void => {
    setSelectedKeys((prev) => {
      const next = new Set(prev)
      if (next.has(id)) {
        next.delete(id)
      } else {
        next.add(id)
      }
      return next
    })
  }, [])

  const toggleSelectAll = useCallback((): void => {
    if (selectedKeys.size === keys.length) {
      setSelectedKeys(new Set())
    } else {
      setSelectedKeys(new Set(keys.map((k) => k.id)))
    }
  }, [selectedKeys.size, keys])

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">API Key Management</h1>
          <p className="text-sm text-muted-foreground">Create, rotate, and manage API keys with RBAC</p>
        </div>
        <div className="flex items-center gap-2">
          {selectedKeys.size > 0 && (
            <button
              onClick={() => { void handleBulkRevoke() }}
              className="flex items-center gap-2 rounded-md border border-red-200 px-3 py-1.5 text-sm text-red-600 hover:bg-red-50 dark:border-red-800 dark:hover:bg-red-900/20"
            >
              <Trash2 size={14} />
              Revoke ({selectedKeys.size})
            </button>
          )}
          <button
            onClick={refetch}
            className="flex items-center gap-2 rounded-md border px-3 py-1.5 text-sm hover:bg-accent"
          >
            <RefreshCw size={14} />
            Refresh
          </button>
          <button
            onClick={() => { void handleCreateKey() }}
            disabled={creating}
            className="flex items-center gap-2 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            <Plus size={14} />
            {creating ? 'Creating...' : 'Create Key'}
          </button>
        </div>
      </div>

      {loading && <div className="text-sm text-muted-foreground">Loading...</div>}

      {error != null && (
        <div className="rounded-lg border border-destructive/50 bg-destructive/10 p-4 text-sm text-destructive">
          {error}
        </div>
      )}

      {newKeyRaw != null && (
        <div className="rounded-lg border border-green-200 bg-green-50 p-4 dark:border-green-800 dark:bg-green-900/20">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium text-green-800 dark:text-green-400">
                API Key Created — Copy it now, it won't be shown again
              </p>
              <code className="mt-1 block font-mono text-xs text-green-700 dark:text-green-300">
                {newKeyRaw}
              </code>
            </div>
            <button
              onClick={() => { setNewKeyRaw(null) }}
              className="ml-4 rounded bg-green-200 px-2 py-1 text-xs text-green-800 hover:bg-green-300 dark:bg-green-800 dark:text-green-200"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {/* Create key form */}
      <div className="rounded-lg border bg-card p-4 shadow-sm">
        <h3 className="mb-3 text-sm font-semibold">Quick Create</h3>
        <div className="grid gap-3 sm:grid-cols-3">
          <input
            type="text"
            placeholder="Key name (optional)"
            value={newKeyName}
            onChange={(e) => setNewKeyName((e.target as HTMLInputElement).value)}
            className="rounded-md border bg-background px-3 py-1.5 text-sm outline-none focus:ring-1 focus:ring-ring"
          />
          <select
            value={newKeyScopes}
            onChange={(e) => setNewKeyScopes((e.target as HTMLSelectElement).value)}
            className="rounded-md border bg-background px-3 py-1.5 text-sm outline-none"
          >
            <option value="developer">Developer</option>
            <option value="admin">Admin</option>
            <option value="readonly">Read Only</option>
          </select>
          <button
            onClick={() => { void handleCreateKey() }}
            disabled={creating}
            className="flex items-center justify-center gap-2 rounded-md bg-primary px-3 py-1.5 text-sm text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
          >
            <Plus size={14} />
            {creating ? 'Creating...' : 'Create'}
          </button>
        </div>
      </div>

      {/* Summary cards */}
      <div className="grid gap-4 sm:grid-cols-4">
        <div className="rounded-lg border bg-card p-4 shadow-sm">
          <p className="text-sm text-muted-foreground">Total Keys</p>
          <p className="mt-1 text-2xl font-bold">{keys.length}</p>
        </div>
        <div className="rounded-lg border bg-card p-4 shadow-sm">
          <div className="flex items-center gap-1 text-sm text-muted-foreground">
            <Shield size={12} />
            Active
          </div>
          <p className="mt-1 text-2xl font-bold text-green-600">{keys.filter((k) => k.enabled).length}</p>
        </div>
        <div className="rounded-lg border bg-card p-4 shadow-sm">
          <div className="flex items-center gap-1 text-sm text-muted-foreground">
            <AlertTriangle size={12} />
            Disabled
          </div>
          <p className="mt-1 text-2xl font-bold text-muted-foreground">{keys.filter((k) => !k.enabled).length}</p>
        </div>
        <div className="rounded-lg border bg-card p-4 shadow-sm">
          <div className="flex items-center gap-1 text-sm text-muted-foreground">
            <Clock size={12} />
            Selected
          </div>
          <p className="mt-1 text-2xl font-bold">{selectedKeys.size}</p>
        </div>
      </div>

      {/* Keys list */}
      <div className="space-y-3">
        {/* Select all */}
        {keys.length > 0 && (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <input
              type="checkbox"
              checked={selectedKeys.size === keys.length}
              onChange={toggleSelectAll}
              className="rounded"
            />
            Select all ({keys.length})
            {selectedKeys.size > 0 && (
              <span className="ml-2">{selectedKeys.size} selected</span>
            )}
          </div>
        )}

        {keys.map((key) => (
          <div
            key={key.id}
            className={cn(
              'rounded-lg border bg-card p-4 shadow-sm',
              !key.enabled && 'opacity-60',
              selectedKeys.has(key.id) && 'ring-2 ring-primary'
            )}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <input
                  type="checkbox"
                  checked={selectedKeys.has(key.id)}
                  onChange={() => toggleSelectKey(key.id)}
                  className="rounded"
                />
                <KeyRound size={18} className="text-muted-foreground" />
                <div>
                  <p className="font-medium">{key.name}</p>
                  <div className="flex items-center gap-2">
                    <code className="font-mono text-xs text-muted-foreground">
                      {showKeys[key.id] ?? false ? key.keyPreview.replace('xxxx', 'full-key') : key.keyPreview}
                    </code>
                    <button
                      onClick={() => toggleShow(key.id)}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      {showKeys[key.id] ?? false ? <EyeOff size={12} /> : <Eye size={12} />}
                    </button>
                    <button
                      onClick={() => handleCopy(key.id)}
                      className="text-muted-foreground hover:text-foreground"
                    >
                      {copiedId === key.id ? <Check size={12} className="text-green-600" /> : <Copy size={12} />}
                    </button>
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => { void handleToggleKey(key.id, !key.enabled) }}
                  className={cn(
                    'rounded p-1.5',
                    key.enabled
                      ? 'text-green-600 hover:bg-green-50 dark:hover:bg-green-900/20'
                      : 'text-muted-foreground hover:bg-accent'
                  )}
                  title={key.enabled ? 'Disable' : 'Enable'}
                >
                  <Power size={14} />
                </button>
                <button
                  onClick={() => { void handleDeleteKey(key.id) }}
                  className="rounded p-1.5 text-muted-foreground hover:bg-accent hover:text-red-500"
                  title="Delete"
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
            <div className="mt-3 flex items-center gap-4 text-xs text-muted-foreground">
              <span>Scopes: {key.scopes.join(', ')}</span>
              <span>Created: {key.createdAt}</span>
              {key.lastUsed != null && <span>Last used: {key.lastUsed}</span>}
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-xs font-medium',
                  key.enabled
                    ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400'
                    : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400'
                )}
              >
                {key.enabled ? 'Active' : 'Disabled'}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
