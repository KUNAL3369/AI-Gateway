export interface AIGatewayClientOptions {
  readonly baseUrl: string;
  readonly apiKey?: string;
  readonly timeout?: number;
  readonly maxRetries?: number;
}

export interface ChatMessage {
  readonly role: "system" | "user" | "assistant";
  readonly content: string;
}

export interface ChatCompleteRequest {
  readonly model: string;
  readonly messages: readonly ChatMessage[];
  readonly maxTokens?: number;
  readonly temperature?: number;
  readonly stream?: boolean;
}

export interface ChatChoice {
  readonly index: number;
  readonly message: ChatMessage;
  readonly finishReason: string | null;
}

export interface Usage {
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly totalTokens: number;
}

export interface ChatCompleteResponse {
  readonly id: string;
  readonly object: string;
  readonly created: number;
  readonly model: string;
  readonly choices: readonly ChatChoice[];
  readonly usage: Usage;
}

export interface EmbeddingRequest {
  readonly model: string;
  readonly input: string | readonly string[];
}

export interface EmbeddingData {
  readonly object: string;
  readonly embedding: readonly number[];
  readonly index: number;
}

export interface EmbeddingResponse {
  readonly object: string;
  readonly data: readonly EmbeddingData[];
  readonly model: string;
  readonly usage: Usage;
}

export interface ModelInfo {
  readonly id: string;
  readonly object: string;
  readonly createdBy: string;
  readonly ownedBy: string;
}

export interface ModelListResponse {
  readonly object: string;
  readonly data: readonly ModelInfo[];
}

export interface StreamChunk {
  readonly id: string;
  readonly object: string;
  readonly created: number;
  readonly model: string;
  readonly choices: readonly StreamChoice[];
}

export interface StreamChoice {
  readonly index: number;
  readonly delta: Partial<ChatMessage>;
  readonly finishReason: string | null;
}

export interface GatewayError {
  readonly status: number;
  readonly message: string;
  readonly code?: string;
}

// ---------------------------------------------------------------------------
// Management API Types
// ---------------------------------------------------------------------------

export interface ApiResponse<T = unknown> {
  readonly ok: boolean;
  readonly value?: T;
  readonly error?: string;
}

// Providers
export interface ProviderInfo {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly enabled: boolean;
  readonly baseUrl?: string;
  readonly models?: readonly string[];
}

export interface ProviderListResponse {
  readonly providers: readonly ProviderInfo[];
  readonly total: number;
}

// Accounts
export interface AccountInfo {
  readonly id: string;
  readonly providerId: string;
  readonly enabled: boolean;
  readonly status?: string;
}

export interface AccountListResponse {
  readonly accounts: readonly AccountInfo[];
  readonly total: number;
}

// API Keys
export interface ApiKeyInfo {
  readonly id: string;
  readonly name: string;
  readonly keyType: string;
  readonly enabled: boolean;
  readonly createdAt?: string;
}

export interface ApiKeyListResponse {
  readonly keys: readonly ApiKeyInfo[];
  readonly total: number;
}

export interface ApiKeyCreateResponse {
  readonly id: string;
  readonly key: string;
}

// Metrics
export interface GatewayMetrics {
  readonly requests?: {
    readonly total: number;
    readonly success: number;
    readonly errors: number;
  };
  readonly latency?: {
    readonly p50: number;
    readonly p95: number;
    readonly p99: number;
    readonly avg: number;
  };
  readonly providers?: Record<string, ProviderMetrics>;
  readonly cache?: {
    readonly hits: number;
    readonly misses: number;
  };
}

export interface ProviderMetrics {
  readonly requests: number;
  readonly avgLatency: number;
  readonly errorRate: number;
}

// Health
export interface HealthStatus {
  readonly healthy: boolean;
  readonly version?: string;
  readonly uptime?: string;
  readonly plugins?: readonly PluginHealthInfo[];
}

export interface PluginHealthInfo {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly state: string;
  readonly healthy: boolean;
}

// Plugins
export interface PluginInfo {
  readonly id: string;
  readonly name: string;
  readonly type: string;
  readonly version: string;
  readonly state: string;
  readonly uptime?: number;
  readonly lastError?: string;
}

export interface PluginListResponse {
  readonly plugins: readonly PluginInfo[];
  readonly total: number;
  readonly sdkVersion: string;
}

// Tenants
export interface TenantInfo {
  readonly id: string;
  readonly name: string;
  readonly enabled: boolean;
  readonly providers?: readonly string[];
  readonly rateLimit?: string;
}

export interface TenantListResponse {
  readonly tenants: readonly TenantInfo[];
  readonly total: number;
}

// Audit
export interface AuditEntry {
  readonly timestamp: string;
  readonly type: string;
  readonly actor: string;
  readonly action: string;
  readonly resource: string;
  readonly result: string;
}

export interface AuditListResponse {
  readonly entries: readonly AuditEntry[];
  readonly total: number;
}

// Config
export interface GatewayConfig {
  readonly providers?: Record<string, unknown>;
  readonly accounts?: readonly AccountInfo[];
  readonly aliases?: Record<string, unknown>;
  readonly [key: string]: unknown;
}
