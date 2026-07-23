/**
 * Weight scoring dimension.
 *
 * Converts the account's configured weight into a score.
 * Accounts with higher weights receive proportionally higher scores,
 * enabling traffic distribution according to configured ratios.
 *
 * This dimension is the scoring-based reinvention of the
 * existing WeightedStrategy — but instead of random selection,
 * weight contributes proportionally to the total score.
 */

import type { AccountReadModel } from "../../account-manager/read-models.js";
import type { ScoringDimension, DimensionScoreResult, RoutingContext } from "../types.js";

// ---------------------------------------------------------------------------
// Weight Dimension
// ---------------------------------------------------------------------------

export interface WeightDimensionOptions {
  /**
   * When true, treat weight as a relative factor among eligible accounts.
   * The actual score depends on all candidates' weights, computed during
   * engine evaluation. Default: true.
   */
  readonly useRelativeWeighting?: boolean;
}

/**
 * Weight-aware routing dimension.
 *
 * Converts configured weight into a score. When relative weighting is
 * enabled, the score reflects the account's weight compared to the
 * maximum weight across all candidates (requires context from the
 * engine).
 *
 * For the scoring engine, this dimension provides a raw weight score
 * (0-100) and the engine handles relative weighting if needed.
 */
export class WeightDimension implements ScoringDimension {
  public readonly name = "weight";

  public constructor(_options?: WeightDimensionOptions) {
    // Options reserved for future use
  }

  public score(
    account: AccountReadModel,
    _context: RoutingContext
  ): DimensionScoreResult {
    const weight = Math.max(0, account.weight);

    if (weight <= 0) {
      return {
        score: 0,
        explanation: "Account has zero or negative weight — score 0"
      };
    }

    // Raw weight score — the engine normalizes across candidates
    // Weight of 10 → 100, anything above caps at 100
    const score = Math.min(100, weight * 10);

    return {
      score,
      explanation: `Configured weight ${weight} → raw score ${score}`
    };
  }
}
