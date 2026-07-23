/**
 * Mock implementations for integration tests.
 *
 * These mocks are self-contained — they do NOT import from @aigateway/core
 * or @aigateway/provider, so they work even when the monorepo build is broken.
 */

import type {
  AuditLogEntry,
  StoredApiKey,
  ProviderHealthRecord,
  AlertRule,
  AlertEntry,
  ConfigVersion,
} from "./factories.js";

import {
  createAuditEntries,
  createApiKeys,
  createAlertRule,
  createAlertEntry,
  createConfigVersion,
  createProviderHealth,
  createRecentRequest,
} from "./factories.js";

// ---------------------------------------------------------------------------
// DashboardStateProvider mock
// ---------------------------------------------------------------------------

export interface DashboardStateProvider {
  getMetricsSummary(): {
    readonly totalRequests: number;
    readonly errorRate: number;
    readonly avgLatencyMs: number;
    readonly activeConnections: number;
    readonly requestsPerMinute: readonly number[];
    readonly errorsByProvider: readonly { readonly provider: string; readonly count: number }[];
    readonly latencyByProvider: readonly { readonly provider: string; readonly latency: number }[];
  };
  getAuditEntries(): AuditLogEntry[];
  listApiKeys(): StoredApiKey[];
  createApiKey(name: string, scopes: readonly string[]): StoredApiKey;
  deleteApiKey(id: string): boolean;
  toggleApiKey(id: string, enabled: boolean): boolean;
  getActiveRequests(): readonly unknown[];
  subscribeForSSE(clientId: string, callback: (event: string, data: unknown) => void): () => void;
  cleanup(): void;
}

export function createMockDashboardState(): DashboardStateProvider {
  const auditEntries = createAuditEntries(10);
  const apiKeys = createApiKeys(5);

  return {
    getMetricsSummary: () => ({
      totalRequests: 12345,
      errorRate: 2.3,
      avgLatencyMs: 150,
      activeConnections: 42,
      requestsPerMinute: [10, 20, 30, 25, 15, 40, 35, 28, 22, 18, 32, 27],
      errorsByProvider: [
        { provider: "openai", count: 10 },
        { provider: "anthropic", count: 3 },
      ],
      latencyByProvider: [
        { provider: "openai", latency: 120 },
        { provider: "anthropic", latency: 200 },
      ],
    }),
    getAuditEntries: () => auditEntries,
    listApiKeys: () => apiKeys,
    createApiKey: (name: string, scopes: readonly string[]) =>
      createApiKey({ id: `key-new-${Date.now()}`, name, scopes }),
    deleteApiKey: (id: string) => apiKeys.some((k) => k.id === id),
    toggleApiKey: (_id: string, _enabled: boolean) => true,
    getActiveRequests: () => [],
    subscribeForSSE: () => () => {},
    cleanup: () => {},
  };
}

// ---------------------------------------------------------------------------
// ProviderRegistry mock
// ---------------------------------------------------------------------------

export interface ProviderRegistryEntry {
  name(): string;
}

export interface ProviderRegistry {
  list(): ProviderRegistryEntry[];
}

export function createMockRegistry(providerNames: string[] = ["openai", "anthropic"]): ProviderRegistry {
  return {
    list: () => providerNames.map((name) => ({ name: () => name })),
  };
}

// ---------------------------------------------------------------------------
// Enterprise state (mutable in-memory state for routes)
// ---------------------------------------------------------------------------

export interface EnterpriseState {
  alerts: AlertRule[];
  alertHistory: AlertEntry[];
  configVersions: ConfigVersion[];
  providerHealth: Map<string, ProviderHealthRecord>;
  recentRequests: Map<string, Record<string, unknown>>;
}

export function createEnterpriseState(): EnterpriseState {
  return {
    alerts: [
      createAlertRule({ id: "rule-1", name: "High Error Rate", severity: "critical", enabled: true }),
      createAlertRule({ id: "rule-2", name: "High Latency", severity: "warning", enabled: true }),
    ],
    alertHistory: [
      createAlertEntry({ id: "alert-1", ruleId: "rule-1", ruleName: "High Error Rate", severity: "critical", acknowledged: false }),
      createAlertEntry({ id: "alert-2", ruleId: "rule-2", ruleName: "High Latency", severity: "warning", acknowledged: true }),
    ],
    configVersions: [
      createConfigVersion({ id: "v-1", description: "Initial config" }),
    ],
    providerHealth: new Map([
      ["openai", createProviderHealth()],
      ["anthropic", createProviderHealth({ totalRequests: 800, totalErrors: 15 })],
    ]),
    recentRequests: new Map([
      ["req-1", createRecentRequest({ requestId: "req-1" })],
      ["req-2", createRecentRequest({ requestId: "req-2", provider: "anthropic" })],
    ]),
  };
}

// ---------------------------------------------------------------------------
// SSE Event Stream mock
// ---------------------------------------------------------------------------

export class MockEventEmitter {
  private clients = new Map<string, Set<(event: string, data: unknown) => void>>();

  subscribe(clientId: string, callback: (event: string, data: unknown) => void): () => void {
    if (!this.clients.has(clientId)) {
      this.clients.set(clientId, new Set());
    }
    this.clients.get(clientId)!.add(callback);

    return () => {
      this.clients.get(clientId)?.delete(callback);
      if (this.clients.get(clientId)?.size === 0) {
        this.clients.delete(clientId);
      }
    };
  }

  emit(event: string, data: unknown): void {
    for (const [, callbacks] of this.clients) {
      for (const cb of callbacks) {
        cb(event, data);
      }
    }
  }

  getClientCount(): number {
    return this.clients.size;
  }

  cleanup(): void {
    this.clients.clear();
  }
}
