/**
 * Cost scoring dimension.
 *
 * Evaluates accounts based on their cost-per-token or a configured
 * cost ranking. Accounts with lower cost receive higher scores.
 *
 * Cost data can come from:
 * - Static configuration (cost-per-token per account)
 * - A provider-level cost ranking
 * - Historical cost tracking
 */

import type { AccountReadModel } from "../../account-manager/read-models.js";
import type { ScoringDimension, DimensionScoreResult, RoutingContext } from "../types.js";

// ---------------------------------------------------------------------------
// Cost Dimension
// ---------------------------------------------------------------------------

export interface CostDimensionOptions {
  /**
   * Map of account id → cost-per-1K-tokens (in cents).
   * Lower = cheaper = better score.
   */
  readonly costMap?: Readonly<Record<string, number>>;

  /**
   * When no costMap entry exists, accounts are scored by this default cost.
   * Defaults to 1.0 (average cost).
   */
  readonly defaultCost?: number;

  /**
   * Reference cost that scores 100 — accounts at or below this cost.
   * Defaults to 0.5 cents / 1K tokens (very cheap).
   */
  readonly idealCost?: number;

  /**
   * Cost at which score reaches 0 — accounts at or above this cost.
   * Defaults to 10 cents / 1K tokens (very expensive).
   */
  readonly maxCost?: number;
}

/**
 * Cost-aware routing dimension.
 *
 * Scores accounts based on per-token cost. Accounts with no specific
 * cost data receive the default cost.
 */
export class CostDimension implements ScoringDimension {
  public readonly name = "cost";

  private readonly costMap: Readonly<Record<string, number>>;
  private readonly defaultCost: number;
  private readonly idealCost: number;
  private readonly maxCost: number;

  public constructor(options?: CostDimensionOptions) {
    this.costMap = options?.costMap ?? {};
    this.defaultCost = options?.defaultCost ?? 1.0;
    this.idealCost = options?.idealCost ?? 0.5;
    this.maxCost = options?.maxCost ?? 10.0;
  }

  public score(
    account: AccountReadModel,
    _context: RoutingContext
  ): DimensionScoreResult {
    const costPer1K = this.costMap[account.id] ?? this.defaultCost;

    if (costPer1K <= this.idealCost) {
      return {
        score: 100,
        explanation: `Cost ${costPer1K.toFixed(2)}¢/1K tokens is within ideal (≤${this.idealCost.toFixed(2)}¢)`
      };
    }

    if (costPer1K >= this.maxCost) {
      return {
        score: 0,
        explanation: `Cost ${costPer1K.toFixed(2)}¢/1K tokens exceeds max (≥${this.maxCost.toFixed(2)}¢)`
      };
    }

    // Linear interpolation between ideal and max
    const raw = 100 - ((costPer1K - this.idealCost) / (this.maxCost - this.idealCost)) * 100;
    const score = Math.max(0, Math.min(100, Math.round(raw)));

    return {
      score,
      explanation: `Cost ${costPer1K.toFixed(2)}¢/1K tokens (ideal ${this.idealCost.toFixed(2)}¢, max ${this.maxCost.toFixed(2)}¢) → score ${score}`
    };
  }
}
