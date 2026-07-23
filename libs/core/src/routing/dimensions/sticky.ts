/**
 * Sticky routing dimension.
 *
 * Prefers accounts that have been previously used for the same
 * user, project, or session. This ensures consistency — subsequent
 * requests from the same source tend to hit the same provider.
 *
 * Stickiness is tracked per user/project ID, so users get consistent
 * provider affinity without configuration.
 */

import type { AccountReadModel } from "../../account-manager/read-models.js";
import type { ScoringDimension, DimensionScoreResult, RoutingContext } from "../types.js";

// ---------------------------------------------------------------------------
// Stickiness Tracker
// ---------------------------------------------------------------------------

/**
 * Tracks which accounts have been used for which user/project.
 * Used by the sticky dimension to provide consistent routing.
 */
export class StickinessTracker {
  /** Map of identityKey → accountId (most recently used) */
  private readonly stickyMap = new Map<string, string>();

  /**
   * Record that an account was selected for a given user/project.
   */
  public record(identityKey: string, accountId: string): void {
    this.stickyMap.set(identityKey, accountId);
  }

  /**
   * Get the previously selected account for a user/project.
   */
  public getPrevious(identityKey: string): string | undefined {
    return this.stickyMap.get(identityKey);
  }

  /**
   * Remove stickiness tracking for an identity.
   */
  public remove(identityKey: string): void {
    this.stickyMap.delete(identityKey);
  }

  /**
   * Clear all stickiness tracking.
   */
  public clear(): void {
    this.stickyMap.clear();
  }
}

// ---------------------------------------------------------------------------
// Sticky Dimension
// ---------------------------------------------------------------------------

export interface StickyDimensionOptions {
  readonly stickinessTracker: StickinessTracker;

  /**
   * Score boost given to the previously-used account.
   * Default: 30 points (enough to tip a close decision).
   */
  readonly stickinessBoost?: number;
}

/**
 * Sticky routing dimension.
 *
 * Provides a score boost to accounts that were previously selected
 * for the same user or project. This creates session affinity without
 * hard-pinning — if another account scores significantly higher, it
 * still gets selected.
 */
export class StickyDimension implements ScoringDimension {
  public readonly name = "sticky";

  private readonly tracker: StickinessTracker;
  private readonly boost: number;

  public constructor(options: StickyDimensionOptions) {
    this.tracker = options.stickinessTracker;
    this.boost = options.stickinessBoost ?? 30;
  }

  public score(
    account: AccountReadModel,
    context: RoutingContext
  ): DimensionScoreResult {
    const identityKey = this.getIdentityKey(context);

    if (identityKey === undefined) {
      return {
        score: 50,
        explanation: "No user/project identity — neutral stickiness score (50)"
      };
    }

    const previous = this.tracker.getPrevious(identityKey);

    if (previous === account.id) {
      return {
        score: Math.min(50 + this.boost, 100),
        explanation: `Previously used for identity "${identityKey}" — stickiness boost +${this.boost}`
      };
    }

    // Not the sticky account — baseline score (lower so it's less preferred)
    if (previous !== undefined) {
      return {
        score: 20,
        explanation: `Identity "${identityKey}" previously used account "${previous}" — base score (20)`
      };
    }

    return {
      score: 50,
      explanation: `No prior selection for identity "${identityKey}" — neutral score (50)`
    };
  }

  /**
   * Derive an identity key from the routing context.
   * Uses userId first, then projectId, then falls back to undefined.
   */
  private getIdentityKey(context: RoutingContext): string | undefined {
    if (context.userId !== undefined) {
      return `user:${context.userId}`;
    }
    if (context.projectId !== undefined) {
      return `project:${context.projectId}`;
    }
    return undefined;
  }
}
