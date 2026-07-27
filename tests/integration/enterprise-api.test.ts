/**
 * Enterprise API Integration Tests
 *
 * Tests every management API endpoint via Fastify's inject().
 * Uses mock DashboardState, mock ProviderRegistry, and in-memory state.
 * Self-contained — does NOT import from @aigateway/core or @aigateway/provider.
 */

import { describe, it, beforeEach, expect } from "vitest";
import Fastify from "fastify";
import { registerEnterpriseRoutes } from "../../apps/gateway/dist/server/routes/enterprise.js";
import { createGatewayConfig } from "../fixtures/factories.js";
import {
  createMockDashboardState,
  createMockRegistry,
  createEnterpriseState,
} from "../fixtures/mocks.js";
import type { EnterpriseState } from "../fixtures/mocks.js";

// ---------------------------------------------------------------------------
// Test app builder
// ---------------------------------------------------------------------------

interface TestApp {
  app: ReturnType<typeof Fastify>;
  state: EnterpriseState;
}

async function buildTestApp(): Promise<TestApp> {
  const app = Fastify({ logger: false });
  const config = createGatewayConfig();
  const dashboardState = createMockDashboardState();
  const registry = createMockRegistry(["openai", "anthropic"]);
  const state = createEnterpriseState();

  registerEnterpriseRoutes(app, config, dashboardState as never, registry as never, state);
  await app.ready();

  return { app, state };
}

// ===========================================================================
// PHASE 1: Provider Operations
// ===========================================================================

describe("Provider Operations", () => {
  let app: TestApp["app"];

  beforeEach(async () => {
    ({ app } = await buildTestApp());
  });

  it("GET /api/providers/:id returns provider detail with health metrics", async () => {
    const res = await app.inject({ method: "GET", url: "/api/providers/openai" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.id).toBe("openai");
    expect(body.type).toBe("openai");
    expect(body.enabled).toBe(true);
    expect(body.baseUrl).toBe("https://api.openai.com");
    expect(body.health).toBeDefined();
    expect(body.health.circuitState).toBe("closed");
    expect(typeof body.health.totalRequests).toBe("number");
    expect(typeof body.health.errorRate).toBe("number");
    expect(typeof body.health.avgLatencyMs).toBe("number");
    expect(typeof body.health.p50Latency).toBe("number");
    expect(typeof body.health.p95Latency).toBe("number");
    expect(typeof body.health.p99Latency).toBe("number");
  });

  it("GET /api/providers/:id returns 404 for unknown provider", async () => {
    const res = await app.inject({ method: "GET", url: "/api/providers/nonexistent" });
    expect(res.statusCode).toBe(404);
    const body = JSON.parse(res.payload);
    expect(body.error).toBeDefined();
    expect(body.error.code).toBe("NOT_FOUND");
  });

  it("POST /api/providers/:id/:action performs valid action", async () => {
    const res = await app.inject({ method: "POST", url: "/api/providers/openai/health-check" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.ok).toBe(true);
    expect(body.action).toBe("health-check");
    expect(body.provider).toBe("openai");
    expect(body.timestamp).toBeDefined();
  });

  it("POST /api/providers/:id/enable toggles provider", async () => {
    const res = await app.inject({ method: "POST", url: "/api/providers/openai/enable" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.ok).toBe(true);
    expect(body.action).toBe("enable");
  });

  it("POST /api/providers/:id/disable toggles provider", async () => {
    const res = await app.inject({ method: "POST", url: "/api/providers/openai/disable" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.action).toBe("disable");
  });

  it("POST /api/providers/:id/reset-circuit resets circuit breaker", async () => {
    const res = await app.inject({ method: "POST", url: "/api/providers/openai/reset-circuit" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.ok).toBe(true);
    expect(body.action).toBe("reset-circuit");
  });

  it("POST /api/providers/:id/clear-cache clears cache", async () => {
    const res = await app.inject({ method: "POST", url: "/api/providers/openai/clear-cache" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.ok).toBe(true);
    expect(body.action).toBe("clear-cache");
  });

  it("POST /api/providers/:id/drain drains provider", async () => {
    const res = await app.inject({ method: "POST", url: "/api/providers/openai/drain" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.action).toBe("drain");
  });

  it("POST /api/providers/:id/:action returns 400 for invalid action", async () => {
    const res = await app.inject({ method: "POST", url: "/api/providers/openai/destroy" });
    expect(res.statusCode).toBe(400);
    const body = JSON.parse(res.payload);
    expect(body.error.code).toBe("INVALID_ACTION");
    expect(body.error.message).toContain("Invalid action");
  });

  it("POST /api/providers/:id/:action returns 404 for unknown provider", async () => {
    const res = await app.inject({ method: "POST", url: "/api/providers/unknown/enable" });
    expect(res.statusCode).toBe(404);
  });
});

// ===========================================================================
// PHASE 2: Request Inspector
// ===========================================================================

describe("Request Inspector", () => {
  let app: TestApp["app"];

  beforeEach(async () => {
    ({ app } = await buildTestApp());
  });

  it("GET /api/requests returns paginated requests", async () => {
    const res = await app.inject({ method: "GET", url: "/api/requests" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(Array.isArray(body.requests)).toBe(true);
    expect(typeof body.total).toBe("number");
    expect(typeof body.page).toBe("number");
    expect(typeof body.limit).toBe("number");
    expect(typeof body.hasMore).toBe("boolean");
  });

  it("GET /api/requests supports pagination params", async () => {
    const res = await app.inject({ method: "GET", url: "/api/requests?page=1&limit=1" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.page).toBe(1);
    expect(body.limit).toBe(1);
    expect(body.requests.length).toBeLessThanOrEqual(1);
  });

  it("GET /api/requests/:id returns request detail", async () => {
    const res = await app.inject({ method: "GET", url: "/api/requests/req-1" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.requestId).toBe("req-1");
    expect(body.correlationId).toBeDefined();
    expect(body.traceId).toBeDefined();
  });

  it("GET /api/requests/:id returns 404 for unknown request", async () => {
    const res = await app.inject({ method: "GET", url: "/api/requests/nonexistent" });
    expect(res.statusCode).toBe(404);
    const body = JSON.parse(res.payload);
    expect(body.error.code).toBe("NOT_FOUND");
  });
});

// ===========================================================================
// PHASE 3: Advanced Metrics
// ===========================================================================

describe("Advanced Metrics", () => {
  let app: TestApp["app"];

  beforeEach(async () => {
    ({ app } = await buildTestApp());
  });

  it("GET /api/metrics/hourly returns 24 hourly entries", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/hourly" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(Array.isArray(body.hourly)).toBe(true);
    expect(body.hourly.length).toBe(24);
    expect(body.hourly[0].hour).toBeDefined();
    expect(typeof body.hourly[0].requests).toBe("number");
    expect(typeof body.hourly[0].errors).toBe("number");
    expect(typeof body.hourly[0].avgLatency).toBe("number");
  });

  it("GET /api/metrics/daily returns 30 daily entries", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/daily" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(Array.isArray(body.daily)).toBe(true);
    expect(body.daily.length).toBe(30);
    expect(body.daily[0].date).toBeDefined();
    expect(typeof body.daily[0].tokens).toBe("number");
    expect(typeof body.daily[0].cost).toBe("number");
  });

  it("GET /api/metrics/models returns model stats", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/models" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(Array.isArray(body.models)).toBe(true);
    expect(body.models.length).toBeGreaterThan(0);
    expect(body.models[0].name).toBeDefined();
    expect(body.models[0].provider).toBeDefined();
  });

  it("GET /api/metrics/trends returns trend data", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/trends" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(Array.isArray(body.trends)).toBe(true);
    expect(body.trends.length).toBe(24);
    expect(typeof body.trends[0].success).toBe("number");
    expect(typeof body.trends[0].failure).toBe("number");
    expect(typeof body.trends[0].retry).toBe("number");
    expect(typeof body.trends[0].circuitOpen).toBe("number");
  });

  it("GET /api/metrics/top returns models by default", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/top" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.category).toBe("models");
    expect(Array.isArray(body.items)).toBe(true);
    expect(body.items.length).toBeGreaterThan(0);
  });

  it("GET /api/metrics/top?category=keys returns keys", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/top?category=keys" });
    const body = JSON.parse(res.payload);
    expect(body.category).toBe("keys");
  });

  it("GET /api/metrics/top?category=tenants returns tenants", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/top?category=tenants" });
    const body = JSON.parse(res.payload);
    expect(body.category).toBe("tenants");
  });

  it("GET /api/metrics/top?category=users returns users", async () => {
    const res = await app.inject({ method: "GET", url: "/api/metrics/top?category=users" });
    const body = JSON.parse(res.payload);
    expect(body.category).toBe("users");
  });
});

// ===========================================================================
// PHASE 4: Audit Center
// ===========================================================================

describe("Audit Center", () => {
  let app: TestApp["app"];

  beforeEach(async () => {
    ({ app } = await buildTestApp());
  });

  it("GET /api/audit/search returns entries with pagination", async () => {
    const res = await app.inject({ method: "GET", url: "/api/audit/search" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(Array.isArray(body.entries)).toBe(true);
    expect(typeof body.total).toBe("number");
    expect(typeof body.hasMore).toBe("boolean");
  });

  it("GET /api/audit/search filters by action", async () => {
    const res = await app.inject({ method: "GET", url: "/api/audit/search?action=api_key" });
    const body = JSON.parse(res.payload);
    expect(body.entries.every((e: { action: string }) => e.action.includes("api_key"))).toBe(true);
  });

  it("GET /api/audit/search filters by result", async () => {
    const res = await app.inject({ method: "GET", url: "/api/audit/search?result=failure" });
    const body = JSON.parse(res.payload);
    expect(body.entries.every((e: { result: string }) => e.result === "failure")).toBe(true);
  });

  it("GET /api/audit/search filters by actor", async () => {
    const res = await app.inject({ method: "GET", url: "/api/audit/search?actor=admin" });
    const body = JSON.parse(res.payload);
    expect(body.entries.every((e: { actor: string }) => e.actor.includes("admin"))).toBe(true);
  });

  it("GET /api/audit/search supports text query", async () => {
    const res = await app.inject({ method: "GET", url: "/api/audit/search?q=admin" });
    const body = JSON.parse(res.payload);
    expect(body.entries.length).toBeGreaterThan(0);
  });

  it("GET /api/audit/search supports date range filtering", async () => {
    const res = await app.inject({ method: "GET", url: "/api/audit/search?from=2026-01-01&to=2026-12-31" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(Array.isArray(body.entries)).toBe(true);
  });

  it("GET /api/audit/export returns JSON by default", async () => {
    const res = await app.inject({ method: "GET", url: "/api/audit/export" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("application/json");
    expect(res.headers["content-disposition"]).toContain("audit-export.json");
  });

  it("GET /api/audit/export?format=csv returns CSV", async () => {
    const res = await app.inject({ method: "GET", url: "/api/audit/export?format=csv" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("text/csv");
    expect(res.headers["content-disposition"]).toContain("audit-export.csv");
    expect(res.payload).toContain("id,timestamp,action");
  });

  it("POST /api/audit/:id/acknowledge returns success", async () => {
    const res = await app.inject({ method: "POST", url: "/api/audit/1/acknowledge" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.ok).toBe(true);
    expect(body.id).toBe("1");
    expect(body.acknowledgedAt).toBeDefined();
  });

  it("POST /api/audit/:id/bookmark returns success", async () => {
    const res = await app.inject({ method: "POST", url: "/api/audit/1/bookmark" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.ok).toBe(true);
    expect(body.bookmarkedAt).toBeDefined();
  });
});

// ===========================================================================
// PHASE 5: API Key Management
// ===========================================================================

describe("API Key Management", () => {
  let app: TestApp["app"];
  let state: EnterpriseState;

  beforeEach(async () => {
    ({ app, state } = await buildTestApp());
  });

  it("POST /api/keys/:id/toggle enables a key", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/keys/key-1/toggle",
      payload: { enabled: true },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.ok).toBe(true);
    expect(body.enabled).toBe(true);
    expect(body.id).toBe("key-1");
  });

  it("POST /api/keys/:id/toggle disables a key", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/keys/key-1/toggle",
      payload: { enabled: false },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.enabled).toBe(false);
  });

  it("POST /api/keys/:id/toggle returns 200 for unknown key (idempotent)", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/keys/nonexistent/toggle",
      payload: { enabled: true },
    });
    expect(res.statusCode).toBe(200);
  });

  it("POST /api/keys/bulk/revoke revokes multiple keys", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/keys/bulk/revoke",
      payload: { ids: ["key-1", "key-2"] },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.ok).toBe(true);
    expect(body.total).toBe(2);
    expect(typeof body.succeeded).toBe("number");
    expect(typeof body.failed).toBe("number");
    expect(Array.isArray(body.results)).toBe(true);
  });

  it("POST /api/keys/bulk/revoke handles empty list", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/keys/bulk/revoke",
      payload: { ids: [] },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.total).toBe(0);
  });
});

// ===========================================================================
// PHASE 6: Configuration Management
// ===========================================================================

describe("Configuration Management", () => {
  let app: TestApp["app"];

  beforeEach(async () => {
    ({ app } = await buildTestApp());
  });

  it("GET /api/config/versions returns version history", async () => {
    const res = await app.inject({ method: "GET", url: "/api/config/versions" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(Array.isArray(body.versions)).toBe(true);
  });

  it("POST /api/config/validate validates valid config", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/config/validate",
      payload: { server: { port: 8080 }, providers: { openai: { type: "openai", enabled: true } } },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.valid).toBe(true);
    expect(body.errors.length).toBe(0);
    expect(body.timestamp).toBeDefined();
  });

  it("POST /api/config/validate catches missing server key", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/config/validate",
      payload: { providers: { openai: {} } },
    });
    const body = JSON.parse(res.payload);
    expect(body.valid).toBe(false);
    expect(body.errors.some((e: string) => e.includes("server"))).toBe(true);
  });

  it("POST /api/config/validate catches missing providers key", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/config/validate",
      payload: { server: { port: 8080 } },
    });
    const body = JSON.parse(res.payload);
    expect(body.valid).toBe(false);
    expect(body.errors.some((e: string) => e.includes("providers"))).toBe(true);
  });

  it("POST /api/config/validate returns 415 for non-object body", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/config/validate",
      payload: "not an object",
    });
    expect(res.statusCode).toBe(415);
  });

  it("POST /api/config/diff returns changes between configs", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/config/diff",
      payload: {
        from: { server: { port: 8080 } },
        to: { server: { port: 3000 } },
      },
    });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(Array.isArray(body.changes)).toBe(true);
    expect(typeof body.totalChanges).toBe("number");
  });

  it("POST /api/config/diff detects added keys", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/config/diff",
      payload: {
        from: { a: 1 },
        to: { a: 1, b: 2 },
      },
    });
    const body = JSON.parse(res.payload);
    const added = body.changes.find((c: { key: string }) => c.key === "b");
    expect(added).toBeDefined();
    expect(added.type).toBe("added");
  });

  it("POST /api/config/diff detects removed keys", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/config/diff",
      payload: {
        from: { a: 1, b: 2 },
        to: { a: 1 },
      },
    });
    const body = JSON.parse(res.payload);
    const removed = body.changes.find((c: { key: string }) => c.key === "b");
    expect(removed).toBeDefined();
    expect(removed.type).toBe("removed");
  });

  it("POST /api/config/diff returns 400 when from is missing", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/config/diff",
      payload: { to: { port: 3000 } },
    });
    expect(res.statusCode).toBe(400);
  });

  it("GET /api/config/export returns config as JSON download", async () => {
    const res = await app.inject({ method: "GET", url: "/api/config/export" });
    expect(res.statusCode).toBe(200);
    expect(res.headers["content-type"]).toContain("application/json");
    expect(res.headers["content-disposition"]).toContain("gateway.config.json");
    const body = JSON.parse(res.payload);
    expect(body.server).toBeDefined();
    expect(body.providers).toBeDefined();
  });
});

// ===========================================================================
// PHASE 8: Alert Center
// ===========================================================================

describe("Alert Center", () => {
  let app: TestApp["app"];
  let state: EnterpriseState;

  beforeEach(async () => {
    ({ app, state } = await buildTestApp());
  });

  it("GET /api/alerts/rules returns rules list", async () => {
    const res = await app.inject({ method: "GET", url: "/api/alerts/rules" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(Array.isArray(body.rules)).toBe(true);
    expect(body.rules.length).toBeGreaterThan(0);
    expect(body.rules[0].id).toBeDefined();
    expect(body.rules[0].name).toBeDefined();
    expect(body.rules[0].severity).toBeDefined();
  });

  it("POST /api/alerts/rules creates a new rule", async () => {
    const res = await app.inject({
      method: "POST",
      url: "/api/alerts/rules",
      payload: {
        name: "Test Rule",
        type: "high_error_rate",
        severity: "critical",
        threshold: 5,
      },
    });
    expect(res.statusCode).toBe(201);
    const body = JSON.parse(res.payload);
    expect(body.name).toBe("Test Rule");
    expect(body.severity).toBe("critical");
    expect(body.id).toMatch(/^rule-/);
    expect(body.enabled).toBe(true);
  });

  it("DELETE /api/alerts/rules/:id deletes a rule", async () => {
    // Create a rule first
    await app.inject({
      method: "POST",
      url: "/api/alerts/rules",
      payload: { name: "To Delete", type: "custom", severity: "info", threshold: 0 },
    });

    const list = JSON.parse((await app.inject({ method: "GET", url: "/api/alerts/rules" })).payload);
    const ruleId = list.rules[list.rules.length - 1].id;

    const res = await app.inject({ method: "DELETE", url: `/api/alerts/rules/${ruleId}` });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.ok).toBe(true);
  });

  it("DELETE /api/alerts/rules/:id returns 404 for unknown rule", async () => {
    const res = await app.inject({ method: "DELETE", url: "/api/alerts/rules/nonexistent" });
    expect(res.statusCode).toBe(404);
  });

  it("GET /api/alerts/history returns alert history", async () => {
    const res = await app.inject({ method: "GET", url: "/api/alerts/history" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(Array.isArray(body.alerts)).toBe(true);
    expect(typeof body.total).toBe("number");
  });

  it("GET /api/alerts/history filters by severity", async () => {
    const res = await app.inject({ method: "GET", url: "/api/alerts/history?severity=critical" });
    const body = JSON.parse(res.payload);
    expect(body.alerts.every((a: { severity: string }) => a.severity === "critical")).toBe(true);
  });

  it("POST /api/alerts/:id/acknowledge returns success", async () => {
    const res = await app.inject({ method: "POST", url: "/api/alerts/alert-1/acknowledge" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.ok).toBe(true);
    expect(body.acknowledgedAt).toBeDefined();
  });

  it("POST /api/alerts/:id/acknowledge returns 404 for unknown alert", async () => {
    const res = await app.inject({ method: "POST", url: "/api/alerts/nonexistent/acknowledge" });
    expect(res.statusCode).toBe(404);
  });

  it("POST /api/alerts/:id/suppress returns success", async () => {
    const res = await app.inject({ method: "POST", url: "/api/alerts/alert-1/suppress" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.ok).toBe(true);
    expect(body.message).toContain("suppressed");
  });
});

// ===========================================================================
// PHASE 7: Trace Explorer
// ===========================================================================

describe("Trace Explorer", () => {
  let app: TestApp["app"];

  beforeEach(async () => {
    ({ app } = await buildTestApp());
  });

  it("GET /api/traces returns traces with metadata", async () => {
    const res = await app.inject({ method: "GET", url: "/api/traces" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(Array.isArray(body.traces)).toBe(true);
    expect(body.total).toBe(50);
    expect(body.traces[0].traceId).toBeDefined();
    expect(body.traces[0].name).toBeDefined();
    expect(body.traces[0].status).toBeDefined();
    expect(body.traces[0].provider).toBeDefined();
    expect(body.traces[0].model).toBeDefined();
    expect(typeof body.traces[0].durationMs).toBe("number");
    expect(typeof body.traces[0].spanCount).toBe("number");
  });

  it("GET /api/traces supports pagination", async () => {
    const res = await app.inject({ method: "GET", url: "/api/traces?page=1&limit=5" });
    const body = JSON.parse(res.payload);
    expect(body.traces.length).toBeLessThanOrEqual(5);
    expect(body.page).toBe(1);
    expect(body.limit).toBe(5);
  });

  it("GET /api/traces/:id returns trace detail with spans", async () => {
    const res = await app.inject({ method: "GET", url: "/api/traces/trace-0001" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.traceId).toBe("trace-0001");
    expect(Array.isArray(body.spans)).toBe(true);
    expect(body.spans.length).toBeGreaterThan(0);
    expect(body.spans[0].spanId).toBeDefined();
    expect(body.spans[0].name).toBeDefined();
    expect(body.spans[0].kind).toBeDefined();
    expect(body.attributes).toBeDefined();
  });
});

// ===========================================================================
// PHASE 9: System Health
// ===========================================================================

describe("System Health", () => {
  let app: TestApp["app"];

  beforeEach(async () => {
    ({ app } = await buildTestApp());
  });

  it("GET /api/health/detailed returns full health data", async () => {
    const res = await app.inject({ method: "GET", url: "/api/health/detailed" });
    expect(res.statusCode).toBe(200);
    const body = JSON.parse(res.payload);
    expect(body.status).toBe("ok");
    expect(typeof body.version).toBe("string");
    expect(typeof body.uptime).toBe("number");
    expect(Array.isArray(body.subsystems)).toBe(true);
    // Route defines 11 subsystems: Gateway Server, Provider Registry, Event Bus,
    // Scheduler, Circuit Breakers, Retry Engine, Metrics (OTel), Configuration,
    // Memory, CPU, Runtime
    expect(body.subsystems.length).toBe(11);
    expect(body.memory).toBeDefined();
    expect(typeof body.memory.heapUsed).toBe("number");
    expect(typeof body.memory.heapTotal).toBe("number");
    expect(typeof body.memory.rss).toBe("number");
    expect(body.cpu).toBeDefined();
    expect(typeof body.cpu.loadAvg).toBe("number");
  });

  it("health includes all expected subsystems", async () => {
    const res = await app.inject({ method: "GET", url: "/api/health/detailed" });
    const body = JSON.parse(res.payload);
    const names = body.subsystems.map((s: { name: string }) => s.name);

    expect(names).toContain("Gateway Server");
    expect(names).toContain("Provider Registry");
    expect(names).toContain("Event Bus");
    expect(names).toContain("Scheduler");
    expect(names).toContain("Circuit Breakers");
    expect(names).toContain("Retry Engine");
    expect(names).toContain("Metrics (OTel)");
    expect(names).toContain("Configuration");
    expect(names).toContain("Memory");
    expect(names).toContain("CPU");
    expect(names).toContain("Runtime");
  });

  it("each subsystem has status and message", async () => {
    const res = await app.inject({ method: "GET", url: "/api/health/detailed" });
    const body = JSON.parse(res.payload);

    for (const sub of body.subsystems) {
      expect(typeof sub.name).toBe("string");
      expect(["healthy", "degraded", "unhealthy"]).toContain(sub.status);
      expect(typeof sub.message).toBe("string");
    }

    // Verify Memory message format: "X MB / Y MB heap"
    const memorySub = body.subsystems.find((s: { name: string }) => s.name === "Memory");
    expect(memorySub.message).toMatch(/\d+MB \/ \d+MB heap/);

    // Verify CPU message format: "Load average: X"
    const cpuSub = body.subsystems.find((s: { name: string }) => s.name === "CPU");
    expect(cpuSub.message).toMatch(/Load average: \d/);
  });
});
