/**
 * Example: Custom Routing Scoring Dimension.
 *
 * Demonstrates creating a custom scoring dimension and wrapping it
 * as a RoutingPluginAdapter.
 *
 * This example implements a "time-of-day" scoring dimension that
 * preferentially routes to cheaper providers during off-peak hours
 * and to premium providers during business hours.
 *
 * @module plugin/examples/custom-scoring
 */

import type { AccountReadModel } from "../../account-manager/read-models.js";
import type { ScoringDimension, DimensionScoreResult, RoutingContext } from "../../routing/types.js";
import { RoutingPluginAdapter } from "../plugins/routing.plugin.js";

// ---------------------------------------------------------------------------
// Time-of-day scoring dimension
// ---------------------------------------------------------------------------

/**
 * Scores accounts based on the current hour of day.
 *
 * - Off-peak (22:00–06:00): favours cost-optimised accounts
 * - Business hours (09:00–17:00): favours premium accounts
 * - Shoulder hours: neutral scoring
 */
export class TimeOfDayDimension implements ScoringDimension {
  public readonly name = "time-of-day";

  // Account IDs that are "cost-optimised" (cheaper during off-peak)
  private readonly costOptimisedAccounts: readonly string[];

  // Account IDs that are "premium" (better during business hours)
  private readonly premiumAccounts: readonly string[];

  public constructor(options?: {
    costOptimisedAccounts?: readonly string[];
    premiumAccounts?: readonly string[];
  }) {
    this.costOptimisedAccounts = options?.costOptimisedAccounts ?? [];
    this.premiumAccounts = options?.premiumAccounts ?? [];
  }

  public score(
    account: AccountReadModel,
    _context: RoutingContext
  ): DimensionScoreResult {
    const hour = new Date().getHours();

    if (hour >= 22 || hour < 6) {
      // Off-peak: favour cost-optimised
      if (this.costOptimisedAccounts.includes(account.id)) {
        return {
          score: 100,
          explanation: `Off-peak hours (${hour}:00) — cost-optimised account preferred (score 100)`,
        };
      }
      return {
        score: 50,
        explanation: `Off-peak hours (${hour}:00) — neutral score for non-optimised account (50)`,
      };
    }

    if (hour >= 9 && hour < 17) {
      // Business hours: favour premium
      if (this.premiumAccounts.includes(account.id)) {
        return {
          score: 100,
          explanation: `Business hours (${hour}:00) — premium account preferred (score 100)`,
        };
      }
      return {
        score: 60,
        explanation: `Business hours (${hour}:00) — neutral score for standard account (60)`,
      };
    }

    // Shoulder hours: neutral
    return {
      score: 75,
      explanation: `Shoulder hours (${hour}:00) — neutral scoring (75)`,
    };
  }
}

// ---------------------------------------------------------------------------
// Factory function for easy plugin creation
// ---------------------------------------------------------------------------

/**
 * Create a RoutingPluginAdapter wrapping a TimeOfDayDimension.
 *
 * @example
 * ```typescript
 * const plugin = createTimeOfDayRoutingPlugin({
 *   costOptimisedAccounts: ["cost-account-1", "cost-account-2"],
 *   premiumAccounts: ["premium-account-1"],
 * });
 *
 * await registry.register(plugin);
 * await lifecycle.initialize("routing:time-of-day");
 * await lifecycle.start("routing:time-of-day");
 *
 * // Use in the scoring engine
 * engine.registerDimension(plugin);  // plugin implements ScoringDimension
 * ```
 */
export function createTimeOfDayRoutingPlugin(options?: {
  costOptimisedAccounts?: readonly string[];
  premiumAccounts?: readonly string[];
  id?: string;
}): RoutingPluginAdapter {
  const dimension = new TimeOfDayDimension({
    ...(options?.costOptimisedAccounts !== undefined ? { costOptimisedAccounts: options.costOptimisedAccounts } : {}),
    ...(options?.premiumAccounts !== undefined ? { premiumAccounts: options.premiumAccounts } : {}),
  });

  return new RoutingPluginAdapter(dimension, {
    id: options?.id ?? "routing:time-of-day",
    name: "Time-of-Day Routing",
    version: { major: 1, minor: 0, patch: 0 },
  });
}
