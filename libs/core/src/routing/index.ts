/**
 * Routing Module Barrel
 *
 * Exports the complete multi-dimensional routing engine including:
 * - ScoringEngine for computing composite routing scores
 * - SmartRouterStrategy (implements SchedulingStrategy)
 * - All 8 scoring dimensions
 * - Explanation builder
 * - Routing analytics
 * - Shared trackers (LatencyTracker, QuotaTracker, etc.)
 * - Existing route selector and types
 */

// Existing exports
export { RouteSelector } from "./route-selector.js";
export type { RouteSelectorOptions } from "./route-selector.js";
export type {
  AdaptiveRoutingConfig,
  AdaptiveScore,
  FallbackChain,
  FallbackEntry,
  LoadBalancerResult,
  LoadBalancingConfig,
  RoutingConfig
} from "./types.js";
export {
  DEFAULT_ADAPTIVE_CONFIG,
  DEFAULT_LOAD_BALANCING_CONFIG,
  DEFAULT_ROUTING_CONFIG
} from "./types.js";

// New multi-dimensional routing exports
export { ScoringEngine, SmartRouterStrategy, buildSmartRouter } from "./engine.js";
export type {
  ScoringEngineOptions,
  SmartRouterStrategyOptions,
  BuildSmartRouterOptions
} from "./engine.js";

export { ExplanationBuilder } from "./explanation.js";
export { RoutingAnalytics } from "./analytics.js";
export type { RoutingAnalyticsOptions, RoutingAnalyticsSummary } from "./analytics.js";

// New types
export type {
  RoutingContext,
  DimensionScore,
  ScoredAccount,
  RoutingDecision,
  RoutingDimensionsConfig,
  DimensionConfig,
  ScoringDimension,
  DimensionScoreResult
} from "./types.js";
export { DEFAULT_ROUTING_DIMENSIONS_CONFIG } from "./types.js";

// Dimension exports
export { LatencyDimension, LatencyTracker } from "./dimensions/latency.js";
export type { LatencyDimensionOptions } from "./dimensions/latency.js";

export { CostDimension } from "./dimensions/cost.js";
export type { CostDimensionOptions } from "./dimensions/cost.js";

export { HealthDimension } from "./dimensions/health.js";
export type { HealthDimensionOptions } from "./dimensions/health.js";

export { QuotaDimension, QuotaTracker } from "./dimensions/quota.js";
export type { QuotaDimensionOptions, QuotaState } from "./dimensions/quota.js";

export { CapabilityDimension } from "./dimensions/capability.js";
export type { CapabilityDimensionOptions } from "./dimensions/capability.js";

export { WeightDimension } from "./dimensions/weight.js";
export type { WeightDimensionOptions } from "./dimensions/weight.js";

export { StickyDimension, StickinessTracker } from "./dimensions/sticky.js";
export type { StickyDimensionOptions } from "./dimensions/sticky.js";

export { AdaptiveDimension, AdaptiveTracker } from "./dimensions/adaptive.js";
export type { AdaptiveDimensionOptions } from "./dimensions/adaptive.js";
