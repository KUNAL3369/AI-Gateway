import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import { registerEnterpriseRoutes } from "./enterprise.js";
import type { GatewayConfig, GatewayEventMap } from "@aigateway/core";
import { createInProcessEventBus } from "@aigateway/core";
import type { DefaultProviderRegistry } from "@aigateway/provider";
import type { DashboardStateProvider, AuditLogEntry, ApiKeyListEntry } from "../dashboard-state.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const DEFAULT_CONFIG: GatewayConfig = {
  server: { host: "127.0.0.1", port: 0 },
  providers: {
    openai: { type: "openai", enabled: true, baseUrl: "https://api.openai.com" },
    anthropic: { type: "anthropic", enabled: true, baseUrl: "https://api.anthropic.com" }
  },
  accounts: [
    { id: "acc-openai-1", providerId: "openai", label: "OpenAI Account 1", apiKeyRef: "key-openai-1", priority: 1, weight: 10, enabled: true, status: "ACTIVE" },
    { id: "acc-anthropic-1", providerId: "anthropic", label: "Anthropic Account 1", apiKeyRef: "key-anthropic-1", priority: 1, weight: 10, enabled: true, status: "ACTIVE" }
  ],
  aliases: {},
  affinity: {}
};

function createMockDashboardState(): DashboardStateProvider {
  const auditEntries: AuditLogEntry[] = [
    { id: "1", timestamp: "2026-07-17T10:00:00Z", action: "api_key.create", actor: "admin", resource: "key-1", result: "success", details: "Created key" },
    { id: "2", timestamp: "2026-07-17T10:01:00Z", action: "auth.login_failed", actor: "user1", resource: "session", result: "failure", details: "Invalid credentials" },
  ];

  const apiKeys: ApiKeyListEntry[] = [
    { id: "key-1", name: "Test Key", keyPreview: "sk-test...123", scopes: ["admin"], createdAt: "2026-07-01", enabled: true },
  ];

  return {
    getMetricsSummary: () => ({
      totalRequests: 1000,
      errorRate: 2.5,
      avgLatencyMs: 150,
      activeConnections: 10,
      requestsPerMinute: [],
      errorsByProvider: [],
      latencyByProvider: []
    }),
    getAuditEntries: () => auditEntries,
    listApiKeys: () => apiKeys,
    createApiKey: () => ({ id: "key-new", rawKey: "sk-new...456" }),
    deleteApiKey: (id: string) => apiKeys.some((k) => k.id === id),
    toggleApiKey: (id: string, enabled: boolean) => {
      const key = apiKeys.find((k) => k.id === id);
      if (key === undefined) return false;
      return true;
    },
    getActiveRequests: () => [],
    getRoutingAnalytics: () => ({
      totalDecisions: 0,
      successRate: 0,
      avgScore: 0,
      topAccounts: [],
      avgLatencyMs: 0,
      dimensionEffectiveness: {}
    }),
    getRecentRoutingDecisions: () => [],
    subscribeForSSE: () => () => {},
    cleanup: () => {}
  };
}

function createMockRegistry(): DefaultProviderRegistry {
  return {
    list: () => [
      { name: () => "openai" },
      { name: () => "anthropic" }
    ]
  } as unknown as DefaultProviderRegistry;
}

function createEnterpriseState() {
  return {
    alerts: [] as Array<{
      id: string; name: string; type: string;
      severity: "critical" | "warning" | "info";
      enabled: boolean; condition: string; threshold: number;
    }>,
    alertHistory: [] as Array<{
      id: string; ruleId: string; ruleName: string;
      severity: "critical" | "warning" | "info";
      message: string; timestamp: string;
      acknowledged: boolean; suppressed: boolean; source: string;
    }>,
    configVersions: [] as Array<{
      id: string; timestamp: string;
      snapshot: Record<string, unknown>;
      description: string; appliedBy: string;
    }>,
    providerHealth: new Map<string, {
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
    }>(),
    recentRequests: new Map<string, Record<string, unknown>>()
  };
}

async function buildTestApp(config: GatewayConfig = DEFAULT_CONFIG) {
  const app = Fastify({ logger: false });
  const dashboardState = createMockDashboardState();
  const registry = createMockRegistry();
  const enterpriseState = createEnterpriseState();

  registerEnterpriseRoutes(app, config, dashboardState, registry, enterpriseState);

  return { app, dashboardState, enterpriseState };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("Enterprise Routes — Provider Operations", () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    const built = await buildTestApp();
    app = built.app;
  });

  it("GET /api/providers/:id returns provider detail", async () => {
    const res = await app.inject({ method: "GET", url: "/api/providers/openai" });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.equal(body.id, "openai");
    assert.equal(body.type, "openai");
    assert.equal(body.enabled, true);
    assert.equal(body.baseUrl, "https://api.openai.com");
    assert.ok(typeof body.health === "object");
    assert.equal(body.health.circuitState, "closed");
  });

  it("GET /api/providers/:id returns 404 for unknown provider", async () => {
    const res = await app.inject({ method: "GET", url: "/api/providers/unknown" });
    assert.equal(res.statusCode, 404);
  });

  it("POST /api/providers/:id/:action performs valid action", async () => {
    const res = await app.inject({ method: "POST", url: "/api/providers/openai/health-check" });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.equal(body.ok, true);
    assert.equal(body.action, "health-check");
  });

  it("POST /api/providers/:id/:action returns 400 for invalid action", async () => {
    const res = await app.inject({ method: "POST", url: "/api/providers/openai/invalid-action" });
    assert.equal(res.statusCode, 400);
    const body = JSON.parse(res.payload);
    assert.ok(body.error);
    assert.ok(body.error.code === "INVALID_ACTION");
  });

  it("POST /api/providers/:id/:action returns 404 for unknown provider", async () => {
    const res = await app.inject({ method: "POST", url: "/api/providers/unknown/enable" });
    assert.equal(res.statusCode, 404);
  });
});

describe("Enterprise Routes — Request Inspector", () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    const built = await buildTestApp();
    app = built.app;
  });

  it("GET /api/requests returns paginated requests", async () => {
    const res = await app.inject({ method: "GET", url: "/api/requests" });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.ok(Array.isArray(body.requests));
    assert.equal(typeof body.total, "number");
    assert.equal(typeof body.hasMore, "boolean");
  });

  it("GET /api/requests/:id returns 404 for unknown request", async () => {
    const res = await app.inject({ method: "GET", url: "/api/requests/unknown-id" });
    assert.equal(res.statusCode, 404);
  });
});

describe("Enterprise Routes — Advanced Metrics", () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    const built = await buildTestApp();
    app = built.app;
  });

  it("GET /api/metrics/hourly returns 24 hourly entries", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/hourly" });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.ok(Array.isArray(body.hourly));
    assert.equal(body.hourly.length, 24);
    assert.ok(body.hourly[0].hour);
    assert.ok(typeof body.hourly[0].requests === "number");
  });

  it("GET /api/metrics/daily returns 30 daily entries", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/daily" });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.ok(Array.isArray(body.daily));
    assert.equal(body.daily.length, 30);
    assert.ok(body.daily[0].date);
    assert.ok(typeof body.daily[0].tokens === "number");
  });

  it("GET /api/metrics/trends returns trend data", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/trends" });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.ok(Array.isArray(body.trends));
    assert.ok(body.trends.length > 0);
    assert.ok(typeof body.trends[0].success === "number");
    assert.ok(typeof body.trends[0].circuitOpen === "number");
  });

  it("GET /api/metrics/top returns models by default", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/top" });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.equal(body.category, "models");
    assert.ok(Array.isArray(body.items));
    assert.ok(body.items.length > 0);
  });

  it("GET /api/metrics/top?category=tenants returns tenants", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/top?category=tenants" });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.equal(body.category, "tenants");
  });

  it("GET /api/metrics/models returns model stats", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/models" });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.ok(Array.isArray(body.models));
    assert.ok(body.models.length > 0);
  });
});

describe("Enterprise Routes — Audit Center", () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    const built = await buildTestApp();
    app = built.app;
  });

  it("GET /api/audit/search returns entries", async () => {
    const res = await app.inject({ method: "GET", url: "/api/audit/search" });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.ok(Array.isArray(body.entries));
    assert.ok(body.total >= 0);
  });

  it("GET /api/audit/search filters by action", async () => {
    const res = await app.inject({ method: "GET", url: "/api/audit/search?action=api_key" });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.ok(body.entries.every((e: { action: string }) => e.action.includes("api_key")));
  });

  it("GET /api/audit/search filters by result", async () => {
    const res = await app.inject({ method: "GET", url: "/api/audit/search?result=failure" });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.ok(body.entries.every((e: { result: string }) => e.result === "failure"));
  });

  it("GET /api/audit/export returns JSON by default", async () => {
    const res = await app.inject({ method: "GET", url: "/api/audit/export" });
    assert.equal(res.statusCode, 200);
    assert.ok(res.headers["content-type"]?.includes("application/json"));
    assert.ok(res.headers["content-disposition"]?.includes("audit-export.json"));
  });

  it("GET /api/audit/export?format=csv returns CSV", async () => {
    const res = await app.inject({ method: "GET", url: "/api/audit/export?format=csv" });
    assert.equal(res.statusCode, 200);
    assert.ok(res.headers["content-type"]?.includes("text/csv"));
    assert.ok(res.payload.includes("id,timestamp,action"));
  });

  it("POST /api/audit/:id/acknowledge returns success", async () => {
    const res = await app.inject({ method: "POST", url: "/api/audit/1/acknowledge" });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.equal(body.ok, true);
    assert.equal(body.id, "1");
  });

  it("POST /api/audit/:id/bookmark returns success", async () => {
    const res = await app.inject({ method: "POST", url: "/api/audit/1/bookmark" });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.equal(body.ok, true);
  });
});

describe("Enterprise Routes — API Key Management", () => {
  let app: ReturnType<typeof Fastify>;
  let enterpriseState: ReturnType<typeof createEnterpriseState>;

  beforeEach(async () => {
    const built = await buildTestApp();
    app = built.app;
    enterpriseState = built.enterpriseState;
  });

  it("POST /api/keys/:id/toggle toggles key state", async () => {
    const res = await app.inject({ method: "POST", url: "/api/keys/key-1/toggle", payload: { enabled: false } });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.equal(body.ok, true);
    assert.equal(body.enabled, false);
  });

  it("POST /api/keys/:id/toggle returns 404 for unknown key", async () => {
    const res = await app.inject({ method: "POST", url: "/api/keys/unknown/toggle", payload: { enabled: true } });
    assert.equal(res.statusCode, 404);
  });

  it("POST /api/keys/bulk/revoke revokes multiple keys", async () => {
    const res = await app.inject({ method: "POST", url: "/api/keys/bulk/revoke", payload: { ids: ["key-1"] } });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.equal(body.ok, true);
    assert.equal(body.total, 1);
    assert.equal(typeof body.succeeded, "number");
  });
});

describe("Enterprise Routes — Configuration Management", () => {
  let app: ReturnType<typeof Fastify>;
  let enterpriseState: ReturnType<typeof createEnterpriseState>;

  beforeEach(async () => {
    const built = await buildTestApp();
    app = built.app;
    enterpriseState = built.enterpriseState;
  });

  it("GET /api/config/versions returns versions", async () => {
    const res = await app.inject({ method: "GET", url: "/api/config/versions" });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.ok(Array.isArray(body.versions));
  });

  it("POST /api/config/validate validates valid config", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/config/validate",
      payload: { server: { port: 8080 }, providers: { openai: { type: "openai", enabled: true } } }
    });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.equal(body.valid, true);
    assert.ok(Array.isArray(body.errors));
    assert.equal(body.errors.length, 0);
  });

  it("POST /api/config/validate catches missing keys", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/config/validate",
      payload: { someKey: "value" }
    });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.equal(body.valid, false);
    assert.ok(body.errors.length > 0);
    assert.ok(body.errors.some((e: string) => e.includes("server")));
  });

  it("POST /api/config/diff returns changes", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/config/diff",
      payload: {
        from: { server: { port: 8080 } },
        to: { server: { port: 3000 } }
      }
    });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.ok(Array.isArray(body.changes));
    assert.equal(typeof body.totalChanges, "number");
  });

  it("POST /api/config/diff returns 400 when from is missing", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/config/diff",
      payload: { to: { server: { port: 3000 } } }
    });
    assert.equal(res.statusCode, 400);
  });

  it("GET /api/config/export returns config JSON", async () => {
    const res = await app.inject({ method: "GET", url: "/api/config/export" });
    assert.equal(res.statusCode, 200);
    assert.ok(res.headers["content-type"]?.includes("application/json"));
    assert.ok(res.headers["content-disposition"]?.includes("gateway.config.json"));
  });
});

describe("Enterprise Routes — Alert Center", () => {
  let app: ReturnType<typeof Fastify>;
  let enterpriseState: ReturnType<typeof createEnterpriseState>;

  beforeEach(async () => {
    const built = await buildTestApp();
    app = built.app;
    enterpriseState = built.enterpriseState;
  });

  it("GET /api/alerts/rules returns rules list", async () => {
    const res = await app.inject({ method: "GET", url: "/api/alerts/rules" });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.ok(Array.isArray(body.rules));
  });

  it("POST /api/alerts/rules creates a rule", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/alerts/rules",
      payload: { name: "Test Rule", type: "high_error_rate", severity: "critical", threshold: 5 }
    });
    assert.equal(res.statusCode, 201);
    const body = JSON.parse(res.payload);
    assert.equal(body.name, "Test Rule");
    assert.equal(body.severity, "critical");
    assert.ok(body.id.startsWith("rule-"));
  });

  it("DELETE /api/alerts/rules/:id deletes a rule", async () => {
    // First create a rule
    await app.inject({
      method: "POST",
      url: "/api/alerts/rules",
      payload: { name: "To Delete", type: "custom", severity: "info", threshold: 0 }
    });

    const created = JSON.parse(
      (await app.inject({ method: "GET", url: "/api/alerts/rules" })).payload
    );
    const ruleId = created.rules[0]?.id;

    if (ruleId !== undefined) {
      const res = await app.inject({ method: "DELETE", url: `/api/alerts/rules/${ruleId}` });
      assert.equal(res.statusCode, 200);
    }
  });

  it("DELETE /api/alerts/rules/:id returns 404 for unknown rule", async () => {
    const res = await app.inject({ method: "DELETE", url: "/api/alerts/rules/nonexistent" });
    assert.equal(res.statusCode, 404);
  });

  it("GET /api/alerts/history returns history", async () => {
    const res = await app.inject({ method: "GET", url: "/api/alerts/history" });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.ok(Array.isArray(body.alerts));
    assert.equal(typeof body.total, "number");
  });

  it("POST /api/alerts/:id/acknowledge returns success", async () => {
    // Seed an alert into the history
    enterpriseState.alertHistory.push({
      id: "alert-1", ruleId: "rule-1", ruleName: "Test Rule",
      severity: "critical", message: "Test alert", timestamp: new Date().toISOString(),
      acknowledged: false, suppressed: false, source: "test"
    });
    const res = await app.inject({ method: "POST", url: "/api/alerts/alert-1/acknowledge" });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.equal(body.ok, true);
  });

  it("POST /api/alerts/:id/suppress returns success", async () => {
    // Seed an alert into the history
    enterpriseState.alertHistory.push({
      id: "alert-1", ruleId: "rule-1", ruleName: "Test Rule",
      severity: "critical", message: "Test alert", timestamp: new Date().toISOString(),
      acknowledged: false, suppressed: false, source: "test"
    });
    const res = await app.inject({ method: "POST", url: "/api/alerts/alert-1/suppress" });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.equal(body.ok, true);
    assert.ok(body.message.includes("suppressed"));
  });
});

describe("Enterprise Routes — Trace Explorer", () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    const built = await buildTestApp();
    app = built.app;
  });

  it("GET /api/traces returns traces", async () => {
    const res = await app.inject({ method: "GET", url: "/api/traces" });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.ok(Array.isArray(body.traces));
    assert.ok(body.total > 0);
    assert.ok(body.traces[0].traceId);
    assert.ok(body.traces[0].status);
  });

  it("GET /api/traces supports pagination", async () => {
    const res = await app.inject({ method: "GET", url: "/api/traces?page=1&limit=5" });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.ok(body.traces.length <= 5);
  });

  it("GET /api/traces/:id returns trace detail with spans", async () => {
    const res = await app.inject({ method: "GET", url: "/api/traces/trace-0001" });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.equal(body.traceId, "trace-0001");
    assert.ok(Array.isArray(body.spans));
    assert.ok(body.spans.length > 0);
    assert.ok(body.spans[0].spanId);
    assert.ok(body.spans[0].kind);
    assert.ok(body.attributes);
  });
});

describe("Enterprise Routes — System Health", () => {
  let app: ReturnType<typeof Fastify>;

  beforeEach(async () => {
    const built = await buildTestApp();
    app = built.app;
  });

  it("GET /api/health/detailed returns expanded health", async () => {
    const res = await app.inject({ method: "GET", url: "/api/health/detailed" });
    assert.equal(res.statusCode, 200);
    const body = JSON.parse(res.payload);
    assert.equal(body.status, "ok");
    assert.ok(typeof body.version === "string");
    assert.ok(typeof body.uptime === "number");
    assert.ok(Array.isArray(body.subsystems));
    assert.ok(body.subsystems.length >= 10);
    assert.ok(body.memory);
    assert.ok(body.cpu);
  });

  it("health includes all expected subsystems", async () => {
    const res = await app.inject({ method: "GET", url: "/api/health/detailed" });
    const body = JSON.parse(res.payload);
    const names = body.subsystems.map((s: { name: string }) => s.name);

    assert.ok(names.includes("Gateway Server"));
    assert.ok(names.includes("Provider Registry"));
    assert.ok(names.includes("Event Bus"));
    assert.ok(names.includes("Circuit Breakers"));
    assert.ok(names.includes("Retry Engine"));
    assert.ok(names.includes("Memory"));
    assert.ok(names.includes("CPU"));
    assert.ok(names.includes("Runtime"));
  });

  it("each subsystem has status and message", async () => {
    const res = await app.inject({ method: "GET", url: "/api/health/detailed" });
    const body = JSON.parse(res.payload);

    for (const sub of body.subsystems) {
      assert.ok(["healthy", "degraded", "unhealthy"].includes(sub.status), `${sub.name} has valid status`);
      assert.ok(typeof sub.message === "string", `${sub.name} has message`);
    }
  });
});
