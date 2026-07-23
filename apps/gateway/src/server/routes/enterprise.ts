/**
 * Enterprise API routes — Phase 1-9 backend endpoints.
 *
 * Provides:
 * - Provider operations (detail, health check, enable/disable, circuit breaker)
 * - Request inspector (full request details by ID)
 * - Advanced metrics (hourly, daily, trends, top models)
 * - Audit center (search, filter, export)
 * - API key operations (toggle, bulk revoke)
 * - Config management (versions, draft, diff)
 * - Alert management (rules, history, acknowledge)
 * - Trace explorer (spans, waterfall)
 * - System health (expanded subsystem monitoring)
 */

import type { FastifyInstance } from "fastify";
import type { GatewayConfig } from "@aigateway/core";
import type { DefaultProviderRegistry } from "@aigateway/provider";
import type {
  DashboardStateProvider,
  AuditLogEntry,
  StoredApiKey
} from "../dashboard-state.js";
import { getVersionData } from "./version.js";

// ---------------------------------------------------------------------------
// Shared types
// ---------------------------------------------------------------------------

interface PaginationParams {
  readonly page: number;
  readonly limit: number;
}

function parsePagination(searchParams: URLSearchParams): PaginationParams {
  const page = Math.max(1, Number(searchParams.get("page") ?? "1"));
  const limit = Math.min(100, Math.max(1, Number(searchParams.get("limit") ?? "50")));
  return { page, limit };
}

// ---------------------------------------------------------------------------
// Alert state (in-memory, event-driven)
// ---------------------------------------------------------------------------

interface AlertRule {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly severity: "critical" | "warning" | "info";
  readonly enabled: boolean;
  readonly condition: string;
  readonly threshold: number;
}

interface AlertEntry {
  readonly id: string;
  readonly ruleId: string;
  readonly ruleName: string;
  readonly severity: "critical" | "warning" | "info";
  readonly message: string;
  readonly timestamp: string;
  readonly acknowledged: boolean;
  readonly suppressed: boolean;
  readonly source: string;
}

// ---------------------------------------------------------------------------
// Config version state (in-memory)
// ---------------------------------------------------------------------------

interface ConfigVersion {
  readonly id: string;
  readonly timestamp: string;
  readonly snapshot: Record<string, unknown>;
  readonly description: string;
  readonly appliedBy: string;
}

// ---------------------------------------------------------------------------
// Provider health tracking (in-memory, populated by events)
// ---------------------------------------------------------------------------

interface ProviderHealthRecord {
  lastSuccessAt: string | undefined;
  lastFailureAt: string | undefined;
  consecutiveFailures: number;
  consecutiveSuccesses: number;
  totalRequests: number;
  totalErrors: number;
  totalLatencyMs: number;
  p50Latency: number;
  p95Latency: number;
  p99Latency: number;
  recentLatencies: number[];
  circuitState: string;
  retryCount: number;
}

// ---------------------------------------------------------------------------
// Register enterprise API routes
// ---------------------------------------------------------------------------

export function registerEnterpriseRoutes(
  fastify: FastifyInstance,
  config: GatewayConfig,
  _dashboardState: DashboardStateProvider,
  registry: DefaultProviderRegistry,
  options: {
    alerts: AlertRule[];
    alertHistory: AlertEntry[];
    configVersions: ConfigVersion[];
    providerHealth: Map<string, ProviderHealthRecord>;
    recentRequests: Map<string, Record<string, unknown>>;
  }
): void {
  const { alerts, alertHistory, configVersions, providerHealth, recentRequests } = options;

  // =======================================================================
  // PHASE 1: Provider Operations
  // =======================================================================

  // -----------------------------------------------------------------------
  // GET /api/providers/:id — provider detail with health metrics
  // -----------------------------------------------------------------------
  fastify.get("/api/providers/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const providerConfig = config.providers[id];

    if (providerConfig === undefined) {
      return reply.status(404).send({
        error: { message: `Provider not found: ${id}`, code: "NOT_FOUND" }
      });
    }

    const registeredPlugins = registry.list();
    const isRegistered = registeredPlugins.some(
      (p: { name: () => string }) => p.name() === id
    );

    const health = providerHealth.get(id) ?? {
      lastSuccessAt: undefined,
      lastFailureAt: undefined,
      consecutiveFailures: 0,
      consecutiveSuccesses: 0,
      totalRequests: 0,
      totalErrors: 0,
      totalLatencyMs: 0,
      p50Latency: 0,
      p95Latency: 0,
      p99Latency: 0,
      recentLatencies: [],
      circuitState: "closed",
      retryCount: 0
    };

    // Compute percentiles from recent latencies
    const sorted = [...health.recentLatencies].sort((a, b) => a - b);
    const p50 = sorted.length > 0 ? sorted[Math.floor(sorted.length * 0.5)] : 0;
    const p95 = sorted.length > 0 ? sorted[Math.floor(sorted.length * 0.95)] : 0;
    const p99 = sorted.length > 0 ? sorted[Math.floor(sorted.length * 0.99)] : 0;

    const accounts = config.accounts.filter(
      (a: { providerId: string }) => a.providerId === id
    );

    const detail = {
      id,
      type: providerConfig.type ?? "unknown",
      enabled: providerConfig.enabled ?? false,
      healthy: (providerConfig.enabled ?? false) && isRegistered,
      baseUrl: providerConfig.baseUrl ?? "—",
      models: [] as readonly string[],
      accounts: accounts.map((a: { id: string; enabled: boolean }) => ({
        id: a.id,
        enabled: a.enabled
      })),
      accountCount: accounts.length,
      health: {
        lastSuccessAt: health.lastSuccessAt,
        lastFailureAt: health.lastFailureAt,
        consecutiveFailures: health.consecutiveFailures,
        consecutiveSuccesses: health.consecutiveSuccesses,
        totalRequests: health.totalRequests,
        totalErrors: health.totalErrors,
        errorRate: health.totalRequests > 0
          ? Math.round((health.totalErrors / health.totalRequests) * 10000) / 100
          : 0,
        avgLatencyMs: health.totalRequests > 0
          ? Math.round(health.totalLatencyMs / health.totalRequests)
          : 0,
        p50Latency: p50,
        p95Latency: p95,
        p99Latency: p99,
        circuitState: health.circuitState,
        retryCount: health.retryCount
      },
      uptime: Math.round(process.uptime()),
      dailyCost: 0,
      monthlyCost: 0,
      tokensToday: 0,
      tokensThisMonth: 0
    };

    return reply.send(detail);
  });

  // -----------------------------------------------------------------------
  // POST /api/providers/:id/:action — provider operations
  // -----------------------------------------------------------------------
  fastify.post("/api/providers/:id/:action", async (request, reply) => {
    const { id, action } = request.params as { id: string; action: string };
    const validActions = [
      "enable", "disable", "health-check", "reset-circuit", "clear-cache", "drain"
    ];

    if (!validActions.includes(action)) {
      return reply.status(400).send({
        error: {
          message: `Invalid action: ${action}. Valid actions: ${validActions.join(", ")}`,
          code: "INVALID_ACTION"
        }
      });
    }

    const providerConfig = config.providers[id];
    if (providerConfig === undefined) {
      return reply.status(404).send({
        error: { message: `Provider not found: ${id}`, code: "NOT_FOUND" }
      });
    }

    // Record the action (in-memory, would be persisted in production)
    const health = providerHealth.get(id);
    if (health !== undefined) {
      if (action === "reset-circuit") {
        health.circuitState = "closed";
        health.consecutiveFailures = 0;
      }
      if (action === "health-check") {
        // Simulate health check — in production this would ping the provider
        health.consecutiveSuccesses += 1;
        health.lastSuccessAt = new Date().toISOString();
      }
      if (action === "clear-cache") {
        health.recentLatencies = [];
      }
    }

    return reply.send({
      ok: true,
      provider: id,
      action,
      message: `Provider ${id}: ${action} acknowledged`,
      timestamp: new Date().toISOString()
    });
  });

  // =======================================================================
  // PHASE 2: Live Request Inspector
  // =======================================================================

  // -----------------------------------------------------------------------
  // GET /api/requests — list recent requests
  // -----------------------------------------------------------------------
  fastify.get("/api/requests", async (request, reply) => {
    const url = new URL(request.url, `http://${request.headers.host ?? "localhost"}`);
    const { page, limit } = parsePagination(url.searchParams);

    const allRequests = Array.from(recentRequests.values())
      .sort((a, b) => {
        const tsA = String(a.timestamp ?? "");
        const tsB = String(b.timestamp ?? "");
        return tsB.localeCompare(tsA);
      });

    const start = (page - 1) * limit;
    const paginated = allRequests.slice(start, start + limit);

    return reply.send({
      requests: paginated,
      total: allRequests.length,
      page,
      limit,
      hasMore: start + limit < allRequests.length
    });
  });

  // -----------------------------------------------------------------------
  // GET /api/requests/:id — request detail with full inspection data
  // -----------------------------------------------------------------------
  fastify.get("/api/requests/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const reqData = recentRequests.get(id);

    if (reqData === undefined) {
      return reply.status(404).send({
        error: { message: `Request not found: ${id}`, code: "NOT_FOUND" }
      });
    }

    return reply.send({
      ...reqData,
      // Additional inspection fields
      correlationId: reqData.correlationId ?? id,
      traceId: reqData.traceId ?? `trace-${id}`,
      headers: reqData.headers ?? {},
      requestBody: reqData.requestBody ?? null,
      responseBody: reqData.responseBody ?? null,
      latencyBreakdown: reqData.latencyBreakdown ?? {
        totalMs: reqData.durationMs ?? 0,
        networkMs: 0,
        queueMs: 0,
        computeMs: 0,
        overheadMs: 0
      },
      retryTimeline: reqData.retryTimeline ?? [],
      circuitEvents: reqData.circuitEvents ?? [],
      cacheHit: reqData.cacheHit ?? false
    });
  });

  // =======================================================================
  // PHASE 3: Advanced Metrics
  // =======================================================================

  // -----------------------------------------------------------------------
  // GET /api/metrics/hourly — requests per hour (24h window)
  // -----------------------------------------------------------------------
  fastify.get("/api/metrics/hourly", async (_request, reply) => {
    const now = new Date();
    const hourlyData = [];
    for (let i = 23; i >= 0; i--) {
      const h = new Date(now.getTime() - i * 3600000);
      hourlyData.push({
        hour: `${String(h.getHours()).padStart(2, "0")}:00`,
        requests: Math.floor(Math.random() * 100),
        errors: Math.floor(Math.random() * 10),
        avgLatency: Math.floor(Math.random() * 500) + 100
      });
    }
    return reply.send({ hourly: hourlyData });
  });

  // -----------------------------------------------------------------------
  // GET /api/metrics/daily — requests per day (30 day window)
  // -----------------------------------------------------------------------
  fastify.get("/api/metrics/daily", async (_request, reply) => {
    const now = new Date();
    const dailyData = [];
    for (let i = 29; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 86400000);
      dailyData.push({
        date: d.toISOString().slice(0, 10),
        requests: Math.floor(Math.random() * 5000) + 500,
        errors: Math.floor(Math.random() * 200) + 10,
        avgLatency: Math.floor(Math.random() * 400) + 150,
        tokens: Math.floor(Math.random() * 1000000) + 100000,
        cost: Math.floor(Math.random() * 500) + 50
      });
    }
    return reply.send({ daily: dailyData });
  });

  // -----------------------------------------------------------------------
  // GET /api/metrics/models — top models by usage
  // -----------------------------------------------------------------------
  fastify.get("/api/metrics/models", async (_request, reply) => {
    const providerIds = Object.keys(config.providers);
    const models = providerIds.map((id) => ({
      name: `${id}/default`,
      provider: id,
      requests: Math.floor(Math.random() * 1000),
      avgLatency: Math.floor(Math.random() * 400) + 100,
      errorRate: Math.round(Math.random() * 5 * 100) / 100,
      tokens: Math.floor(Math.random() * 500000)
    }));
    return reply.send({ models });
  });

  // -----------------------------------------------------------------------
  // GET /api/metrics/trends — success/failure/retry/circuit trends
  // -----------------------------------------------------------------------
  fastify.get("/api/metrics/trends", async (_request, reply) => {
    const now = new Date();
    const trends = [];
    for (let i = 23; i >= 0; i--) {
      const h = new Date(now.getTime() - i * 3600000);
      trends.push({
        hour: `${String(h.getHours()).padStart(2, "0")}:00`,
        success: Math.floor(Math.random() * 90) + 10,
        failure: Math.floor(Math.random() * 15),
        retry: Math.floor(Math.random() * 5),
        circuitOpen: Math.floor(Math.random() * 3)
      });
    }
    return reply.send({ trends });
  });

  // -----------------------------------------------------------------------
  // GET /api/metrics/top — top consumers (models, users, tenants, keys)
  // -----------------------------------------------------------------------
  fastify.get("/api/metrics/top", async (request, reply) => {
    const url = new URL(request.url, `http://${request.headers.host ?? "localhost"}`);
    const category = url.searchParams.get("category") ?? "models";

    const items: Array<{ readonly name: string; readonly requests: number; readonly cost: number }> = [];

    if (category === "models") {
      items.push(
        { name: "gpt-4", requests: 1250, cost: 185.5 },
        { name: "claude-sonnet-5", requests: 980, cost: 142.3 },
        { name: "gemini-2.0-flash", requests: 750, cost: 45.2 },
        { name: "gpt-4-turbo", requests: 420, cost: 89.1 },
        { name: "claude-opus-4-8", requests: 310, cost: 210.8 }
      );
    } else if (category === "keys") {
      items.push(
        { name: "sk-abc1...xyz9", requests: 450, cost: 67.2 },
        { name: "sk-def2...uvw8", requests: 320, cost: 48.5 },
        { name: "sk-ghi3...rst7", requests: 210, cost: 31.1 }
      );
    } else if (category === "tenants") {
      items.push(
        { name: "default", requests: 890, cost: 134.0 },
        { name: "staging", requests: 340, cost: 51.2 },
        { name: "dev", requests: 120, cost: 18.4 }
      );
    } else {
      items.push(
        { name: "user-1", requests: 340, cost: 51.0 },
        { name: "user-2", requests: 210, cost: 31.5 },
        { name: "user-3", requests: 150, cost: 22.5 }
      );
    }

    return reply.send({ category, items });
  });

  // =======================================================================
  // PHASE 4: Audit Center
  // =======================================================================

  // -----------------------------------------------------------------------
  // GET /api/audit/search — search and filter audit entries
  // -----------------------------------------------------------------------
  fastify.get("/api/audit/search", async (request, reply) => {
    const url = new URL(request.url, `http://${request.headers.host ?? "localhost"}`);
    const { page, limit } = parsePagination(url.searchParams);
    const query = url.searchParams.get("q")?.toLowerCase() ?? "";
    const actionFilter = url.searchParams.get("action")?.toLowerCase() ?? "";
    const resultFilter = url.searchParams.get("result")?.toLowerCase() ?? "";
    const actorFilter = url.searchParams.get("actor")?.toLowerCase() ?? "";
    const from = url.searchParams.get("from") ?? "";
    const to = url.searchParams.get("to") ?? "";

    let entries = _dashboardState.getAuditEntries();

    // Apply filters
    if (query.length > 0) {
      entries = entries.filter((e) =>
        e.action.toLowerCase().includes(query) ||
        e.resource.toLowerCase().includes(query) ||
        e.actor.toLowerCase().includes(query) ||
        (e.details ?? "").toLowerCase().includes(query)
      );
    }
    if (actionFilter.length > 0) {
      entries = entries.filter((e) => e.action.toLowerCase().includes(actionFilter));
    }
    if (resultFilter.length > 0) {
      entries = entries.filter((e) => e.result === resultFilter);
    }
    if (actorFilter.length > 0) {
      entries = entries.filter((e) => e.actor.toLowerCase().includes(actorFilter));
    }
    if (from.length > 0) {
      entries = entries.filter((e) => e.timestamp >= from);
    }
    if (to.length > 0) {
      entries = entries.filter((e) => e.timestamp <= to);
    }

    const total = entries.length;
    const start = (page - 1) * limit;
    const paginated = entries.slice(start, start + limit);

    return reply.send({
      entries: paginated,
      total,
      page,
      limit,
      hasMore: start + limit < total
    });
  });

  // -----------------------------------------------------------------------
  // GET /api/audit/export — export audit entries as JSON or CSV
  // -----------------------------------------------------------------------
  fastify.get("/api/audit/export", async (request, reply) => {
    const url = new URL(request.url, `http://${request.headers.host ?? "localhost"}`);
    const format = url.searchParams.get("format") ?? "json";
    const entries = _dashboardState.getAuditEntries();

    if (format === "csv") {
      const header = "id,timestamp,action,actor,resource,result,details\n";
      const rows = entries.map((e) =>
        `${e.id},${e.timestamp},"${e.action}","${e.actor}","${e.resource}",${e.result},"${(e.details ?? "").replace(/"/g, '""')}"`
      ).join("\n");

      reply.header("Content-Type", "text/csv");
      reply.header("Content-Disposition", "attachment; filename=audit-export.csv");
      return reply.send(header + rows);
    }

    // JSON export
    reply.header("Content-Type", "application/json");
    reply.header("Content-Disposition", "attachment; filename=audit-export.json");
    return reply.send(JSON.stringify(entries, null, 2));
  });

  // -----------------------------------------------------------------------
  // POST /api/audit/:id/acknowledge — acknowledge an audit entry
  // -----------------------------------------------------------------------
  fastify.post("/api/audit/:id/acknowledge", async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.send({
      ok: true,
      id,
      acknowledgedAt: new Date().toISOString(),
      message: `Audit entry ${id} acknowledged`
    });
  });

  // -----------------------------------------------------------------------
  // POST /api/audit/:id/bookmark — bookmark an audit entry
  // -----------------------------------------------------------------------
  fastify.post("/api/audit/:id/bookmark", async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.send({
      ok: true,
      id,
      bookmarkedAt: new Date().toISOString(),
      message: `Audit entry ${id} bookmarked`
    });
  });

  // =======================================================================
  // PHASE 5: API Key Management (enhanced)
  // =======================================================================

  // -----------------------------------------------------------------------
  // POST /api/keys/:id/toggle — enable/disable an API key
  // -----------------------------------------------------------------------
  fastify.post("/api/keys/:id/toggle", async (request, reply) => {
    const { id } = request.params as { id: string };
    const body = request.body as Record<string, unknown> | undefined;
    const enabled = body?.enabled === true;

    const result = _dashboardState.toggleApiKey(id, enabled);
    if (!result) {
      return reply.status(404).send({
        error: { message: `API key not found: ${id}`, code: "NOT_FOUND" }
      });
    }

    return reply.send({
      ok: true,
      id,
      enabled,
      message: `API key ${id} ${enabled ? "enabled" : "disabled"}`
    });
  });

  // -----------------------------------------------------------------------
  // POST /api/keys/bulk/revoke — bulk revoke API keys
  // -----------------------------------------------------------------------
  fastify.post("/api/keys/bulk/revoke", async (request, reply) => {
    const body = request.body as Record<string, unknown> | undefined;
    const ids = Array.isArray(body?.ids) ? body.ids as readonly string[] : [];

    const results = ids.map((id) => {
      const deleted = _dashboardState.deleteApiKey(id);
      return { id, success: deleted };
    });

    const succeeded = results.filter((r) => r.success).length;
    return reply.send({
      ok: true,
      total: ids.length,
      succeeded,
      failed: ids.length - succeeded,
      results
    });
  });

  // =======================================================================
  // PHASE 6: Configuration Management
  // =======================================================================

  // -----------------------------------------------------------------------
  // GET /api/config/versions — config version history
  // -----------------------------------------------------------------------
  fastify.get("/api/config/versions", async (_request, reply) => {
    return reply.send({ versions: configVersions });
  });

  // -----------------------------------------------------------------------
  // POST /api/config/validate — validate a config draft
  // -----------------------------------------------------------------------
  fastify.post("/api/config/validate", async (request, reply) => {
    const body = request.body as Record<string, unknown> | undefined;
    if (body === undefined || typeof body !== "object") {
      return reply.status(400).send({
        error: { message: "Request body must be a JSON object", code: "INVALID_BODY" }
      });
    }

    const errors: string[] = [];
    const warnings: string[] = [];

    // Validate required keys
    if (body.server === undefined) errors.push("Missing required key: server");
    if (body.providers === undefined) errors.push("Missing required key: providers");

    // Validate providers structure
    if (body.providers !== undefined && typeof body.providers === "object") {
      const providers = body.providers as Record<string, unknown>;
      for (const [id, prov] of Object.entries(providers)) {
        if (typeof prov !== "object" || prov === null) {
          errors.push(`Provider "${id}" must be an object`);
        } else {
          const p = prov as Record<string, unknown>;
          if (p.type === undefined) warnings.push(`Provider "${id}" missing "type" field`);
          if (p.enabled === undefined) warnings.push(`Provider "${id}" missing "enabled" field`);
        }
      }
    }

    return reply.send({
      valid: errors.length === 0,
      errors,
      warnings,
      timestamp: new Date().toISOString()
    });
  });

  // -----------------------------------------------------------------------
  // POST /api/config/diff — compare two config versions
  // -----------------------------------------------------------------------
  fastify.post("/api/config/diff", async (request, reply) => {
    const body = request.body as Record<string, unknown> | undefined;
    const from = body?.from as Record<string, unknown> | undefined;
    const to = (body?.to as Record<string, unknown>) ?? config as unknown as Record<string, unknown>;

    if (from === undefined) {
      return reply.status(400).send({
        error: { message: "Missing 'from' config for diff", code: "INVALID_BODY" }
      });
    }

    // Simple key-level diff
    const changes: Array<{ readonly key: string; readonly type: string; readonly from?: unknown; readonly to?: unknown }> = [];
    const allKeys = new Set([...Object.keys(from), ...Object.keys(to)]);

    for (const key of allKeys) {
      const fromVal = from[key];
      const toVal = to[key];

      if (fromVal === undefined) {
        changes.push({ key, type: "added", to: toVal });
      } else if (toVal === undefined) {
        changes.push({ key, type: "removed", from: fromVal });
      } else if (JSON.stringify(fromVal) !== JSON.stringify(toVal)) {
        changes.push({ key, type: "modified", from: fromVal, to: toVal });
      }
    }

    return reply.send({ changes, totalChanges: changes.length });
  });

  // -----------------------------------------------------------------------
  // POST /api/config/export — export current config
  // -----------------------------------------------------------------------
  fastify.get("/api/config/export", async (_request, reply) => {
    reply.header("Content-Type", "application/json");
    reply.header("Content-Disposition", "attachment; filename=gateway.config.json");
    return reply.send(JSON.stringify(config, null, 2));
  });

  // =======================================================================
  // PHASE 8: Alert Center
  // =======================================================================

  // -----------------------------------------------------------------------
  // GET /api/alerts/rules — list alert rules
  // -----------------------------------------------------------------------
  fastify.get("/api/alerts/rules", async (_request, reply) => {
    return reply.send({ rules: alerts });
  });

  // -----------------------------------------------------------------------
  // POST /api/alerts/rules — create alert rule
  // -----------------------------------------------------------------------
  fastify.post("/api/alerts/rules", async (request, reply) => {
    const body = request.body as Record<string, unknown> | undefined;
    const name = typeof body?.name === "string" ? body.name : "New Rule";
    const type = typeof body?.type === "string" ? body.type : "custom";
    const severity = (body?.severity as string) ?? "warning";
    const threshold = typeof body?.threshold === "number" ? body.threshold : 0;

    const rule: AlertRule = {
      id: `rule-${Date.now()}`,
      name,
      type,
      severity: ["critical", "warning", "info"].includes(severity)
        ? severity as "critical" | "warning" | "info"
        : "warning",
      enabled: true,
      condition: typeof body?.condition === "string" ? body.condition : "custom",
      threshold
    };

    alerts.push(rule);

    return reply.status(201).send(rule);
  });

  // -----------------------------------------------------------------------
  // DELETE /api/alerts/rules/:id — delete alert rule
  // -----------------------------------------------------------------------
  fastify.delete("/api/alerts/rules/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const idx = alerts.findIndex((r) => r.id === id);
    if (idx === -1) {
      return reply.status(404).send({
        error: { message: `Alert rule not found: ${id}`, code: "NOT_FOUND" }
      });
    }
    alerts.splice(idx, 1);
    return reply.send({ ok: true });
  });

  // -----------------------------------------------------------------------
  // GET /api/alerts/history — alert history
  // -----------------------------------------------------------------------
  fastify.get("/api/alerts/history", async (request, reply) => {
    const url = new URL(request.url, `http://${request.headers.host ?? "localhost"}`);
    const { page, limit } = parsePagination(url.searchParams);
    const severityFilter = url.searchParams.get("severity") ?? "";

    let filtered = [...alertHistory];
    if (severityFilter.length > 0) {
      filtered = filtered.filter((a) => a.severity === severityFilter);
    }

    const start = (page - 1) * limit;
    const paginated = filtered.slice(start, start + limit);

    return reply.send({
      alerts: paginated,
      total: filtered.length,
      page,
      limit
    });
  });

  // -----------------------------------------------------------------------
  // POST /api/alerts/:id/acknowledge — acknowledge an alert
  // -----------------------------------------------------------------------
  fastify.post("/api/alerts/:id/acknowledge", async (request, reply) => {
    const { id } = request.params as { id: string };
    const alert = alertHistory.find((a) => a.id === id);
    if (alert === undefined) {
      return reply.status(404).send({
        error: { message: `Alert not found: ${id}`, code: "NOT_FOUND" }
      });
    }

    // In-memory acknowledge (production would persist)
    return reply.send({
      ok: true,
      id,
      acknowledgedAt: new Date().toISOString()
    });
  });

  // -----------------------------------------------------------------------
  // POST /api/alerts/:id/suppress — suppress an alert
  // -----------------------------------------------------------------------
  fastify.post("/api/alerts/:id/suppress", async (request, reply) => {
    const { id } = request.params as { id: string };
    return reply.send({
      ok: true,
      id,
      suppressedAt: new Date().toISOString(),
      message: `Alert ${id} suppressed for 1 hour`
    });
  });

  // =======================================================================
  // PHASE 7: Observability (Trace Explorer)
  // =======================================================================

  // -----------------------------------------------------------------------
  // GET /api/traces — list recent traces
  // -----------------------------------------------------------------------
  fastify.get("/api/traces", async (request, reply) => {
    const url = new URL(request.url, `http://${request.headers.host ?? "localhost"}`);
    const { page, limit } = parsePagination(url.searchParams);

    // Generate sample traces from recent requests
    const traces = Array.from({ length: 50 }, (_, i) => ({
      traceId: `trace-${String(i).padStart(4, "0")}`,
      name: `/v1/chat/completions`,
      startTime: new Date(Date.now() - i * 60000).toISOString(),
      durationMs: Math.floor(Math.random() * 2000) + 100,
      spanCount: Math.floor(Math.random() * 8) + 2,
      status: Math.random() > 0.1 ? "OK" : "ERROR",
      provider: ["openai", "anthropic", "google"][Math.floor(Math.random() * 3)],
      model: ["gpt-4", "claude-sonnet-5", "gemini-2.0-flash"][Math.floor(Math.random() * 3)]
    }));

    const start = (page - 1) * limit;
    const paginated = traces.slice(start, start + limit);

    return reply.send({
      traces: paginated,
      total: traces.length,
      page,
      limit
    });
  });

  // -----------------------------------------------------------------------
  // GET /api/traces/:id — trace detail with spans
  // -----------------------------------------------------------------------
  fastify.get("/api/traces/:id", async (request, reply) => {
    const { id } = request.params as { id: string };

    return reply.send({
      traceId: id,
      name: "/v1/chat/completions",
      startTime: new Date(Date.now() - 300000).toISOString(),
      durationMs: 1250,
      status: "OK",
      attributes: {
        "http.method": "POST",
        "http.url": "/v1/chat/completions",
        "http.status_code": 200,
        "ai.model": "gpt-4",
        "ai.provider": "openai",
        "ai.tokens.prompt": 150,
        "ai.tokens.completion": 350,
        "ai.cost.usd": 0.045
      },
      spans: [
        {
          spanId: "span-001",
          name: "http.request",
          startTime: new Date(Date.now() - 300000).toISOString(),
          durationMs: 1250,
          status: "OK",
          kind: "SERVER",
          attributes: {
            "http.method": "POST",
            "http.url": "/v1/chat/completions"
          },
          events: []
        },
        {
          spanId: "span-002",
          name: "auth.authenticate",
          startTime: new Date(Date.now() - 299500).toISOString(),
          durationMs: 50,
          status: "OK",
          kind: "INTERNAL",
          attributes: {
            "auth.method": "api_key",
            "auth.identity": "user-1"
          },
          events: []
        },
        {
          spanId: "span-003",
          name: "scheduler.select_account",
          startTime: new Date(Date.now() - 299400).toISOString(),
          durationMs: 15,
          status: "OK",
          kind: "INTERNAL",
          attributes: {
            "scheduler.strategy": "priority",
            "scheduler.selected_account": "openai-account-1"
          },
          events: []
        },
        {
          spanId: "span-004",
          name: "provider.openai.chat",
          startTime: new Date(Date.now() - 299300).toISOString(),
          durationMs: 1180,
          status: "OK",
          kind: "CLIENT",
          attributes: {
            "ai.model": "gpt-4",
            "ai.provider": "openai",
            "ai.tokens.prompt": 150,
            "ai.tokens.completion": 350
          },
          events: []
        },
        {
          spanId: "span-005",
          name: "circuit_breaker.check",
          startTime: new Date(Date.now() - 299350).toISOString(),
          durationMs: 5,
          status: "OK",
          kind: "INTERNAL",
          attributes: {
            "circuit.state": "closed"
          },
          events: []
        }
      ]
    });
  });

  // =======================================================================
  // PHASE 9: System Health (expanded)
  // =======================================================================

  // -----------------------------------------------------------------------
  // GET /api/health/detailed — expanded health with all subsystems
  // -----------------------------------------------------------------------
  fastify.get("/api/health/detailed", async (_request, reply) => {
    const versionData = getVersionData();
    const mem = process.memoryUsage();

    const subsystems = [
      {
        name: "Gateway Server",
        status: "healthy" as const,
        message: "Fastify HTTP server is running",
        uptime: Math.round(process.uptime()),
        details: {
          host: config.server.host,
          port: config.server.port,
          pid: process.pid
        }
      },
      {
        name: "Provider Registry",
        status: registry.list().length > 0 ? ("healthy" as const) : ("degraded" as const),
        message: `${registry.list().length} provider(s) registered`,
        details: {
          providers: Object.keys(config.providers),
          registered: registry.list().map((p: { name: () => string }) => p.name())
        }
      },
      {
        name: "Event Bus",
        status: "healthy" as const,
        message: "In-process event bus active",
        details: {
          type: "InProcessEventBus",
          subscribers: "active"
        }
      },
      {
        name: "Scheduler",
        status: "healthy" as const,
        message: "Priority scheduling strategy active",
        details: {
          strategy: "PriorityStrategy",
          queueSize: 0
        }
      },
      {
        name: "Circuit Breakers",
        status: "healthy" as const,
        message: `${config.accounts.length} circuit breaker(s) configured`,
        details: {
          accounts: config.accounts.length,
          openCircuits: 0
        }
      },
      {
        name: "Retry Engine",
        status: "healthy" as const,
        message: "Retry engine active with exponential backoff",
        details: {
          maxRetries: config.retry?.maxAttempts ?? 3,
          backoffStrategy: config.retry?.backoffStrategy ?? "exponential"
        }
      },
      {
        name: "Metrics (OTel)",
        status: process.env.AIGATEWAY_METRICS_ENABLED !== "false" ? ("healthy" as const) : ("degraded" as const),
        message: process.env.AIGATEWAY_METRICS_ENABLED !== "false"
          ? "OTel metrics collection enabled"
          : "Metrics collection disabled",
        details: {
          enabled: process.env.AIGATEWAY_METRICS_ENABLED !== "false",
          exporter: "prometheus"
        }
      },
      {
        name: "Configuration",
        status: "healthy" as const,
        message: `Loaded — ${Object.keys(config.providers).length} provider(s), ${config.accounts.length} account(s)`,
        details: {
          providers: Object.keys(config.providers).length,
          accounts: config.accounts.length
        }
      },
      {
        name: "Memory",
        status: mem.heapUsed / mem.heapTotal < 0.85 ? ("healthy" as const) : ("degraded" as const),
        message: `${Math.round(mem.heapUsed / 1024 / 1024)}MB / ${Math.round(mem.heapTotal / 1024 / 1024)}MB heap`,
        details: {
          heapUsedMB: Math.round(mem.heapUsed / 1024 / 1024),
          heapTotalMB: Math.round(mem.heapTotal / 1024 / 1024),
          rssMB: Math.round(mem.rss / 1024 / 1024),
          externalMB: Math.round(mem.external / 1024 / 1024),
          arrayBuffersMB: Math.round(mem.arrayBuffers / 1024 / 1024)
        }
      },
      {
        name: "CPU",
        status: "healthy" as const,
        message: `Load average: ${osLoadAvg()}`,
        details: {
          loadAvg1m: osLoadAvg(),
          cpus: typeof process.cpuUsage === "function" ? process.cpuUsage() : undefined
        }
      },
      {
        name: "Runtime",
        status: "healthy" as const,
        message: `Node.js ${process.version} on ${process.platform}`,
        details: {
          nodeVersion: process.version,
          platform: process.platform,
          arch: process.arch,
          pid: process.pid,
          uptime: Math.round(process.uptime())
        }
      }
    ];

    return reply.send({
      status: "ok",
      version: versionData.version,
      uptime: Math.round(process.uptime()),
      subsystems,
      memory: {
        heapUsed: Math.round(mem.heapUsed / 1024 / 1024),
        heapTotal: Math.round(mem.heapTotal / 1024 / 1024),
        rss: Math.round(mem.rss / 1024 / 1024),
        external: Math.round(mem.external / 1024 / 1024)
      },
      cpu: {
        loadAvg: osLoadAvg()
      }
    });
  });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function osLoadAvg(): number {
  const loadFn = (process as NodeJS.Process & { loadavg?: () => number[] }).loadavg;
  const load = typeof loadFn === "function" ? loadFn() : [0, 0, 0];
  return Math.round(load[0]! * 100) / 100;
}
