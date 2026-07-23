// ---------------------------------------------------------------------------
// Health Check — type definitions for provider health monitoring
// ---------------------------------------------------------------------------

/**
 * Health status of a provider.
 */
export type HealthStatus = "healthy" | "degraded" | "unhealthy" | "unknown";

/**
 * Strategy used to perform a health check.
 */
export type HealthCheckStrategy = "ping" | "model_list" | "http_head";

/**
 * Configuration for provider health checking.
 */
export interface HealthCheckConfig {
  /** How often to check provider health (ms). */
  readonly intervalMs: number;
  /** Timeout for individual health checks (ms). */
  readonly timeoutMs: number;
  /** Number of consecutive failures before marking unhealthy. */
  readonly failureThreshold: number;
  /** Number of consecutive successes before marking healthy. */
  readonly recoveryThreshold: number;
  /** Strategy to use for health checks. */
  readonly strategy: HealthCheckStrategy;
}

/**
 * Default health check configuration.
 */
export const DEFAULT_HEALTH_CHECK_CONFIG: Readonly<HealthCheckConfig> = {
  intervalMs: 60_000,
  timeoutMs: 10_000,
  failureThreshold: 3,
  recoveryThreshold: 2,
  strategy: "model_list"
} as const;

/**
 * Snapshot of a provider's health state at a point in time.
 */
export interface ProviderHealthSnapshot {
  readonly providerId: string;
  readonly status: HealthStatus;
  readonly lastCheckedAt: Date | undefined;
  readonly lastHealthyAt: Date | undefined;
  readonly consecutiveFailures: number;
  readonly consecutiveSuccesses: number;
  readonly latencyMs: number | undefined;
  readonly error: string | undefined;
}

/**
 * Result of a single health check execution.
 */
export interface HealthCheckResult {
  readonly providerId: string;
  readonly healthy: boolean;
  readonly latencyMs: number;
  readonly error: string | undefined;
  readonly checkedAt: Date;
}
