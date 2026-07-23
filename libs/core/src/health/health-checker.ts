import { randomUUID } from "node:crypto";

import type { GatewayEventMap } from "../domain/events/index.js";
import type { EventBus } from "../application/ports/event-bus.js";
import type { ProviderPlugin } from "../application/ports/provider-plugin.js";
import type { RequestContext } from "../application/request-context.js";

import type {
  HealthCheckConfig,
  HealthCheckResult,
  HealthStatus,
  ProviderHealthSnapshot
} from "./types.js";
import { DEFAULT_HEALTH_CHECK_CONFIG } from "./types.js";

export interface ProviderHealthCheckerOptions {
  readonly getProvider: (providerId: string) => ProviderPlugin | undefined;
  readonly eventBus: EventBus<GatewayEventMap>;
  readonly config?: Partial<HealthCheckConfig>;
}

interface ProviderHealthEntry {
  readonly providerId: string;
  status: HealthStatus;
  lastCheckedAt: Date | undefined;
  lastHealthyAt: Date | undefined;
  consecutiveFailures: number;
  consecutiveSuccesses: number;
  latencyMs: number | undefined;
  error: string | undefined;
}

/**
 * Monitors provider health by running periodic checks.
 *
 * Responsibilities:
 * - Run configurable health check interval per provider
 * - Update health status based on check results
 * - Publish typed events on health status changes
 * - Provide immutable snapshots for consumers
 *
 * NEVER:
 * - Retries requests or calls providers for business logic
 * - Knows about HTTP, Fastify, CLI, or response generation
 */
export class ProviderHealthChecker {
  private readonly getProvider: (providerId: string) => ProviderPlugin | undefined;
  private readonly eventBus: EventBus<GatewayEventMap>;
  private readonly config: HealthCheckConfig;
  private readonly providers: Map<string, ProviderHealthEntry>;
  private readonly timers: Map<string, ReturnType<typeof setInterval>>;

  public constructor(options: ProviderHealthCheckerOptions) {
    this.getProvider = options.getProvider;
    this.eventBus = options.eventBus;
    this.config = {
      ...DEFAULT_HEALTH_CHECK_CONFIG,
      ...options.config
    };
    this.providers = new Map();
    this.timers = new Map();
  }

  // ---------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------

  /**
   * Start monitoring a specific provider.
   */
  public startMonitoring(providerId: string): void {
    if (this.timers.has(providerId)) {
      return;
    }

    this.getOrCreate(providerId);

    const timer = setInterval(async () => {
      await this.runCheck(providerId);
    }, this.config.intervalMs);

    this.timers.set(providerId, timer);

    // Run an immediate first check
    void this.runCheck(providerId);
  }

  /**
   * Stop monitoring a specific provider.
   */
  public stopMonitoring(providerId: string): void {
    const timer = this.timers.get(providerId);
    if (timer !== undefined) {
      clearInterval(timer);
      this.timers.delete(providerId);
    }
  }

  /**
   * Stop all monitoring.
   */
  public stopAll(): void {
    for (const timer of this.timers.values()) {
      clearInterval(timer);
    }
    this.timers.clear();
  }

  /**
   * Run an immediate health check for a provider.
   * Returns the result of the check.
   */
  public async checkNow(providerId: string): Promise<HealthCheckResult> {
    return this.runCheck(providerId);
  }

  /**
   * Get an immutable snapshot of a provider's health.
   */
  public getHealth(providerId: string): ProviderHealthSnapshot {
    const entry = this.providers.get(providerId);
    if (entry === undefined) {
      return {
        providerId,
        status: "unknown",
        lastCheckedAt: undefined,
        lastHealthyAt: undefined,
        consecutiveFailures: 0,
        consecutiveSuccesses: 0,
        latencyMs: undefined,
        error: undefined
      };
    }

    return {
      providerId: entry.providerId,
      status: entry.status,
      lastCheckedAt: entry.lastCheckedAt,
      lastHealthyAt: entry.lastHealthyAt,
      consecutiveFailures: entry.consecutiveFailures,
      consecutiveSuccesses: entry.consecutiveSuccesses,
      latencyMs: entry.latencyMs,
      error: entry.error
    };
  }

  /**
   * Get health snapshots for all monitored providers.
   */
  public getAllHealth(): readonly ProviderHealthSnapshot[] {
    return Array.from(this.providers.values()).map((entry) => ({
      providerId: entry.providerId,
      status: entry.status,
      lastCheckedAt: entry.lastCheckedAt,
      lastHealthyAt: entry.lastHealthyAt,
      consecutiveFailures: entry.consecutiveFailures,
      consecutiveSuccesses: entry.consecutiveSuccesses,
      latencyMs: entry.latencyMs,
      error: entry.error
    }));
  }

  /**
   * Get the current config.
   */
  public getConfig(): HealthCheckConfig {
    return { ...this.config };
  }

  // ---------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------

  private getOrCreate(providerId: string): ProviderHealthEntry {
    let entry = this.providers.get(providerId);
    if (entry === undefined) {
      entry = {
        providerId,
        status: "unknown",
        lastCheckedAt: undefined,
        lastHealthyAt: undefined,
        consecutiveFailures: 0,
        consecutiveSuccesses: 0,
        latencyMs: undefined,
        error: undefined
      };
      this.providers.set(providerId, entry);
    }
    return entry;
  }

  private async runCheck(providerId: string): Promise<HealthCheckResult> {
    const entry = this.getOrCreate(providerId);
    const plugin = this.getProvider(providerId);

    const startMs = Date.now();
    let healthy = false;
    let error: string | undefined;

    if (plugin === undefined) {
      error = `Provider "${providerId}" not registered`;
      healthy = false;
    } else {
      try {
        const context = createMinimalContext();
        const result = await this.executeStrategy(plugin, context);
        healthy = result.healthy;
        error = result.error;
      } catch (err: unknown) {
        healthy = false;
        error = err instanceof Error ? err.message : String(err);
      }
    }

    const latencyMs = Date.now() - startMs;
    const checkedAt = new Date();

    const previousStatus = entry.status;

    // Update consecutive counters
    if (healthy) {
      entry.consecutiveFailures = 0;
      entry.consecutiveSuccesses += 1;
      entry.lastHealthyAt = checkedAt;
    } else {
      entry.consecutiveSuccesses = 0;
      entry.consecutiveFailures += 1;
    }

    entry.lastCheckedAt = checkedAt;
    entry.latencyMs = latencyMs;
    entry.error = error;

    // Determine new status
    const newStatus = this.computeStatus(entry);
    entry.status = newStatus;

    // Emit event on status change
    if (previousStatus !== newStatus) {
      await this.publish("ProviderHealthChanged", {
        providerId,
        previousStatus,
        currentStatus: newStatus,
        latencyMs,
        error
      });
    }

    return {
      providerId,
      healthy,
      latencyMs,
      error,
      checkedAt
    };
  }

  private computeStatus(entry: ProviderHealthEntry): HealthStatus {
    // Unhealthy: consecutive failures hit the threshold
    if (
      entry.consecutiveFailures >= this.config.failureThreshold
    ) {
      return "unhealthy";
    }

    // Already unhealthy — need recoveryThreshold consecutive successes to heal
    if (entry.status === "unhealthy" || entry.status === "degraded") {
      if (entry.consecutiveSuccesses >= this.config.recoveryThreshold) {
        return "healthy";
      }
      return "degraded";
    }

    // Healthy when no failures
    if (entry.consecutiveFailures > 0) {
      return "degraded";
    }

    return "healthy";
  }

  private async executeStrategy(
    plugin: ProviderPlugin,
    context: RequestContext
  ): Promise<{ healthy: boolean; error: string | undefined }> {
    try {
      // Use model_list strategy (most reliable for detecting real connectivity)
      const models = await plugin.listModels(context);
      if (Array.isArray(models) && models.length > 0) {
        return { healthy: true, error: undefined };
      }
      return { healthy: false, error: "No models returned" };
    } catch (err: unknown) {
      return {
        healthy: false,
        error: err instanceof Error ? err.message : String(err)
      };
    }
  }

  private async publish<TName extends keyof GatewayEventMap & string>(
    name: TName,
    payload: GatewayEventMap[TName]["payload"]
  ): Promise<void> {
    await this.eventBus.publish({
      id: randomUUID(),
      name,
      occurredAt: new Date(),
      payload
    } as GatewayEventMap[TName]);
  }
}

function createMinimalContext(): RequestContext {
  return {
    requestId: "health-check",
    timestamp: new Date().toISOString(),
    stream: false,
    attempt: 1,
    metadata: {},
    abortSignal: new AbortController().signal,
    trace: { entries: [] }
  } as RequestContext;
}
