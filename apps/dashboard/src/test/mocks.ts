import { vi } from 'vitest'
import type { UseApiReturn } from '@/hooks/useApi'

export function mockUseApi<T>(
  data: T | null = null,
  options: Partial<Pick<UseApiReturn<T>, 'loading' | 'error' | 'refetch'>> = {}
): UseApiReturn<T> {
  return {
    data,
    loading: options.loading ?? false,
    error: options.error ?? null,
    refetch: options.refetch ?? vi.fn(),
  }
}

// Pre-built mock data for common page fixtures
export const PROVIDERS_RESPONSE = {
  providers: [
    { id: 'openai', type: 'openai', enabled: true, healthy: true, models: ['gpt-4', 'gpt-3.5-turbo', 'davinci', 'o1-preview'], accountCount: 3 },
    { id: 'anthropic', type: 'anthropic', enabled: true, healthy: true, models: ['claude-3-opus', 'claude-3-sonnet'], accountCount: 2 },
    { id: 'google', type: 'google', enabled: false, healthy: false, models: ['gemini-pro'], accountCount: 1 },
  ],
}

export const HEALTH_RESPONSE = {
  status: 'ok',
  version: '1.2.3',
  uptime: 86400,
  subsystems: [
    { name: 'Gateway', status: 'healthy' as const, message: 'Running', uptime: 86400 },
    { name: 'Provider Registry', status: 'healthy' as const, message: '3 providers active' },
    { name: 'Circuit Breakers', status: 'degraded' as const, message: '1 circuit open', details: { openCircuits: 1 } },
    { name: 'Memory', status: 'healthy' as const, message: 'Normal' },
    { name: 'CPU', status: 'healthy' as const, message: 'Load: 0.5' },
  ],
  memory: { heapUsed: 45, heapTotal: 128, rss: 200, external: 30 },
  cpu: { loadAvg: 0.5 },
}

export const METRICS_RESPONSE = {
  totalRequests: 12345,
  errorRate: 2.3,
  avgLatencyMs: 150,
  activeConnections: 42,
  requestsPerMinute: [10, 20, 30, 25, 15, 40, 35, 28, 22, 18, 32, 27],
  errorsByProvider: [
    { provider: 'openai', count: 10 },
    { provider: 'anthropic', count: 3 },
  ],
  latencyByProvider: [
    { provider: 'openai', latency: 120 },
    { provider: 'anthropic', latency: 200 },
  ],
}

export const ALERTS_RULES_RESPONSE = {
  rules: [
    { id: 'rule-1', name: 'High Error Rate', type: 'high_error_rate', severity: 'critical' as const, enabled: true, condition: 'error_rate > 5', threshold: 5 },
    { id: 'rule-2', name: 'High Latency', type: 'high_latency', severity: 'warning' as const, enabled: true, condition: 'latency > 1000', threshold: 1000 },
  ],
}

export const ALERTS_HISTORY_RESPONSE = {
  alerts: [
    { id: 'alert-1', ruleId: 'rule-1', ruleName: 'High Error Rate', severity: 'critical' as const, message: 'Error rate exceeded 5%', timestamp: '2026-07-17T10:00:00Z', acknowledged: false, suppressed: false, source: 'gateway' },
    { id: 'alert-2', ruleId: 'rule-2', ruleName: 'High Latency', severity: 'warning' as const, message: 'Latency exceeded 1000ms', timestamp: '2026-07-17T11:00:00Z', acknowledged: true, suppressed: false, source: 'gateway' },
  ],
  total: 2,
}

export const TRACES_RESPONSE = {
  traces: [
    { traceId: 'abc-123-def-456', name: 'chat-completion', startTime: '2026-07-17T10:00:00Z', durationMs: 250, spanCount: 3, status: 'OK', provider: 'openai', model: 'gpt-4' },
    { traceId: 'xyz-789-ghi-012', name: 'embedding', startTime: '2026-07-17T10:01:00Z', durationMs: 120, spanCount: 2, status: 'ERROR', provider: 'anthropic', model: 'claude-3-sonnet' },
  ],
  total: 2,
}

export const AUDIT_ENTRIES = [
  { id: '1', timestamp: '2026-07-17T10:00:00Z', action: 'api_key.create', actor: 'admin', resource: 'key-1', result: 'success' as const, details: 'Created API key' },
  { id: '2', timestamp: '2026-07-17T10:01:00Z', action: 'auth.login_failed', actor: 'user1', resource: 'session', result: 'failure' as const, details: 'Invalid credentials' },
]

export const API_KEYS_RESPONSE = {
  keys: [
    { id: 'key-1', name: 'Production Key', enabled: true, scope: 'admin', createdAt: '2026-07-01', lastUsed: '2026-07-17', requestsToday: 1500 },
    { id: 'key-2', name: 'Dev Key', enabled: false, scope: 'developer', createdAt: '2026-07-10', lastUsed: '2026-07-15', requestsToday: 50 },
  ],
}

export const CONFIG_RESPONSE = {
  config: {
    server: { host: '0.0.0.0', port: 8080 },
    providers: { openai: { enabled: true } },
  },
}
