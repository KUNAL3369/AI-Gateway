/**
 * Multi-Dimensional Routing Engine.
 *
 * Core engine that orchestrates scoring across all dimensions and
 * produces ranked, explained routing decisions.
 *
 * The SmartRouterStrategy implements the existing SchedulingStrategy
 * interface so it plugs directly into the existing Scheduler pipeline
 * without any changes to the scheduler or its callers.
 */

import type { AccountReadModel } from "../account-manager/read-models.js";
import type { SchedulingStrategy } from "../scheduler/strategy.js";
import type { SelectionResult } from "../scheduler/types.js";

import type {
  RoutingContext,
  RoutingDimensionsConfig,
  DimensionConfig,
  ScoringDimension,
  DimensionScore,
  ScoredAccount,
  RoutingDecision
} from "./types.js";
import { DEFAULT_ROUTING_DIMENSIONS_CONFIG } from "./types.js";

import { ExplanationBuilder } from "./explanation.js";
import { RoutingAnalytics } from "./analytics.js";

import { LatencyTracker, LatencyDimension } from "./dimensions/latency.js";
import { CostDimension } from "./dimensions/cost.js";
import { HealthDimension } from "./dimensions/health.js";
import { QuotaTracker, QuotaDimension } from "./dimensions/quota.js";
import { CapabilityDimension } from "./dimensions/capability.js";
import { WeightDimension } from "./dimensions/weight.js";
import { StickinessTracker, StickyDimension } from "./dimensions/sticky.js";
import { AdaptiveTracker, AdaptiveDimension } from "./dimensions/adaptive.js";

// ---------------------------------------------------------------------------
// Scoring Engine
// ---------------------------------------------------------------------------

export interface ScoringEngineOptions {
  /**
   * Dimension configurations with weights.
   * Defaults to DEFAULT_ROUTING_DIMENSIONS_CONFIG.
   */
  readonly config?: RoutingDimensionsConfig;

  /**
   * Pre-configured scoring dimension instances.
   * The engine enables/disables them based on config.
   */
  readonly dimensions?: readonly ScoringDimension[];

  /**
   * Optional analytics tracker for recording decisions.
   */
  readonly analytics?: RoutingAnalytics | undefined;
}

/**
 * Multi-dimensional scoring engine.
 *
 * Orchestrates all scoring dimensions, computes composite scores,
 * and produces ranked ScoredAccount results with full explainability.
 */
export class ScoringEngine {
  private readonly config: RoutingDimensionsConfig;
  private readonly dimensions: readonly ScoringDimension[];
  private readonly analytics: RoutingAnalytics | undefined;

  public constructor(options: ScoringEngineOptions) {
    this.config = options.config ?? DEFAULT_ROUTING_DIMENSIONS_CONFIG;
    this.dimensions = options.dimensions ?? [];
    this.analytics = options.analytics;
  }

  /**
   * Score all candidates against the given routing context.
   *
   * @param candidates - eligible accounts to evaluate
   * @param context - request-level routing context
   * @returns scored accounts sorted by total score (highest first)
   */
  public score(
    candidates: readonly AccountReadModel[],
    context: RoutingContext
  ): readonly ScoredAccount[] {
    const scoredAccounts: ScoredAccount[] = [];

    for (const account of candidates) {
      const dimensions: DimensionScore[] = [];
      let maxPossibleScore = 0;

      for (const dimension of this.dimensions) {
        const dimConfig = this.getDimensionConfig(dimension.name);
        if (dimConfig === undefined || !dimConfig.enabled) continue;

        maxPossibleScore += dimConfig.weight * 100;

        const result = dimension.score(account, context);
        const weightedScore = (result.score / 100) * (dimConfig.weight * 100);

        dimensions.push({
          dimension: dimension.name,
          score: result.score,
          weight: dimConfig.weight,
          weightedScore: Math.round(weightedScore * 100) / 100,
          explanation: result.explanation
        });
      }

      const totalScore = dimensions.reduce((s, d) => s + d.weightedScore, 0);

      scoredAccounts.push({
        accountId: account.id,
        totalScore: Math.round(totalScore * 100) / 100,
        maxPossibleScore,
        dimensions,
        eligible: true
      });
    }

    // Sort by total score descending
    scoredAccounts.sort((a, b) => b.totalScore - a.totalScore);

    return scoredAccounts;
  }

  /**
   * Get the configuration for a named dimension.
   */
  private getDimensionConfig(name: string): DimensionConfig | undefined {
    const key = name as keyof RoutingDimensionsConfig;
    return this.config[key];
  }
}

// ---------------------------------------------------------------------------
// SmartRouterStrategy
// ---------------------------------------------------------------------------

export interface SmartRouterStrategyOptions {
  /**
   * The scoring engine with configured dimensions.
   */
  readonly engine: ScoringEngine;

  /**
   * Optional analytics instance for recording decisions.
   */
  readonly analytics?: RoutingAnalytics | undefined;

  /**
   * Account capabilities map (passed through from scheduler config).
   */
  readonly accountCapabilities?: Readonly<Record<string, readonly string[]>>;
}

/**
 * Smart Router Scheduling Strategy.
 *
 * Implements the existing SchedulingStrategy interface, so it can be
 * used anywhere the existing strategies are used — simply pass it to
 * the Scheduler constructor.
 *
 * Instead of a single selection policy (priority, round-robin, etc.),
 * the SmartRouterStrategy scores ALL eligible candidates across ALL
 * active dimensions and selects the highest-scoring account.
 */
export class SmartRouterStrategy implements SchedulingStrategy {
  public readonly name = "smart_router";

  private readonly engine: ScoringEngine;
  private readonly analytics: RoutingAnalytics | undefined;
  private readonly accountCapabilities: Readonly<Record<string, readonly string[]>>;

  public constructor(options: SmartRouterStrategyOptions) {
    this.engine = options.engine;
    this.analytics = options.analytics;
    this.accountCapabilities = options.accountCapabilities ?? {};
  }

  public select(
    candidates: readonly AccountReadModel[],
    requiredCapabilities?: readonly string[]
  ): SelectionResult {
    // Build routing context from the candidates and capabilities
    const context: RoutingContext = requiredCapabilities !== undefined && requiredCapabilities.length > 0
      ? { requestId: "", model: "", capabilities: requiredCapabilities }
      : { requestId: "", model: "" };

    // Run all candidates through the scoring engine
    const scoredAccounts = this.engine.score(candidates, context);

    // Filter to eligible and pick the top scorer
    const eligible = scoredAccounts.filter((sa) => sa.eligible);

    if (eligible.length === 0) {
      return {
        account: "",
        strategy: this.name,
        score: 0,
        reason: "No eligible account after multi-dimensional scoring",
        metadata: {
          totalCandidates: candidates.length,
          scoredCount: scoredAccounts.length,
          topScore: scoredAccounts.length > 0 ? scoredAccounts[0]?.totalScore : 0,
          topAccount: scoredAccounts.length > 0 ? scoredAccounts[0]?.accountId : ""
        }
      };
    }

    // Pick the highest-scoring eligible account
    const top = eligible[0]!;

    // Build the routing decision for explainability
    const explanation = ExplanationBuilder.explain({
      requestId: "",
      timestamp: new Date().toISOString(),
      model: "",
      selectedAccount: top.accountId,
      scoredAccounts,
      totalScore: top.totalScore,
      explanation: "",
      successful: undefined,
      latencyMs: undefined
    });

    const decision: RoutingDecision = {
      requestId: "",
      timestamp: new Date().toISOString(),
      model: "",
      selectedAccount: top.accountId,
      scoredAccounts,
      totalScore: top.totalScore,
      explanation,
      successful: undefined,
      latencyMs: undefined
    };

    // Record to analytics if configured
    if (this.analytics !== undefined) {
      this.analytics.record(decision);
    }

    return {
      account: top.accountId,
      strategy: this.name,
      score: Math.round(top.totalScore),
      reason: ExplanationBuilder.summarize(decision),
      metadata: {
        totalScore: top.totalScore,
        dimensionCount: top.dimensions.length,
        dimensionScores: Object.fromEntries(
          top.dimensions.map((d) => [d.dimension, { score: d.score, weighted: d.weightedScore, explanation: d.explanation }])
        ),
        totalCandidates: candidates.length,
        eligibleCount: eligible.length
      }
    };
  }
}

// ---------------------------------------------------------------------------
// High-level convenience: build a fully configured SmartRouterStrategy
// ---------------------------------------------------------------------------

export interface BuildSmartRouterOptions {
  readonly config?: RoutingDimensionsConfig;
  readonly analytics?: RoutingAnalytics | undefined;
  readonly accountCapabilities?: Readonly<Record<string, readonly string[]>>;
  readonly latencyTracker?: LatencyTracker;
  readonly quotaTracker?: QuotaTracker;
  readonly stickinessTracker?: StickinessTracker;
  readonly adaptiveTracker?: AdaptiveTracker;
}

/**
 * Build a fully configured SmartRouterStrategy from scratch.
 *
 * Creates the scoring engine with all 8 dimensions (each with its
 * default configuration). Dimensions are enabled/disabled and weighted
 * according to the provided config (or defaults).
 *
 * Trackers can be provided for stateful dimensions; otherwise new
 * instances are created automatically.
 */
export function buildSmartRouter(
  options?: BuildSmartRouterOptions
): SmartRouterStrategy {
  const config = options?.config ?? DEFAULT_ROUTING_DIMENSIONS_CONFIG;
  const dimensions: ScoringDimension[] = [];

  // ── Latency ──
  if (config.latency?.enabled ?? true) {
    const tracker = options?.latencyTracker ?? new LatencyTracker();
    dimensions.push(
      new LatencyDimension({
        latencyTracker: tracker,
        targetLatencyMs: (config.latency?.options?.targetMs as number | undefined) ?? 500,
        maxLatencyMs: (config.latency?.options?.maxMs as number | undefined) ?? 10_000
      })
    );
  }

  // ── Cost ──
  if (config.cost?.enabled ?? false) {
    const costMap = config.cost?.options?.costMap as Record<string, number> | undefined;
    dimensions.push(new CostDimension(
      costMap !== undefined
        ? { costMap, idealCost: (config.cost?.options?.idealCost as number | undefined) ?? 0.5, maxCost: (config.cost?.options?.maxCost as number | undefined) ?? 10.0 }
        : { idealCost: (config.cost?.options?.idealCost as number | undefined) ?? 0.5, maxCost: (config.cost?.options?.maxCost as number | undefined) ?? 10.0 }
    ));
  }

  // ── Health ──
  if (config.health?.enabled ?? true) {
    dimensions.push(
      new HealthDimension({
        failureThreshold: (config.health?.options?.failureThreshold as number | undefined) ?? 5,
        minSuccessRate: (config.health?.options?.minSuccessRate as number | undefined) ?? 0.9
      })
    );
  }

  // ── Quota ──
  if (config.quota?.enabled ?? true) {
    const tracker = options?.quotaTracker ?? new QuotaTracker();
    dimensions.push(
      new QuotaDimension({
        quotaTracker: tracker,
        warningThreshold: (config.quota?.options?.warningThreshold as number | undefined) ?? 0.7
      })
    );
  }

  // ── Capability ──
  if (config.capability?.enabled ?? true) {
    dimensions.push(
      new CapabilityDimension({
        accountCapabilities: options?.accountCapabilities ?? {},
        strict: (config.capability?.options?.strict as boolean | undefined) ?? true
      })
    );
  }

  // ── Weight ──
  if (config.weight?.enabled ?? true) {
    dimensions.push(new WeightDimension());
  }

  // ── Sticky ──
  if (config.sticky?.enabled ?? false) {
    const tracker = options?.stickinessTracker ?? new StickinessTracker();
    dimensions.push(
      new StickyDimension({
        stickinessTracker: tracker,
        stickinessBoost: (config.sticky?.options?.boost as number | undefined) ?? 30
      })
    );
  }

  // ── Adaptive ──
  if (config.adaptive?.enabled ?? false) {
    const tracker = options?.adaptiveTracker ?? new AdaptiveTracker();
    dimensions.push(
      new AdaptiveDimension({
        adaptiveTracker: tracker,
        minDataPoints: (config.adaptive?.options?.minDataPoints as number | undefined) ?? 5,
        learningRate: (config.adaptive?.options?.learningRate as number | undefined) ?? 0.3
      })
    );
  }

  const engine = new ScoringEngine({
    config,
    dimensions
  });

  return new SmartRouterStrategy({
    engine,
    analytics: options?.analytics,
    ...(options?.accountCapabilities !== undefined ? { accountCapabilities: options.accountCapabilities } : {})
  });
}
