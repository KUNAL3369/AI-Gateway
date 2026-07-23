/**
 * API Mock Fixtures for Playwright E2E Tests
 *
 * Intercepts all dashboard API calls and returns mock data.
 * Ensures tests run without a real backend.
 */

import type { Page, Route } from "@playwright/test";

// ---------------------------------------------------------------------------
// Mock data generators
// ---------------------------------------------------------------------------

function generateProvider(id: string, name: string) {
  return {
    id,
    name,
    type: id,
    enabled: true,
    baseUrl: `https://api.${id}.com`,
    health: {
      circuitState: "closed",
      totalRequests: 1250,
      errorRate: 0.02,
      avgLatencyMs: 250,
      p50Latency: 200,
      p95Latency: 450,
      p99Latency: 800,
    },
  };
}

function generateApiKey(id: string, name: string, scopes: string[]) {
  return {
    id,
    name,
    prefix: `sk-${id.slice(0, 8)}`,
    scopes,
    enabled: true,
    createdAt: new Date(Date.now() - 86400000 * 30).toISOString(),
    lastUsedAt: new Date(Date.now() - 3600000).toISOString(),
    expiresAt: new Date(Date.now() + 86400000 * 365).toISOString(),
  };
}

function generateAuditEntry(id: string) {
  return {
    id,
    timestamp: new Date(Date.now() - Number(id) * 60000).toISOString(),
    action: "api_key.create",
    resource: `key-${id}`,
    result: "success",
    actor: "admin",
    details: `Created API key ${id}`,
    metadata: {
      ip: "192.168.1.1",
      userAgent: "Mozilla/5.0",
    },
  };
}

function generateRequest(id: string) {
  return {
    requestId: `req-${id}`,
    correlationId: `corr-${id}`,
    traceId: `trace-${id}`,
    method: "POST",
    path: "/v1/chat/completions",
    provider: "openai",
    model: "gpt-4o",
    status: 200,
    latencyMs: Math.floor(Math.random() * 500) + 100,
    tokens: { input: 50, output: 200, total: 250 },
    timestamp: new Date(Date.now() - Number(id) * 60000).toISOString(),
  };
}

function generateAlertRule(id: string) {
  return {
    id: `rule-${id}`,
    name: `Rule ${id}`,
    type: "high_error_rate",
    severity: "warning",
    threshold: 5,
    windowMinutes: 5,
    enabled: true,
    createdAt: new Date(Date.now() - 86400000 * 10).toISOString(),
  };
}

function generateAlertEntry(id: string) {
  return {
    id: `alert-${id}`,
    ruleId: `rule-${id}`,
    ruleName: `Rule ${id}`,
    severity: id === "1" ? "critical" : "warning",
    message: `Alert ${id}: High error rate detected`,
    triggeredAt: new Date(Date.now() - Number(id) * 300000).toISOString(),
    acknowledged: id === "1",
    suppressed: false,
  };
}

function generateTrace(id: string) {
  return {
    traceId: `trace-${id.padStart(4, "0")}-abc-def-456`,
    name: "chat-completion",
    status: id === "2" ? "ERROR" : "OK",
    provider: "openai",
    model: "gpt-4o",
    durationMs: id === "2" ? 120 : 300 + Number(id) * 50,
    spanCount: 3,
    timestamp: new Date(Date.now() - Number(id) * 120000).toISOString(),
  };
}

// ---------------------------------------------------------------------------
// Mock response builders
// ---------------------------------------------------------------------------

const MOCK_RESPONSES: Record<string, () => unknown> = {
  // Providers
  "GET /api/providers/openai": () => generateProvider("openai", "OpenAI"),
  "GET /api/providers/anthropic": () => generateProvider("anthropic", "Anthropic"),
  "POST /api/providers/:id/:action": () => ({
    ok: true,
    action: "enable",
    provider: "openai",
    timestamp: new Date().toISOString(),
  }),

  // Requests
  "GET /api/requests": () => ({
    requests: Array.from({ length: 10 }, (_, i) => generateRequest(String(i))),
    total: 10,
    page: 1,
    limit: 20,
    hasMore: false,
  }),

  // Metrics
  "GET /api/metrics/summary": () => ({
    totalRequests: 1250,
    successRate: 0.98,
    avgLatencyMs: 250,
    totalTokens: 500000,
    estimatedCost: 12.5,
    activeRequests: 3,
    errorRate: 0.02,
    p50Latency: 200,
    p95Latency: 450,
    p99Latency: 800,
    throughput: 45,
    cacheHitRate: 0.35,
  }),

  "GET /api/metrics/hourly": () => ({
    hourly: Array.from({ length: 24 }, (_, i) => ({
      hour: `${String(i).padStart(2, "0")}:00`,
      requests: Math.floor(Math.random() * 100),
      errors: Math.floor(Math.random() * 5),
      avgLatency: Math.floor(Math.random() * 300) + 100,
    })),
  }),

  "GET /api/metrics/models": () => ({
    models: [
      { name: "gpt-4o", provider: "openai", requests: 500, tokens: 200000, cost: 8.0, avgLatency: 200, errorRate: 0.01 },
      { name: "claude-3.5-sonnet", provider: "anthropic", requests: 300, tokens: 150000, cost: 4.5, avgLatency: 280, errorRate: 0.02 },
      { name: "gpt-3.5-turbo", provider: "openai", requests: 450, tokens: 100000, cost: 0.05, avgLatency: 100, errorRate: 0.005 },
    ],
  }),

  // Audit
  "GET /api/audit/search": () => ({
    entries: Array.from({ length: 10 }, (_, i) => generateAuditEntry(String(i))),
    total: 10,
    page: 1,
    hasMore: false,
  }),

  // Config
  "GET /api/config": () => ({
    server: { host: "0.0.0.0", port: 8787 },
    providers: {
      openai: { type: "openai", baseUrl: "https://api.openai.com", enabled: true },
      anthropic: { type: "anthropic", baseUrl: "https://api.anthropic.com", enabled: true },
    },
    accounts: [],
    aliases: {},
    affinity: {},
  }),

  "GET /api/config/versions": () => ({
    versions: [
      { version: 3, timestamp: new Date(Date.now() - 3600000).toISOString(), author: "admin", summary: "Updated rate limits" },
      { version: 2, timestamp: new Date(Date.now() - 7200000).toISOString(), author: "admin", summary: "Added Anthropic" },
      { version: 1, timestamp: new Date(Date.now() - 86400000).toISOString(), author: "system", summary: "Initial config" },
    ],
  }),

  // API Keys
  "GET /api/keys": () => ({
    keys: [
      generateApiKey("key-1", "Production Key", ["admin", "developer"]),
      generateApiKey("key-2", "Staging Key", ["developer"]),
      generateApiKey("key-3", "CI/CD Key", ["read-only"]),
    ],
  }),

  // Health
  "GET /api/health/detailed": () => ({
    status: "ok",
    version: "1.0.0",
    uptime: 86400,
    subsystems: [
      { name: "Gateway Server", status: "healthy", message: "Listening on port 8787" },
      { name: "Provider Registry", status: "healthy", message: "2 providers registered" },
      { name: "Event Bus", status: "healthy", message: "Operational" },
      { name: "Circuit Breakers", status: "healthy", message: "0 open circuits" },
      { name: "Retry Engine", status: "healthy", message: "3 retries in last 24h" },
      { name: "Memory", status: "healthy", message: "Heap: 120MB / 256MB" },
      { name: "CPU", status: "healthy", message: "Load: 0.5" },
      { name: "Runtime", status: "healthy", message: "Node.js 20.x" },
    ],
    memory: { heapUsed: 120, heapTotal: 256, rss: 180 },
    cpu: { loadAvg: 0.5, cores: 4 },
  }),

  // Traces
  "GET /api/traces": () => ({
    traces: Array.from({ length: 5 }, (_, i) => generateTrace(String(i + 1))),
    total: 5,
    page: 1,
    limit: 20,
  }),

  // Alerts
  "GET /api/alerts/rules": () => ({
    rules: Array.from({ length: 3 }, (_, i) => generateAlertRule(String(i + 1))),
  }),

  "GET /api/alerts/history": () => ({
    alerts: Array.from({ length: 2 }, (_, i) => generateAlertEntry(String(i + 1))),
    total: 2,
  }),

  // Accounts
  "GET /api/accounts": () => ({
    accounts: [
      { id: "acc-1", name: "Production", provider: "openai", enabled: true, balance: 500 },
      { id: "acc-2", name: "Development", provider: "anthropic", enabled: true, balance: 200 },
    ],
  }),

  // Events (SSE)
  "GET /api/events/stream": () => ({
    event: "connected",
    data: { status: "ok" },
  }),
};

// ---------------------------------------------------------------------------
// Route interception helper
// ---------------------------------------------------------------------------

/** Match a request to a mock response by pattern */
function matchRoute(method: string, url: string): (() => unknown) | undefined {
  const pathname = new URL(url, "http://localhost").pathname;

  // Try exact match first
  const exactKey = `${method} ${pathname}`;
  if (MOCK_RESPONSES[exactKey]) return MOCK_RESPONSES[exactKey];

  // Try pattern matches
  if (method === "POST" && pathname.match(/\/api\/providers\/[^/]+\/[^/]+/)) {
    return MOCK_RESPONSES["POST /api/providers/:id/:action"];
  }

  // Default: return empty success
  return () => ({ ok: true });
}

// ---------------------------------------------------------------------------
// Setup function
// ---------------------------------------------------------------------------

/** Intercept all API routes and return mock data */
export async function setupApiMocks(page: Page): Promise<void> {
  await page.route("**/api/**", async (route: Route) => {
    const url = route.request().url();
    const method = route.request().method();

    const handler = matchRoute(method, url);
    if (handler) {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify(handler()),
      });
    } else {
      // For non-matched routes, pass through
      await route.continue();
    }
  });
}

/** Mock authentication so protected routes work */
export async function mockAuth(page: Page): Promise<void> {
  // Set auth token in localStorage
  await page.addInitScript(() => {
    localStorage.setItem("auth-token", "mock-jwt-token");
    localStorage.setItem("isAuthenticated", "true");
  });
}
