/**
 * Test factories — deterministic data generators for integration tests.
 *
 * Every factory returns a plain object literal (immutable).
 * Seed values are predictable for snapshot testing.
 */

// ---------------------------------------------------------------------------
// Gateway config
// ---------------------------------------------------------------------------

export interface GatewayServerConfig {
  readonly host: string;
  readonly port: number;
}

export interface ProviderConfig {
  readonly type: string;
  readonly enabled: boolean;
  readonly baseUrl: string;
}

export interface AccountConfig {
  readonly id: string;
  readonly providerId: string;
  readonly enabled: boolean;
}

export interface GatewayConfig {
  readonly server: GatewayServerConfig;
  readonly providers: Record<string, ProviderConfig>;
  readonly accounts: AccountConfig[];
  readonly aliases: Record<string, string>;
  readonly affinity: Record<string, unknown>;
  readonly retry?: { readonly maxAttempts: number; readonly backoffMultiplier: number };
  readonly circuitBreaker?: { readonly failureThreshold: number; readonly resetTimeoutMs: number };
}

let configCounter = 0;

export function createGatewayConfig(overrides: Partial<GatewayConfig> = {}): GatewayConfig {
  configCounter++;
  return {
    server: { host: "127.0.0.1", port: 0 },
    providers: {
      openai: { type: "openai", enabled: true, baseUrl: "https://api.openai.com" },
      anthropic: { type: "anthropic", enabled: true, baseUrl: "https://api.anthropic.com" },
      google: { type: "google", enabled: false, baseUrl: "https://generativelanguage.googleapis.com" },
    },
    accounts: [
      { id: `acc-openai-${configCounter}`, providerId: "openai", enabled: true },
      { id: `acc-anthropic-${configCounter}`, providerId: "anthropic", enabled: true },
      { id: `acc-google-${configCounter}`, providerId: "google", enabled: false },
    ],
    aliases: { "gpt": "openai/gpt-4", "claude": "anthropic/claude-3-opus" },
    affinity: {},
    retry: { maxAttempts: 3, backoffMultiplier: 2 },
    circuitBreaker: { failureThreshold: 5, resetTimeoutMs: 60000 },
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Audit entries
// ---------------------------------------------------------------------------

export interface AuditLogEntry {
  readonly id: string;
  readonly timestamp: string;
  readonly action: string;
  readonly actor: string;
  readonly resource: string;
  readonly result: "success" | "failure" | "info";
  readonly details?: string;
}

let auditCounter = 0;

export function createAuditEntry(overrides: Partial<AuditLogEntry> = {}): AuditLogEntry {
  auditCounter++;
  return {
    id: `audit-${auditCounter}`,
    timestamp: new Date().toISOString(),
    action: "api_key.create",
    actor: "admin",
    resource: `key-${auditCounter}`,
    result: "success",
    details: `Created key ${auditCounter}`,
    ...overrides,
  };
}

export function createAuditEntries(count: number): AuditLogEntry[] {
  return Array.from({ length: count }, (_, i) =>
    createAuditEntry({
      id: `audit-${i + 1}`,
      action: i % 3 === 0 ? "api_key.create" : i % 3 === 1 ? "auth.login" : "config.update",
      actor: i % 2 === 0 ? "admin" : "user1",
      result: i % 5 === 0 ? "failure" : "success",
    })
  );
}

// ---------------------------------------------------------------------------
// API keys
// ---------------------------------------------------------------------------

export interface StoredApiKey {
  readonly id: string;
  readonly name: string;
  readonly keyHash: string;
  readonly keyPreview: string;
  readonly scopes: readonly string[];
  readonly createdAt: string;
  readonly lastUsedAt?: string;
  readonly enabled: boolean;
}

let apiKeyCounter = 0;

export function createApiKey(overrides: Partial<StoredApiKey> = {}): StoredApiKey {
  apiKeyCounter++;
  return {
    id: `key-${apiKeyCounter}`,
    name: `Test Key ${apiKeyCounter}`,
    keyHash: `hash-${apiKeyCounter}`,
    keyPreview: `sk-test${"x".repeat(apiKeyCounter)}...${apiKeyCounter}`,
    scopes: ["admin"],
    createdAt: "2026-07-01T00:00:00Z",
    enabled: true,
    ...overrides,
  };
}

export function createApiKeys(count: number): StoredApiKey[] {
  return Array.from({ length: count }, (_, i) =>
    createApiKey({
      id: `key-${i + 1}`,
      name: `Key ${i + 1}`,
      scopes: i % 2 === 0 ? ["admin"] : ["developer"],
      enabled: i % 3 !== 0,
    })
  );
}

// ---------------------------------------------------------------------------
// Provider health records
// ---------------------------------------------------------------------------

export interface ProviderHealthRecord {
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

export function createProviderHealth(overrides: Partial<ProviderHealthRecord> = {}): ProviderHealthRecord {
  return {
    lastSuccessAt: new Date().toISOString(),
    lastFailureAt: undefined,
    consecutiveFailures: 0,
    consecutiveSuccesses: 42,
    totalRequests: 1000,
    totalErrors: 23,
    totalLatencyMs: 150000,
    p50Latency: 120,
    p95Latency: 350,
    p99Latency: 800,
    recentLatencies: [100, 120, 150, 200, 350, 800],
    circuitState: "closed",
    retryCount: 5,
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Alert rules and history
// ---------------------------------------------------------------------------

export interface AlertRule {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly severity: "critical" | "warning" | "info";
  readonly enabled: boolean;
  readonly condition: string;
  readonly threshold: number;
}

export interface AlertEntry {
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

let alertCounter = 0;

export function createAlertRule(overrides: Partial<AlertRule> = {}): AlertRule {
  alertCounter++;
  return {
    id: `rule-${alertCounter}`,
    name: `Alert Rule ${alertCounter}`,
    type: "high_error_rate",
    severity: "critical",
    enabled: true,
    condition: `error_rate > ${alertCounter * 5}`,
    threshold: alertCounter * 5,
    ...overrides,
  };
}

export function createAlertEntry(overrides: Partial<AlertEntry> = {}): AlertEntry {
  alertCounter++;
  return {
    id: `alert-${alertCounter}`,
    ruleId: `rule-${alertCounter}`,
    ruleName: `Alert Rule ${alertCounter}`,
    severity: "critical",
    message: `Alert triggered: threshold exceeded`,
    timestamp: new Date().toISOString(),
    acknowledged: false,
    suppressed: false,
    source: "gateway",
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Config versions
// ---------------------------------------------------------------------------

export interface ConfigVersion {
  readonly id: string;
  readonly timestamp: string;
  readonly snapshot: Record<string, unknown>;
  readonly description: string;
  readonly appliedBy: string;
}

let versionCounter = 0;

export function createConfigVersion(overrides: Partial<ConfigVersion> = {}): ConfigVersion {
  versionCounter++;
  return {
    id: `v-${versionCounter}`,
    timestamp: new Date().toISOString(),
    snapshot: { server: { port: 8080 }, providers: { openai: { enabled: true } } },
    description: `Config version ${versionCounter}`,
    appliedBy: "admin",
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Request records
// ---------------------------------------------------------------------------

export interface RecentRequest {
  readonly requestId: string;
  readonly timestamp: string;
  readonly method: string;
  readonly path: string;
  readonly model: string;
  readonly provider: string;
  readonly status: number;
  readonly latencyMs: number;
}

let requestCounter = 0;

export function createRecentRequest(overrides: Partial<RecentRequest> = {}): RecentRequest {
  requestCounter++;
  return {
    requestId: `req-${requestCounter}`,
    timestamp: new Date().toISOString(),
    method: "POST",
    path: "/v1/chat/completions",
    model: "gpt-4",
    provider: "openai",
    status: 200,
    latencyMs: Math.floor(Math.random() * 500) + 100,
    ...overrides,
  };
}
