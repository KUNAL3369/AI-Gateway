/**
 * Adaptive scoring dimension.
 *
 * Learns from past routing outcomes to improve future decisions.
 * Tracks per-account success rate and adjusts scores accordingly.
 *
 * This is the simplest adaptive approach — a learning rate multiplies
 * the contribution of recent outcomes. Over time, accounts that
 * consistently succeed get a bonus; accounts that frequently fail
 * get penalised.
 */

import type { AccountReadModel } from "../../account-manager/read-models.js";
import type { ScoringDimension, DimensionScoreResult, RoutingContext } from "../types.js";

// ---------------------------------------------------------------------------
// Adaptive History
// ---------------------------------------------------------------------------

interface AdaptiveHistoryEntry {
  readonly accountId: string;
  readonly successful: boolean;
  readonly timestamp: number;
}

/**
 * Tracks recent routing outcomes per account and provides
 * an adaptive confidence score.
 */
export class AdaptiveTracker {
  private static readonly MAX_HISTORY = 200;

  /** Rolling history of routing outcomes */
  private readonly history: AdaptiveHistoryEntry[] = [];

  /**
   * Record the outcome of a routing decision for learning.
   */
  public recordOutcome(accountId: string, successful: boolean): void {
    this.history.push({
      accountId,
      successful,
      timestamp: Date.now()
    });

    // Trim oldest entries
    if (this.history.length > AdaptiveTracker.MAX_HISTORY) {
      this.history.splice(0, this.history.length - AdaptiveTracker.MAX_HISTORY);
    }
  }

  /**
   * Get the success rate for a specific account within the recent window.
   * Returns undefined if no data exists for the account.
   */
  public getSuccessRate(accountId: string): number | undefined {
    const entries = this.history.filter((e) => e.accountId === accountId);
    if (entries.length === 0) return undefined;

    const successes = entries.filter((e) => e.successful).length;
    return successes / entries.length;
  }

  /**
   * Get the count of recorded outcomes for an account.
   */
  public getCount(accountId: string): number {
    return this.history.filter((e) => e.accountId === accountId).length;
  }

  /**
   * Clear all recorded history.
   */
  public clear(): void {
    this.history.length = 0;
  }
}

// ---------------------------------------------------------------------------
// Adaptive Dimension
// ---------------------------------------------------------------------------

export interface AdaptiveDimensionOptions {
  readonly adaptiveTracker: AdaptiveTracker;

  /**
   * Minimum data points before adaptive scoring takes effect.
   * Default: 5
   */
  readonly minDataPoints?: number;

  /**
   * Learning rate (0–1). Higher = recent outcomes have more impact.
   * Default: 0.3
   */
  readonly learningRate?: number;
}

/**
 * Adaptive routing dimension.
 *
 * Learns from past routing outcomes. Accounts with a history of
 * successful requests receive a bonus; accounts that frequently
 * fail get penalised. The effect grows with more data points.
 */
export class AdaptiveDimension implements ScoringDimension {
  public readonly name = "adaptive";

  private readonly tracker: AdaptiveTracker;
  private readonly minDataPoints: number;
  private readonly learningRate: number;

  public constructor(options: AdaptiveDimensionOptions) {
    this.tracker = options.adaptiveTracker;
    this.minDataPoints = options.minDataPoints ?? 5;
    this.learningRate = options.learningRate ?? 0.3;
  }

  public score(
    account: AccountReadModel,
    _context: RoutingContext
  ): DimensionScoreResult {
    const count = this.tracker.getCount(account.id);
    const successRate = this.tracker.getSuccessRate(account.id);

    if (successRate === undefined || count < this.minDataPoints) {
      return {
        score: 50,
        explanation: `Insufficient adaptive data (${count}/${this.minDataPoints} min) — neutral score (50)`
      };
    }

    // Scale from neutral (50) based on success rate
    // successRate 1.0 → 50 + (50 * learningRate) = 65
    // successRate 0.0 → 50 - (50 * learningRate) = 35
    const deviation = (successRate - 0.5) * 2; // -1 to +1
    const adjustment = deviation * 50 * this.learningRate;
    const score = clamp(50 + adjustment, 0, 100);

    return {
      score,
      explanation: `Adaptive success rate ${(successRate * 100).toFixed(0)}% (${count} outcomes) → adjustment ${adjustment >= 0 ? "+" : ""}${adjustment.toFixed(0)}, score ${Math.round(score)}`
    };
  }
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
