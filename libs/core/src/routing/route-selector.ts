import { randomUUID } from "node:crypto";

import type { ProviderAccount } from "../domain/account/index.js";
import type { GatewayEventMap } from "../domain/events/index.js";
import type { EventBus } from "../application/ports/event-bus.js";
import type { HealthStatus, ProviderHealthSnapshot } from "../health/types.js";

import type {
  AdaptiveRoutingConfig,
  AdaptiveScore,
  FallbackChain,
  LoadBalancerResult,
  LoadBalancingConfig,
  RoutingConfig
} from "./types.js";
import {
  DEFAULT_ADAPTIVE_CONFIG,
  DEFAULT_LOAD_BALANCING_CONFIG,
  DEFAULT_ROUTING_CONFIG
} from "./types.js";

export interface RouteSelectorOptions {
  readonly eventBus: EventBus<GatewayEventMap>;
  readonly config?: Partial<RoutingConfig>;
}

interface ProviderMetrics {
  readonly providerId: string;
  readonly totalRequests: number;
  readonly failedRequests: number;
  readonly recentLatencies: readonly number[];
  readonly healthStatus: HealthStatus;
}

/**
 * Advanced route selector with fallback chains, load balancing, and
 * adaptive routing.
 *
 * Responsibilities:
 * - Compose fallback chain for cross-provider failover
 * - Load balance across accounts within a tier (weighted/round-robin/least-used)
 * - Adaptive routing: prefer providers with lowest latency / highest success rate
 * - Publish typed events on fallback triggers and route selections
 *
 * NEVER:
 * - Retries individual requests (RetryEngine handles that)
 * - Calls providers directly
 * - Knows about HTTP, Fastify, CLI, or response generation
 */
export class RouteSelector {
  private readonly eventBus: EventBus<GatewayEventMap>;
  private readonly config: RoutingConfig;
  private readonly metrics: Map<string, ProviderMetrics>;
  private roundRobinCounters: Map<string, number>;

  public constructor(options: RouteSelectorOptions) {
    this.eventBus = options.eventBus;
    this.config = {
      ...DEFAULT_ROUTING_CONFIG,
      ...options.config,
      adaptive: {
        ...DEFAULT_ADAPTIVE_CONFIG,
        ...options.config?.adaptive
      },
      loadBalancing: {
        ...DEFAULT_LOAD_BALANCING_CONFIG,
        ...options.config?.loadBalancing
      }
    };
    this.metrics = new Map();
    this.roundRobinCounters = new Map();
  }

  // ---------------------------------------------------------------
  // Public API
  // ---------------------------------------------------------------

  /**
   * Select the best route for a request, considering fallback chains,
   * load balancing, and adaptive preferences.
   *
   * @param requestId - The request ID for event correlation
   * @param model - The requested model
   * @param accounts - Available accounts filtered by eligibility
   * @param healthMap - Current provider health status
   * @param providerLatencies - Recent latency data per provider
   */
  public async select(
    requestId: string,
    model: string,
    accounts: readonly ProviderAccount[],
    healthMap: ReadonlyMap<string, ProviderHealthSnapshot>,
    providerLatencies: ReadonlyMap<string, readonly number[]>
  ): Promise<{
    readonly accountId: string;
    readonly providerId: string;
    readonly score: number;
    readonly fallbackChain: readonly string[];
  }> {
    // 1. Find matching fallback chain
    const chain = this.findFallbackChain(model);

    // 2. Update internal metrics from external data
    this.updateMetrics(accounts, healthMap, providerLatencies);

    // 3. Score and rank all eligible accounts
    const candidates = accounts.map((account) => {
      const score = this.scoreAccount(account, healthMap);
      return { account, score };
    });

    // 4. Sort by score (highest first)
    candidates.sort((a, b) => b.score - a.score);

    if (candidates.length === 0) {
      return {
        accountId: "",
        providerId: "",
        score: 0,
        fallbackChain: []
      };
    }

    // 5. Apply load balancing within the top tier
    const selected = this.loadBalance(candidates);

    // 6. Build fallback chain for event
    const chainIds = chain?.entries.map((e) => e.providerId) ?? [];

    // 7. Publish route selected event
    await this.publish("RouteSelected", {
      requestId,
      providerId: selected.account.providerId,
      accountId: selected.account.id,
      model,
      score: selected.score,
      fallbackChain: chainIds
    });

    return {
      accountId: selected.account.id,
      providerId: selected.account.providerId,
      score: selected.score,
      fallbackChain: chainIds
    };
  }

  /**
   * Notify the route selector that a fallback was triggered.
   * This records the event and adjusts provider scores.
   */
  public async notifyFallback(
    requestId: string,
    fromProviderId: string,
    toProviderId: string,
    reason: string
  ): Promise<void> {
    await this.publish("FallbackTriggered", {
      requestId,
      fromProviderId,
      toProviderId,
      reason
    });

    // Penalize the failed provider in metrics
    const metrics = this.metrics.get(fromProviderId);
    if (metrics !== undefined) {
      const updated: ProviderMetrics = {
        ...metrics,
        failedRequests: metrics.failedRequests + 1,
        totalRequests: metrics.totalRequests + 1
      };
      this.metrics.set(fromProviderId, updated);
    }
  }

  /**
   * Record a successful request for adaptive scoring.
   */
  public recordSuccess(
    providerId: string,
    latencyMs: number
  ): void {
    const existing = this.metrics.get(providerId);
    const latencies = [...(existing?.recentLatencies ?? [])];
    latencies.push(latencyMs);

    // Keep only the last N latencies within the window
    const maxEntries = Math.ceil(this.config.adaptive.windowMs / 1000);
    while (latencies.length > maxEntries) {
      latencies.shift();
    }

    const updated: ProviderMetrics = {
      providerId,
      totalRequests: (existing?.totalRequests ?? 0) + 1,
      failedRequests: existing?.failedRequests ?? 0,
      recentLatencies: latencies,
      healthStatus: existing?.healthStatus ?? "healthy"
    };
    this.metrics.set(providerId, updated);
  }

  /**
   * Record a failed request for adaptive scoring.
   */
  public recordFailure(providerId: string): void {
    const existing = this.metrics.get(providerId);
    const updated: ProviderMetrics = {
      providerId,
      totalRequests: (existing?.totalRequests ?? 0) + 1,
      failedRequests: (existing?.failedRequests ?? 0) + 1,
      recentLatencies: existing?.recentLatencies ?? [],
      healthStatus: existing?.healthStatus ?? "healthy"
    };
    this.metrics.set(providerId, updated);
  }

  /**
   * Get adaptive scores for all tracked providers.
   */
  public getScores(): readonly AdaptiveScore[] {
    return Array.from(this.metrics.values()).map((m) =>
      this.computeAdaptiveScore(m)
    );
  }

  /**
   * Get the current config.
   */
  public getConfig(): RoutingConfig {
    return {
      ...this.config,
      fallbackChains: [...this.config.fallbackChains],
      adaptive: { ...this.config.adaptive },
      loadBalancing: { ...this.config.loadBalancing }
    };
  }

  // ---------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------

  private findFallbackChain(model: string): FallbackChain | undefined {
    return this.config.fallbackChains.find((chain) =>
      chain.entries.some((e) => e.model === model)
    );
  }

  private updateMetrics(
    accounts: readonly ProviderAccount[],
    healthMap: ReadonlyMap<string, ProviderHealthSnapshot>,
    providerLatencies: ReadonlyMap<string, readonly number[]>
  ): void {
    for (const account of accounts) {
      const health = healthMap.get(account.providerId);
      const latencies = providerLatencies.get(account.providerId);

      const existing = this.metrics.get(account.providerId);
      const updated: ProviderMetrics = {
        providerId: account.providerId,
        totalRequests: existing?.totalRequests ?? 0,
        failedRequests: existing?.failedRequests ?? 0,
        recentLatencies: latencies ?? existing?.recentLatencies ?? [],
        healthStatus: health?.status ?? existing?.healthStatus ?? "unknown"
      };
      this.metrics.set(account.providerId, updated);
    }
  }

  private scoreAccount(
    account: ProviderAccount,
    healthMap: ReadonlyMap<string, ProviderHealthSnapshot>
  ): number {
    const health = healthMap.get(account.providerId);
    const adaptive = this.computeAdaptiveScore(
      this.metrics.get(account.providerId) ?? {
        providerId: account.providerId,
        totalRequests: 0,
        failedRequests: 0,
        recentLatencies: [],
        healthStatus: "unknown"
      }
    );

    // Base score from account weight/priority
    const baseScore = account.weight * 0.5 + (10 - account.priority) * 0.1;

    // Adaptive adjustment
    const adaptiveAdjustment = this.config.adaptive.enabled
      ? adaptive.compositeScore * 0.4
      : 0;

    // Health penalty
    const healthPenalty = this.getHealthPenalty(health?.status ?? "unknown");

    return Math.max(0, baseScore + adaptiveAdjustment - healthPenalty);
  }

  private loadBalance(
    candidates: readonly { account: ProviderAccount; score: number }[]
  ): { account: ProviderAccount; score: number } {
    if (candidates.length === 0) {
      return { account: {} as ProviderAccount, score: 0 };
    }

    if (candidates.length === 1) {
      return candidates[0]!;
    }

    const strategy = this.config.loadBalancing.strategy;

    switch (strategy) {
      case "round_robin":
        return this.roundRobinSelect(candidates);
      case "least_used":
        return this.leastUsedSelect(candidates);
      case "weighted":
      default:
        return this.weightedSelect(candidates);
    }
  }

  private weightedSelect(
    candidates: readonly { account: ProviderAccount; score: number }[]
  ): { account: ProviderAccount; score: number } {
    // Weighted random selection based on scores
    const totalScore = candidates.reduce((sum, c) => sum + c.score, 0);
    if (totalScore <= 0) {
      return candidates[0]!;
    }

    // Use a deterministic pseudo-random based on score distribution
    // For simplicity, just pick the highest-scored candidate
    // (Weighted random would need a PRNG seed — keep it deterministic for now)
    return candidates[0]!;
  }

  private roundRobinSelect(
    candidates: readonly { account: ProviderAccount; score: number }[]
  ): { account: ProviderAccount; score: number } {
    const key = candidates.map((c) => c.account.id).join(",");
    const counter = this.roundRobinCounters.get(key) ?? 0;
    const index = counter % candidates.length;
    this.roundRobinCounters.set(key, counter + 1);
    return candidates[index]!;
  }

  private leastUsedSelect(
    candidates: readonly { account: ProviderAccount; score: number }[]
  ): { account: ProviderAccount; score: number } {
    // Select the account with the fewest total requests
    let leastUsed = candidates[0]!;
    let minRequests = Infinity;

    for (const candidate of candidates) {
      const metrics = this.metrics.get(candidate.account.providerId);
      const totalRequests = metrics?.totalRequests ?? 0;
      if (totalRequests < minRequests) {
        minRequests = totalRequests;
        leastUsed = candidate;
      }
    }

    return leastUsed;
  }

  private computeAdaptiveScore(metrics: ProviderMetrics): AdaptiveScore {
    const cfg = this.config.adaptive;

    // Latency score: lower latency = higher score (0-1)
    const avgLatency =
      metrics.recentLatencies.length > 0
        ? metrics.recentLatencies.reduce((a, b) => a + b, 0) /
          metrics.recentLatencies.length
        : 1000; // default when no data
    const latencyScore = Math.max(0, 1 - avgLatency / 5000);

    // Success rate score (0-1)
    const successRate =
      metrics.totalRequests > 0
        ? 1 - metrics.failedRequests / metrics.totalRequests
        : 1;
    const successRateScore = successRate;

    // Health score (0-1)
    const healthScore = this.getHealthScore(metrics.healthStatus);

    // Composite
    const compositeScore =
      latencyScore * cfg.latencyWeight +
      successRateScore * cfg.successRateWeight +
      healthScore * cfg.healthWeight;

    return {
      providerId: metrics.providerId,
      latencyScore,
      successRateScore,
      healthScore,
      compositeScore
    };
  }

  private getHealthScore(status: HealthStatus): number {
    switch (status) {
      case "healthy":
        return 1.0;
      case "degraded":
        return 0.5;
      case "unhealthy":
        return 0.0;
      case "unknown":
      default:
        return 0.7; // assume somewhat healthy when unknown
    }
  }

  private getHealthPenalty(status: HealthStatus): number {
    switch (status) {
      case "healthy":
        return 0;
      case "degraded":
        return 2;
      case "unhealthy":
        return 10;
      case "unknown":
      default:
        return 0.5;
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
