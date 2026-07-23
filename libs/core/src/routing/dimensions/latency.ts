/**
 * Latency scoring dimension.
 *
 * Evaluates accounts based on historical request latency.
 * Uses recent latency samples to compute a percentile-based score.
 * Accounts with lower p95 latency receive higher scores.
 */

import type { AccountReadModel } from "../../account-manager/read-models.js";
import type { ScoringDimension, DimensionScoreResult, RoutingContext } from "../types.js";

// ---------------------------------------------------------------------------
// Latency Tracker
// ---------------------------------------------------------------------------

/**
 * In-memory latency tracker that stores recent samples per account.
 *
 * Used by the latency dimension to compute percentile-based scores.
 */
export class LatencyTracker {
  /** Max samples to retain per account. Keeps memory bounded. */
  private static readonly MAX_SAMPLES = 100;

  private readonly samples = new Map<string, number[]>();

  /**
   * Record a latency observation for an account.
   */
  public record(accountId: string, latencyMs: number): void {
    let bucket = this.samples.get(accountId);
    if (bucket === undefined) {
      bucket = [];
      this.samples.set(accountId, bucket);
    }

    bucket.push(latencyMs);

    // Trim to max samples — discard oldest first
    if (bucket.length > LatencyTracker.MAX_SAMPLES) {
      bucket.splice(0, bucket.length - LatencyTracker.MAX_SAMPLES);
    }
  }

  /**
   * Get the p50 (median) latency for an account.
   * Returns undefined when no samples exist.
   */
  public getP50(accountId: string): number | undefined {
    const bucket = this.samples.get(accountId);
    if (bucket === undefined || bucket.length === 0) return undefined;
    return computePercentile(bucket, 50);
  }

  /**
   * Get the p95 latency for an account.
   * Returns undefined when no samples exist.
   */
  public getP95(accountId: string): number | undefined {
    const bucket = this.samples.get(accountId);
    if (bucket === undefined || bucket.length === 0) return undefined;
    return computePercentile(bucket, 95);
  }

  /**
   * Get the mean latency for an account.
   * Returns undefined when no samples exist.
   */
  public getMean(accountId: string): number | undefined {
    const bucket = this.samples.get(accountId);
    if (bucket === undefined || bucket.length === 0) return undefined;
    return bucket.reduce((sum, v) => sum + v, 0) / bucket.length;
  }

  /**
   * Get the count of samples for an account.
   */
  public sampleCount(accountId: string): number {
    const bucket = this.samples.get(accountId);
    return bucket?.length ?? 0;
  }

  /**
   * Clear all stored samples (for testing or reset).
   */
  public clear(): void {
    this.samples.clear();
  }

  /**
   * Clear samples for a single account.
   */
  public clearAccount(accountId: string): void {
    this.samples.delete(accountId);
  }
}

// ---------------------------------------------------------------------------
// Percentile computation
// ---------------------------------------------------------------------------

function computePercentile(values: readonly number[], p: number): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  const clampedIdx = Math.max(0, Math.min(idx, sorted.length - 1));
  return sorted[clampedIdx]!;
}

// ---------------------------------------------------------------------------
// Latency Dimension
// ---------------------------------------------------------------------------

export interface LatencyDimensionOptions {
  readonly latencyTracker: LatencyTracker;
  /** Target p95 latency in ms — accounts at or below this score 100. */
  readonly targetLatencyMs?: number;
  /** Maximum tolerable latency in ms — accounts at or above this score 0. */
  readonly maxLatencyMs?: number;
}

/**
 * Latency-aware routing dimension.
 *
 * Scores accounts based on historical p95 latency. Accounts with no
 * latency data receive a neutral score (50) so they're not penalised
 * on first use.
 */
export class LatencyDimension implements ScoringDimension {
  public readonly name = "latency";

  private readonly tracker: LatencyTracker;
  private readonly targetMs: number;
  private readonly maxMs: number;

  public constructor(options: LatencyDimensionOptions) {
    this.tracker = options.latencyTracker;
    this.targetMs = options.targetLatencyMs ?? 500;
    this.maxMs = options.maxLatencyMs ?? 10_000;
  }

  public score(
    account: AccountReadModel,
    _context: RoutingContext
  ): DimensionScoreResult {
    const p95 = this.tracker.getP95(account.id);
    const count = this.tracker.sampleCount(account.id);

    if (p95 === undefined || count < 3) {
      // Insufficient data — neutral score
      return {
        score: 50,
        explanation: `Insufficient latency data (${count} samples), assigned neutral score of 50`
      };
    }

    // Linear interpolation: targetMs → 100, maxMs → 0
    if (p95 <= this.targetMs) {
      return {
        score: 100,
        explanation: `p95 latency ${p95.toFixed(0)}ms is within target (≤${this.targetMs}ms)`
      };
    }

    if (p95 >= this.maxMs) {
      return {
        score: 0,
        explanation: `p95 latency ${p95.toFixed(0)}ms exceeds maximum (≥${this.maxMs}ms)`
      };
    }

    const raw = 100 - ((p95 - this.targetMs) / (this.maxMs - this.targetMs)) * 100;
    const score = clamp(raw, 0, 100);

    return {
      score,
      explanation: `p95 latency ${p95.toFixed(0)}ms (target ${this.targetMs}ms, max ${this.maxMs}ms) → score ${score.toFixed(0)}`
    };
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
