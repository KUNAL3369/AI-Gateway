/**
 * Advanced Routing — type definitions for fallback chains, load balancing,
 * multi-dimensional scoring, and adaptive routing.
 */

import type { AccountReadModel } from "../account-manager/read-models.js";

// ===========================================================================
// Existing types (fallback chains, load balancing)
// ===========================================================================

/**
 * A single entry in a fallback chain — priority-ordered provider+model pairs.
 */
export interface FallbackEntry {
  readonly providerId: string;
  readonly model: string;
  readonly weight: number;
}

/**
 * A fallback chain defines the ordered list of provider+model pairs
 * to try when the primary route fails.
 */
export interface FallbackChain {
  readonly id: string;
  readonly name: string;
  readonly entries: readonly FallbackEntry[];
}

/**
 * Result of load balancing across accounts within a fallback tier.
 */
export interface LoadBalancerResult {
  readonly accountId: string;
  readonly score: number;
  readonly reasons: readonly string[];
}

/**
 * Score assigned by the adaptive routing scorer to a provider.
 */
export interface AdaptiveScore {
  readonly providerId: string;
  readonly latencyScore: number;
  readonly successRateScore: number;
  readonly healthScore: number;
  readonly compositeScore: number;
}

/**
 * Configuration for advanced routing.
 */
export interface RoutingConfig {
  readonly fallbackChains: readonly FallbackChain[];
  readonly adaptive: AdaptiveRoutingConfig;
  readonly loadBalancing: LoadBalancingConfig;
}

/**
 * Configuration for adaptive routing.
 */
export interface AdaptiveRoutingConfig {
  readonly enabled: boolean;
  /** Weight given to latency in composite score (0-1). */
  readonly latencyWeight: number;
  /** Weight given to success rate in composite score (0-1). */
  readonly successRateWeight: number;
  /** Weight given to health status in composite score (0-1). */
  readonly healthWeight: number;
  /** Window for computing latency averages (ms). */
  readonly windowMs: number;
}

/**
 * Configuration for load balancing.
 */
export interface LoadBalancingConfig {
  /** Strategy for load balancing. */
  readonly strategy: "weighted" | "round_robin" | "least_used";
}

/**
 * Default adaptive routing configuration.
 */
export const DEFAULT_ADAPTIVE_CONFIG: Readonly<AdaptiveRoutingConfig> = {
  enabled: true,
  latencyWeight: 0.3,
  successRateWeight: 0.4,
  healthWeight: 0.3,
  windowMs: 300_000
} as const;

/**
 * Default load balancing configuration.
 */
export const DEFAULT_LOAD_BALANCING_CONFIG: Readonly<LoadBalancingConfig> = {
  strategy: "weighted"
} as const;

/**
 * Default routing configuration.
 */
export const DEFAULT_ROUTING_CONFIG: Readonly<RoutingConfig> = {
  fallbackChains: [],
  adaptive: DEFAULT_ADAPTIVE_CONFIG,
  loadBalancing: DEFAULT_LOAD_BALANCING_CONFIG
} as const;

// ===========================================================================
// Multi-dimensional Routing Types (new)
// ===========================================================================

// ---------------------------------------------------------------------------
// Routing Context
// ---------------------------------------------------------------------------

/**
 * Request-level context passed to every scoring dimension.
 * Carries everything a dimension might need to compute its score.
 */
export interface RoutingContext {
  readonly requestId: string;
  readonly model: string;
  readonly capabilities?: readonly string[];
  readonly userId?: string;
  readonly projectId?: string;
  readonly previousAccountIds?: readonly string[];
}

// ---------------------------------------------------------------------------
// Dimension Scoring
// ---------------------------------------------------------------------------

/**
 * Result from a single scoring dimension for one account.
 */
export interface DimensionScore {
  /** Dimension name, e.g. "latency", "cost", "health" */
  readonly dimension: string;
  /** Raw score 0–100 from the dimension evaluator */
  readonly score: number;
  /** Config weight for this dimension (0–1) */
  readonly weight: number;
  /** score × weight — contribution to the total */
  readonly weightedScore: number;
  /** Human-readable explanation of this score */
  readonly explanation: string;
}

/**
 * Scored result for a single account across all dimensions.
 */
export interface ScoredAccount {
  readonly accountId: string;
  /** Sum of weightedScore across all dimensions */
  readonly totalScore: number;
  /** Sum of all dimension weights — used for normalization */
  readonly maxPossibleScore: number;
  /** Per-dimension breakdown */
  readonly dimensions: readonly DimensionScore[];
  /** Whether this account is eligible for selection */
  readonly eligible: boolean;
  /** If not eligible, why */
  readonly ineligibilityReason?: string;
}

// ---------------------------------------------------------------------------
// Routing Decision (for explainability + analytics)
// ---------------------------------------------------------------------------

/**
 * A complete routing decision, recorded for explanation and analytics.
 */
export interface RoutingDecision {
  readonly requestId: string;
  readonly timestamp: string;
  readonly model: string;
  readonly selectedAccount: string;
  readonly scoredAccounts: readonly ScoredAccount[];
  readonly totalScore: number;
  /** Full multi-line explanation of why this account was chosen */
  readonly explanation: string;
  /** Filled in retroactively when the request completes */
  readonly successful: boolean | undefined;
  /** Filled in retroactively when the request completes */
  readonly latencyMs: number | undefined;
}

// ---------------------------------------------------------------------------
// Dimension Configuration
// ---------------------------------------------------------------------------

export interface RoutingDimensionsConfig {
  readonly latency?: DimensionConfig;
  readonly cost?: DimensionConfig;
  readonly health?: DimensionConfig;
  readonly quota?: DimensionConfig;
  readonly capability?: DimensionConfig;
  readonly weight?: DimensionConfig;
  readonly sticky?: DimensionConfig;
  readonly adaptive?: DimensionConfig;
}

export interface DimensionConfig {
  readonly enabled: boolean;
  /** Contribution weight 0–1. Higher = more influence on total score. */
  readonly weight: number;
  /** Optional dimension-specific overrides */
  readonly options?: Readonly<Record<string, unknown>>;
}

// ---------------------------------------------------------------------------
// Scoring Dimension Interface
// ---------------------------------------------------------------------------

/**
 * A single dimension that evaluates an account's suitability.
 *
 * Each dimension produces a raw score (0–100) and an explanation.
 * The engine applies the configured weight. 100 = best, 0 = worst.
 */
export interface ScoringDimension {
  readonly name: string;

  /**
   * Score a single account within the given routing context.
   *
   * @param account - the account to evaluate
   * @param context - request-level routing context
   * @returns raw score 0–100 and a human-readable explanation
   */
  score(
    account: AccountReadModel,
    context: RoutingContext
  ): DimensionScoreResult;
}

export interface DimensionScoreResult {
  readonly score: number;
  readonly explanation: string;
}

// ---------------------------------------------------------------------------
// Default Configuration
// ---------------------------------------------------------------------------

export const DEFAULT_ROUTING_DIMENSIONS_CONFIG: RoutingDimensionsConfig = {
  health: { enabled: true, weight: 0.25 },
  capability: { enabled: true, weight: 0.20 },
  latency: { enabled: true, weight: 0.15 },
  quota: { enabled: true, weight: 0.15 },
  weight: { enabled: true, weight: 0.10 },
  cost: { enabled: false, weight: 0.05 },
  sticky: { enabled: false, weight: 0.05 },
  adaptive: { enabled: false, weight: 0.05 }
};
