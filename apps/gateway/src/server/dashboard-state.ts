/**
 * Dashboard state management — pluggable interface with in-memory implementation.
 *
 * Provides:
 * - DashboardStateProvider: pluggable interface for dashboard state
 * - InMemoryDashboardState: in-memory implementation (single-process)
 * - Per-provider metrics tracking from EventBus events
 * - Explicit SSE event forwarding (no wildcard subscriptions)
 *
 * ApiKeyStore, StoredApiKey, InMemoryApiKeyStore are defined in @aigateway/core.
 * MetricsStore is defined in @aigateway/core for write-through persistence.
 *
 * Future implementations:
 * - RedisDashboardState: shared state across multiple gateway instances
 * - PostgresApiKeyStore: persistent API key storage
 * - ClusterDashboardState: distributed metrics aggregation
 */

import { randomUUID, createHash } from "node:crypto";
import type { EventBus, GatewayEventMap } from "@aigateway/core";
import type { SecurityEventMap } from "@aigateway/core";
import type { ApiKeyStore, StoredApiKey, MetricsStore, MetricsMinuteRecord, RoutingAnalytics } from "@aigateway/core";
import type { RoutingAnalyticsSummary } from "@aigateway/core";
export type { StoredApiKey, ApiKeyStore } from "@aigateway/core";
export { InMemoryApiKeyStore } from "@aigateway/core";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface AuditLogEntry {
  readonly id: string;
  readonly timestamp: string;
  readonly action: string;
  readonly actor: string;
  readonly resource: string;
  readonly result: "success" | "failure" | "info";
  readonly details?: string | undefined;
}

export interface ApiKeyListEntry {
  readonly id: string;
  readonly name: string;
  readonly keyPreview: string;
  readonly scopes: readonly string[];
  readonly createdAt: string;
  readonly lastUsed?: string | undefined;
  readonly enabled: boolean;
}

export interface ActiveRequest {
  readonly requestId: string;
  readonly timestamp: string;
  readonly method: string;
  readonly path: string;
  readonly model: string;
  readonly provider: string;
  readonly status: number;
  readonly latencyMs: number;
}

export interface MetricsSummary {
  readonly totalRequests: number;
  readonly errorRate: number;
  readonly avgLatencyMs: number;
  readonly activeConnections: number;
  readonly requestsPerMinute: readonly number[];
  readonly errorsByProvider: readonly { readonly provider: string; readonly count: number }[];
  readonly latencyByProvider: readonly { readonly provider: string; readonly latency: number }[];
}

// ---------------------------------------------------------------------------
// DashboardStateProvider — pluggable interface
// ---------------------------------------------------------------------------

/**
 * Pluggable interface for dashboard real-time state.
 *
 * Implementations:
 * - InMemoryDashboardState: single-process, in-memory (default)
 * - RedisDashboardState: shared across multiple gateway instances (future)
 * - ClusterDashboardState: distributed metrics aggregation (future)
 */
export interface DashboardStateProvider {
  /** Get aggregated metrics summary from the ring buffer */
  getMetricsSummary(providerIds: readonly string[]): MetricsSummary;

  /** Get audit log entries (newest first) */
  getAuditEntries(): readonly AuditLogEntry[];

  /** List all API keys (without raw values) */
  listApiKeys(): readonly ApiKeyListEntry[];

  /** Create a new API key, returns the raw key (shown once) */
  createApiKey(name: string, roles: readonly string[]): {
    readonly id: string;
    readonly rawKey: string;
  };

  /** Delete an API key by id */
  deleteApiKey(id: string): boolean;

  /** Toggle API key enabled/disabled */
  toggleApiKey(id: string, enabled: boolean): boolean;

  /** Get currently active (in-flight) requests */
  getActiveRequests(): readonly ActiveRequest[];

  /** Get routing analytics overview */
  getRoutingAnalytics(): RoutingAnalyticsOverview;

  /** Get recent routing decisions (for dashboard timeline) */
  getRecentRoutingDecisions(limit?: number): readonly RoutingDecisionEntry[];

  /** Clean up all event subscriptions */
  cleanup(): void;

  /** Subscribe to gateway and security events for SSE streaming */
  subscribeForSSE(
    onEvent: (eventName: string, event: Record<string, unknown>) => void
  ): () => void;
}

// ---------------------------------------------------------------------------
// Routing analytics types (exposed to dashboard)
// ---------------------------------------------------------------------------

export interface RoutingAnalyticsOverview {
  readonly totalDecisions: number;
  readonly successRate: number;
  readonly avgScore: number;
  readonly topAccounts: ReadonlyArray<{
    readonly accountId: string;
    readonly count: number;
    readonly avgScore: number;
    readonly successRate: number;
  }>;
  readonly avgLatencyMs: number;
  readonly dimensionEffectiveness: Readonly<Record<string, number>>;
}

export interface RoutingDecisionEntry {
  readonly requestId: string;
  readonly timestamp: string;
  readonly model: string;
  readonly selectedAccount: string;
  readonly totalScore: number;
  readonly dimensions: ReadonlyArray<{
    readonly name: string;
    readonly score: number;
    readonly explanation: string;
  }>;
  readonly successful: boolean | undefined;
  readonly latencyMs: number | undefined;
}

// ---------------------------------------------------------------------------
// Metrics ring buffer helpers
// ---------------------------------------------------------------------------

interface MetricsMinute {
  readonly minuteKey: string;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  totalLatencyMs: number;
  /** Per-provider error counts tracked from events */
  errorsByProvider: Map<string, number>;
  /** Per-provider latency sums tracked from events */
  latencyByProvider: Map<string, { totalMs: number; count: number }>;
}

function getCurrentMinuteKey(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
}

function appendMetric(
  buffer: MetricsMinute[],
  status: "success" | "failed",
  durationMs: number,
  providerId: string | undefined,
  maxMinutes: number
): void {
  const key = getCurrentMinuteKey();

  let entry = buffer.find((m) => m.minuteKey === key);
  if (entry === undefined) {
    entry = {
      minuteKey: key,
      totalRequests: 0,
      successfulRequests: 0,
      failedRequests: 0,
      totalLatencyMs: 0,
      errorsByProvider: new Map(),
      latencyByProvider: new Map()
    };
    buffer.push(entry);
  }

  entry.totalRequests += 1;
  entry.totalLatencyMs += durationMs;

  if (status === "success") {
    entry.successfulRequests += 1;
  } else {
    entry.failedRequests += 1;
  }

  // Per-provider tracking
  if (providerId !== undefined) {
    if (status === "failed") {
      const current = entry.errorsByProvider.get(providerId) ?? 0;
      entry.errorsByProvider.set(providerId, current + 1);
    }
    const existing = entry.latencyByProvider.get(providerId);
    if (existing !== undefined) {
      entry.latencyByProvider.set(providerId, {
        totalMs: existing.totalMs + durationMs,
        count: existing.count + 1
      });
    } else {
      entry.latencyByProvider.set(providerId, { totalMs: durationMs, count: 1 });
    }
  }

  // Evict entries beyond the window
  while (buffer.length > maxMinutes) {
    buffer.shift();
  }
}

function computeMetricsSummary(
  buffer: MetricsMinute[],
  providerIds: readonly string[]
): MetricsSummary {
  let totalRequests = 0;
  let totalErrors = 0;
  let totalLatencyMs = 0;
  let totalLatencyCount = 0;
  const rpmData: number[] = [];

  // Aggregate per-provider data across all minutes
  const providerErrorTotals = new Map<string, number>();
  const providerLatencyTotals = new Map<string, { totalMs: number; count: number }>();

  for (const minute of buffer) {
    totalRequests += minute.totalRequests;
    totalErrors += minute.failedRequests;
    totalLatencyMs += minute.totalLatencyMs;
    totalLatencyCount += minute.totalRequests;
    rpmData.push(minute.totalRequests);

    for (const [provider, count] of minute.errorsByProvider) {
      providerErrorTotals.set(provider, (providerErrorTotals.get(provider) ?? 0) + count);
    }
    for (const [provider, data] of minute.latencyByProvider) {
      const existing = providerLatencyTotals.get(provider);
      if (existing !== undefined) {
        providerLatencyTotals.set(provider, {
          totalMs: existing.totalMs + data.totalMs,
          count: existing.count + data.count
        });
      } else {
        providerLatencyTotals.set(provider, { totalMs: data.totalMs, count: data.count });
      }
    }
  }

  const errorRate = totalRequests > 0 ? (totalErrors / totalRequests) * 100 : 0;
  const avgLatencyMs = totalLatencyCount > 0 ? totalLatencyMs / totalLatencyCount : 0;

  return {
    totalRequests,
    errorRate: Math.round(errorRate * 100) / 100,
    avgLatencyMs: Math.round(avgLatencyMs * 100) / 100,
    activeConnections: 0,
    requestsPerMinute: rpmData,
    errorsByProvider: providerIds.map((id) => ({
      provider: id,
      count: providerErrorTotals.get(id) ?? 0
    })),
    latencyByProvider: providerIds.map((id) => {
      const data = providerLatencyTotals.get(id);
      return {
        provider: id,
        latency: data !== undefined ? Math.round(data.totalMs / data.count) : 0
      };
    })
  };
}

// ---------------------------------------------------------------------------
// InMemoryDashboardState — default implementation
// ---------------------------------------------------------------------------

export interface InMemoryDashboardStateOptions {
  readonly gatewayBus: EventBus<GatewayEventMap>;
  readonly securityBus: EventBus<SecurityEventMap>;
  readonly apiKeyStore: ApiKeyStore;
  /** Optional metrics store for write-through persistence. */
  readonly metricsStore?: MetricsStore;
  /** Optional routing analytics for dashboard routing insights. */
  readonly routingAnalytics?: RoutingAnalytics;
}

/**
 * In-memory implementation of DashboardStateProvider.
 *
 * Subscribes to specific EventBus events (no wildcards) to populate:
 * - Metrics ring buffer with per-provider tracking
 * - Audit log from gateway + security events
 * - Active request tracking
 *
 * Suitable for single-process deployments.
 * For multi-process, implement DashboardStateProvider backed by Redis.
 */
export class InMemoryDashboardState implements DashboardStateProvider {
  private readonly gatewayBus: EventBus<GatewayEventMap>;
  private readonly securityBus: EventBus<SecurityEventMap>;
  private readonly apiKeyStore: ApiKeyStore;
  private readonly metricsStore: MetricsStore | undefined;
  private readonly routingAnalytics: RoutingAnalytics | undefined;
  private readonly metricsBuffer: MetricsMinute[];
  private readonly auditEntries: AuditLogEntry[];
  private readonly activeRequests: Map<string, ActiveRequest>;
  private readonly cleanupFns: Array<() => void>;

  private static readonly MAX_AUDIT_ENTRIES = 500;
  private static readonly MAX_METRICS_MINUTES = 60;
  private static readonly MAX_ACTIVE_REQUESTS = 200;

  /**
   * Events to forward from the gateway bus.
   * Explicit list — no wildcard subscriptions.
   */
  private static readonly GATEWAY_EVENTS_FOR_SSE = [
    "RequestStarted",
    "RequestCompleted",
    "CircuitOpened",
    "CircuitClosed",
    "CircuitHalfOpened",
    "AccountEnabled",
    "AccountDisabled",
    "ProviderFailed",
    "RetryExhausted",
    "ConfigReloadSucceeded",
    "ConfigReloadFailed"
  ] as const;

  /**
   * Events to forward from the security bus.
   * Explicit list — no wildcard subscriptions.
   */
  private static readonly SECURITY_EVENTS_FOR_SSE = [
    "AuthenticationSucceeded",
    "AuthenticationFailed",
    "RateLimitExceeded",
    "QuotaExceeded"
  ] as const;

  public constructor(options: InMemoryDashboardStateOptions) {
    this.gatewayBus = options.gatewayBus;
    this.securityBus = options.securityBus;
    this.apiKeyStore = options.apiKeyStore;
    this.metricsStore = options.metricsStore;
    this.routingAnalytics = options.routingAnalytics;
    this.metricsBuffer = [];
    this.auditEntries = [];
    this.activeRequests = new Map();
    this.cleanupFns = [];

    this.setupGatewayEventSubscriptions();
    this.setupSecurityEventSubscriptions();

    // Hydrate metrics ring buffer from persistent store (write-through cache)
    if (this.metricsStore !== undefined) {
      void this.hydrateMetricsFromStore();
    }
  }

  // ------------------------------------------------------------------
  // Gateway event subscriptions (explicit, no wildcard)
  // ------------------------------------------------------------------

  private setupGatewayEventSubscriptions(): void {
    const requestCompletedSub = this.gatewayBus.subscribe(
      "RequestCompleted",
      (event: GatewayEventMap["RequestCompleted"]) => {
        const { requestId, model, providerId, accountId, status, durationMs } = event.payload;

        // Metrics ring buffer with per-provider tracking
        appendMetric(
          this.metricsBuffer,
          status,
          durationMs,
          providerId,
          InMemoryDashboardState.MAX_METRICS_MINUTES
        );

        // Write-through to persistent store (fire-and-forget)
        if (this.metricsStore !== undefined) {
          const current = this.metricsBuffer[this.metricsBuffer.length - 1];
          if (current !== undefined) {
            void this.metricsStore.upsertMinute({
              minuteKey: current.minuteKey,
              totalRequests: current.totalRequests,
              successfulRequests: current.successfulRequests,
              failedRequests: current.failedRequests,
              totalLatencyMs: current.totalLatencyMs,
              errorsByProvider: Object.fromEntries(current.errorsByProvider),
              latencyByProvider: Object.fromEntries(current.latencyByProvider)
            });
          }
        }

        // Active requests cleanup
        this.activeRequests.delete(requestId);

        // Audit entry
        this.appendAuditEntry({
          id: randomUUID(),
          timestamp: event.occurredAt.toISOString(),
          action: `request.${status === "success" ? "completed" : "failed"}`,
          actor: accountId ?? "system",
          resource: `model:${model ?? "unknown"}${providerId !== undefined ? ` via ${providerId}` : ""}`,
          result: status === "success" ? "success" : "failure",
          details: `Request ${status} in ${durationMs}ms`
        });
      }
    );
    this.cleanupFns.push(() => { requestCompletedSub.unsubscribe(); });

    const requestStartedSub = this.gatewayBus.subscribe(
      "RequestStarted",
      (event: GatewayEventMap["RequestStarted"]) => {
        const { requestId, model, providerId } = event.payload;
        if (this.activeRequests.size < InMemoryDashboardState.MAX_ACTIVE_REQUESTS) {
          const entry: ActiveRequest = {
            requestId,
            timestamp: event.occurredAt.toISOString(),
            method: "POST",
            path: "/v1/chat/completions",
            model: model ?? "—",
            provider: providerId ?? "—",
            status: 0,
            latencyMs: 0
          };
          this.activeRequests.set(requestId, entry);
        }
      }
    );
    this.cleanupFns.push(() => { requestStartedSub.unsubscribe(); });

    const circuitOpenedSub = this.gatewayBus.subscribe(
      "CircuitOpened",
      (event: GatewayEventMap["CircuitOpened"]) => {
        this.appendAuditEntry({
          id: randomUUID(),
          timestamp: event.occurredAt.toISOString(),
          action: "circuit.opened",
          actor: "system",
          resource: `account:${event.payload.accountId}`,
          result: "info",
          details: event.payload.reason
        });
      }
    );
    this.cleanupFns.push(() => { circuitOpenedSub.unsubscribe(); });

    const circuitClosedSub = this.gatewayBus.subscribe(
      "CircuitClosed",
      (event: GatewayEventMap["CircuitClosed"]) => {
        this.appendAuditEntry({
          id: randomUUID(),
          timestamp: event.occurredAt.toISOString(),
          action: "circuit.closed",
          actor: "system",
          resource: `account:${event.payload.accountId}`,
          result: "success",
          details: event.payload.reason
        });
      }
    );
    this.cleanupFns.push(() => { circuitClosedSub.unsubscribe(); });

    const circuitHalfOpenedSub = this.gatewayBus.subscribe(
      "CircuitHalfOpened",
      (event: GatewayEventMap["CircuitHalfOpened"]) => {
        this.appendAuditEntry({
          id: randomUUID(),
          timestamp: event.occurredAt.toISOString(),
          action: "circuit.half_opened",
          actor: "system",
          resource: `account:${event.payload.accountId}`,
          result: "info",
          details: event.payload.reason
        });
      }
    );
    this.cleanupFns.push(() => { circuitHalfOpenedSub.unsubscribe(); });

    const accountEnabledSub = this.gatewayBus.subscribe(
      "AccountEnabled",
      (event: GatewayEventMap["AccountEnabled"]) => {
        this.appendAuditEntry({
          id: randomUUID(),
          timestamp: event.occurredAt.toISOString(),
          action: "account.enabled",
          actor: "admin",
          resource: `account:${event.payload.accountId}`,
          result: "success"
        });
      }
    );
    this.cleanupFns.push(() => { accountEnabledSub.unsubscribe(); });

    const accountDisabledSub = this.gatewayBus.subscribe(
      "AccountDisabled",
      (event: GatewayEventMap["AccountDisabled"]) => {
        this.appendAuditEntry({
          id: randomUUID(),
          timestamp: event.occurredAt.toISOString(),
          action: "account.disabled",
          actor: "admin",
          resource: `account:${event.payload.accountId}`,
          result: "success"
        });
      }
    );
    this.cleanupFns.push(() => { accountDisabledSub.unsubscribe(); });

    const configReloadedSub = this.gatewayBus.subscribe(
      "ConfigReloadSucceeded",
      (event: GatewayEventMap["ConfigReloadSucceeded"]) => {
        this.appendAuditEntry({
          id: randomUUID(),
          timestamp: event.occurredAt.toISOString(),
          action: "config.reload",
          actor: "system",
          resource: event.payload.configPath ?? "gateway.config.json",
          result: "success",
          details: event.payload.reason
        });
      }
    );
    this.cleanupFns.push(() => { configReloadedSub.unsubscribe(); });

    const configFailedSub = this.gatewayBus.subscribe(
      "ConfigReloadFailed",
      (event: GatewayEventMap["ConfigReloadFailed"]) => {
        this.appendAuditEntry({
          id: randomUUID(),
          timestamp: event.occurredAt.toISOString(),
          action: "config.reload_failed",
          actor: "system",
          resource: event.payload.configPath ?? "gateway.config.json",
          result: "failure",
          details: event.payload.reason
        });
      }
    );
    this.cleanupFns.push(() => { configFailedSub.unsubscribe(); });

    const providerFailedSub = this.gatewayBus.subscribe(
      "ProviderFailed",
      (event: GatewayEventMap["ProviderFailed"]) => {
        this.appendAuditEntry({
          id: randomUUID(),
          timestamp: event.occurredAt.toISOString(),
          action: "provider.failed",
          actor: "system",
          resource: `provider:${event.payload.providerId}`,
          result: "failure",
          details: event.payload.error instanceof Error ? event.payload.error.message : String(event.payload.error)
        });
      }
    );
    this.cleanupFns.push(() => { providerFailedSub.unsubscribe(); });

    const retryExhaustedSub = this.gatewayBus.subscribe(
      "RetryExhausted",
      (event: GatewayEventMap["RetryExhausted"]) => {
        this.appendAuditEntry({
          id: randomUUID(),
          timestamp: event.occurredAt.toISOString(),
          action: "retry.exhausted",
          actor: "system",
          resource: `request:${event.payload.requestId}`,
          result: "failure",
          details: `Exhausted after ${event.payload.totalAttempts ?? event.payload.attempts} attempts`
        });
      }
    );
    this.cleanupFns.push(() => { retryExhaustedSub.unsubscribe(); });
  }

  // ------------------------------------------------------------------
  // Security event subscriptions (explicit, no wildcard)
  // ------------------------------------------------------------------

  private setupSecurityEventSubscriptions(): void {
    const authSuccessSub = this.securityBus.subscribe(
      "AuthenticationSucceeded",
      (event: SecurityEventMap["AuthenticationSucceeded"]) => {
        this.appendAuditEntry({
          id: randomUUID(),
          timestamp: event.payload.timestamp,
          action: "authentication.succeeded",
          actor: `identity:${event.payload.identityId}`,
          resource: `method:${event.payload.method}`,
          result: "success"
        });
      }
    );
    this.cleanupFns.push(() => { authSuccessSub.unsubscribe(); });

    const authFailedSub = this.securityBus.subscribe(
      "AuthenticationFailed",
      (event: SecurityEventMap["AuthenticationFailed"]) => {
        this.appendAuditEntry({
          id: randomUUID(),
          timestamp: event.payload.timestamp,
          action: "authentication.failed",
          actor: event.payload.identityId !== undefined ? `identity:${event.payload.identityId}` : "unknown",
          resource: `method:${event.payload.method}`,
          result: "failure",
          details: event.payload.failureReason
        });
      }
    );
    this.cleanupFns.push(() => { authFailedSub.unsubscribe(); });

    const rateLimitSub = this.securityBus.subscribe(
      "RateLimitExceeded",
      (event: SecurityEventMap["RateLimitExceeded"]) => {
        this.appendAuditEntry({
          id: randomUUID(),
          timestamp: event.payload.timestamp,
          action: "rate_limit.exceeded",
          actor: event.payload.identityId !== undefined ? `identity:${event.payload.identityId}` : event.payload.clientKey,
          resource: `rule:${event.payload.rule}`,
          result: "failure",
          details: `${event.payload.maxRequests} requests per ${event.payload.windowMs}ms`
        });
      }
    );
    this.cleanupFns.push(() => { rateLimitSub.unsubscribe(); });

    const quotaExceededSub = this.securityBus.subscribe(
      "QuotaExceeded",
      (event: SecurityEventMap["QuotaExceeded"]) => {
        this.appendAuditEntry({
          id: randomUUID(),
          timestamp: event.payload.timestamp,
          action: "quota.exceeded",
          actor: `identity:${event.payload.identityId}`,
          resource: `scope:${event.payload.scope}`,
          result: "failure",
          details: `${event.payload.current}/${event.payload.limit} in ${event.payload.window}`
        });
      }
    );
    this.cleanupFns.push(() => { quotaExceededSub.unsubscribe(); });
  }

  // ------------------------------------------------------------------
  // SSE event forwarding (explicit events, no wildcard)
  // ------------------------------------------------------------------

  /**
   * Subscribe to the specific events that should be forwarded to SSE clients.
   * Returns cleanup functions for each subscription.
   */
  public subscribeForSSE(
    onEvent: (eventName: string, event: Record<string, unknown>) => void
  ): () => void {
    const cleanups: Array<() => void> = [];

    // Gateway events
    for (const eventName of InMemoryDashboardState.GATEWAY_EVENTS_FOR_SSE) {
      const sub = this.gatewayBus.subscribe(eventName, (event) => {
        onEvent(eventName, event as unknown as Record<string, unknown>);
      });
      cleanups.push(() => { sub.unsubscribe(); });
    }

    // Security events
    for (const eventName of InMemoryDashboardState.SECURITY_EVENTS_FOR_SSE) {
      const sub = this.securityBus.subscribe(eventName, (event) => {
        onEvent(eventName, event as unknown as Record<string, unknown>);
      });
      cleanups.push(() => { sub.unsubscribe(); });
    }

    return () => {
      for (const cleanup of cleanups) {
        cleanup();
      }
    };
  }

  // ------------------------------------------------------------------
  // DashboardStateProvider implementation
  // ------------------------------------------------------------------

  public getMetricsSummary(providerIds: readonly string[]): MetricsSummary {
    return computeMetricsSummary(this.metricsBuffer, providerIds);
  }

  public getAuditEntries(): readonly AuditLogEntry[] {
    return [...this.auditEntries];
  }

  public listApiKeys(): readonly ApiKeyListEntry[] {
    const listResult = this.apiKeyStore.list();
    const keys: readonly StoredApiKey[] = Array.isArray(listResult) ? listResult : [];
    return keys.map((key: StoredApiKey) => ({
      id: key.id,
      name: key.name,
      keyPreview: key.preview,
      scopes: [...key.roles],
      createdAt: key.createdAt,
      ...(key.lastUsedAt !== undefined ? { lastUsed: key.lastUsedAt } : {}),
      enabled: key.enabled
    }));
  }

  public createApiKey(name: string, roles: readonly string[]): {
    readonly id: string;
    readonly rawKey: string;
  } {
    const id = `key-${randomUUID().slice(0, 8)}`;
    const rawKey = `sk-${randomUUID().replace(/-/g, "")}`;
    const keyHash = createHash("sha256").update(rawKey).digest("hex");
    const preview = `${rawKey.slice(0, 7)}...${rawKey.slice(-4)}`;

    const entry: StoredApiKey = {
      id,
      name,
      keyHash,
      preview,
      roles: [...roles],
      enabled: true,
      createdAt: new Date().toISOString()
    };

    this.apiKeyStore.create(entry);

    this.appendAuditEntry({
      id: randomUUID(),
      timestamp: new Date().toISOString(),
      action: "api_key.created",
      actor: "admin",
      resource: `api_key:${id}`,
      result: "success",
      details: `Name: ${name}`
    });

    return { id, rawKey };
  }

  public deleteApiKey(id: string): boolean {
    const deleteResult = this.apiKeyStore.delete(id);
    const existed = deleteResult === true;
    if (existed) {
      this.appendAuditEntry({
        id: randomUUID(),
        timestamp: new Date().toISOString(),
        action: "api_key.deleted",
        actor: "admin",
        resource: `api_key:${id}`,
        result: "success"
      });
    }
    return existed;
  }

  public toggleApiKey(id: string, enabled: boolean): boolean {
    const updateResult = this.apiKeyStore.update(id, { enabled });
    const updated = updateResult === true;
    if (updated) {
      this.appendAuditEntry({
        id: randomUUID(),
        timestamp: new Date().toISOString(),
        action: enabled ? "api_key.enabled" : "api_key.disabled",
        actor: "admin",
        resource: `api_key:${id}`,
        result: "success"
      });
    }
    return updated;
  }

  public getActiveRequests(): readonly ActiveRequest[] {
    return Array.from(this.activeRequests.values());
  }

  public getRoutingAnalytics(): RoutingAnalyticsOverview {
    if (this.routingAnalytics === undefined) {
      return {
        totalDecisions: 0,
        successRate: 0,
        avgScore: 0,
        topAccounts: [],
        avgLatencyMs: 0,
        dimensionEffectiveness: {}
      };
    }

    const summary: RoutingAnalyticsSummary = this.routingAnalytics.getSummary();

    return {
      totalDecisions: summary.totalDecisions,
      successRate: summary.successRate,
      avgScore: summary.avgScore,
      topAccounts: summary.topAccounts,
      avgLatencyMs: summary.avgLatencyMs,
      dimensionEffectiveness: summary.dimensionEffectiveness
    };
  }

  public getRecentRoutingDecisions(limit: number = 50): readonly RoutingDecisionEntry[] {
    if (this.routingAnalytics === undefined) {
      return [];
    }

    return this.routingAnalytics.getDecisions().slice(0, limit).map((d) => ({
      requestId: d.requestId,
      timestamp: d.timestamp,
      model: d.model,
      selectedAccount: d.selectedAccount,
      totalScore: d.totalScore,
      dimensions: d.scoredAccounts.find((sa) => sa.accountId === d.selectedAccount)?.dimensions.map((dim) => ({
        name: dim.dimension,
        score: dim.score,
        explanation: dim.explanation
      })) ?? [],
      successful: d.successful,
      latencyMs: d.latencyMs
    }));
  }

  public cleanup(): void {
    for (const fn of this.cleanupFns) {
      fn();
    }
    this.cleanupFns.length = 0;

    // Close metrics store if present
    if (this.metricsStore !== undefined) {
      void this.metricsStore.close();
    }
  }

  // ------------------------------------------------------------------
  // Metrics store hydration
  // ------------------------------------------------------------------

  private async hydrateMetricsFromStore(): Promise<void> {
    if (this.metricsStore === undefined) return;

    try {
      const records = await this.metricsStore.getMinutes();
      for (const record of records) {
        this.metricsBuffer.push({
          minuteKey: record.minuteKey,
          totalRequests: record.totalRequests,
          successfulRequests: record.successfulRequests,
          failedRequests: record.failedRequests,
          totalLatencyMs: record.totalLatencyMs,
          errorsByProvider: new Map(Object.entries(record.errorsByProvider)),
          latencyByProvider: new Map(
            Object.entries(record.latencyByProvider).map(([k, v]) => [
              k,
              { totalMs: v.totalMs, count: v.count }
            ])
          )
        });
      }

      // Trim to max size
      while (this.metricsBuffer.length > InMemoryDashboardState.MAX_METRICS_MINUTES) {
        this.metricsBuffer.shift();
      }
    } catch {
      // Hydration failure is non-fatal — ring buffer starts empty
    }
  }

  // ------------------------------------------------------------------
  // Private helpers
  // ------------------------------------------------------------------

  private appendAuditEntry(entry: AuditLogEntry): void {
    this.auditEntries.unshift(entry); // newest first
    while (this.auditEntries.length > InMemoryDashboardState.MAX_AUDIT_ENTRIES) {
      this.auditEntries.pop();
    }
  }
}
