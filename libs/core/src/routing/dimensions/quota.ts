/**
 * Quota scoring dimension.
 *
 * Evaluates accounts based on their remaining quota and rate-limit headroom.
 * Accounts approaching their limits receive lower scores to reduce
 * the chance of quota-exhaustion errors.
 */

import type { AccountReadModel } from "../../account-manager/read-models.js";
import type { ScoringDimension, DimensionScoreResult, RoutingContext } from "../types.js";

// ---------------------------------------------------------------------------
// Quota State
// ---------------------------------------------------------------------------

/**
 * Tracked quota state for an account within the current window.
 * This is a mutable internal type — not exposed read-only.
 */
export interface QuotaState {
  /** Requests used in the current window */
  requestsUsed: number;
  /** Maximum requests allowed in the window */
  requestsLimit: number;
  /** Window duration in milliseconds */
  windowMs: number;
  /** When the current window started (epoch ms) */
  windowStart: number;
  /** Tokens used in the current window (if tracked) */
  tokensUsed: number;
  /** Token limit in the window (if tracked) */
  tokensLimit: number | undefined;
}

/**
 * Immutable snapshot view of quota state for external consumers.
 */
export interface QuotaStateSnapshot {
  readonly requestsUsed: number;
  readonly requestsLimit: number;
  readonly windowMs: number;
  readonly windowStart: number;
  readonly tokensUsed: number;
  readonly tokensLimit: number | undefined;
}

/**
 * Tracks quota usage per account with sliding-window semantics.
 */
export class QuotaTracker {
  private readonly quotas = new Map<string, QuotaState>();

  /**
   * Configure quota limits for an account.
   */
  public setLimit(
    accountId: string,
    requestsLimit: number,
    windowMs: number,
    tokensLimit?: number
  ): void {
    this.quotas.set(accountId, {
      requestsUsed: 0,
      requestsLimit,
      windowMs,
      windowStart: Date.now(),
      tokensUsed: 0,
      tokensLimit
    });
  }

  /**
   * Record a request against an account's quota.
   * Returns true if the request is within limits, false if exceeded.
   */
  public recordUsage(accountId: string, tokensConsumed?: number): boolean {
    const state = this.quotas.get(accountId);
    if (state === undefined) return true;

    // Reset window if expired
    const now = Date.now();
    if (now - state.windowStart >= state.windowMs) {
      state.requestsUsed = 0;
      state.windowStart = now;
      state.tokensUsed = 0;
    }

    state.requestsUsed += 1;
    if (tokensConsumed !== undefined) {
      state.tokensUsed += tokensConsumed;
    }

    const tokensOk = state.tokensLimit === undefined || state.tokensUsed <= state.tokensLimit;
    return state.requestsUsed <= state.requestsLimit && tokensOk;
  }

  /**
   * Get the current quota state for an account as an immutable snapshot.
   */
  public getState(accountId: string): QuotaStateSnapshot | undefined {
    const state = this.quotas.get(accountId);
    if (state === undefined) return undefined;

    // Provide up-to-date window info
    const now = Date.now();
    if (now - state.windowStart >= state.windowMs) {
      return {
        requestsUsed: 0,
        requestsLimit: state.requestsLimit,
        windowMs: state.windowMs,
        windowStart: now,
        tokensUsed: 0,
        tokensLimit: state.tokensLimit
      };
    }

    return {
      requestsUsed: state.requestsUsed,
      requestsLimit: state.requestsLimit,
      windowMs: state.windowMs,
      windowStart: state.windowStart,
      tokensUsed: state.tokensUsed,
      tokensLimit: state.tokensLimit
    };
  }

  /**
   * Remove quota tracking for an account.
   */
  public remove(accountId: string): void {
    this.quotas.delete(accountId);
  }

  /**
   * Clear all quota tracking.
   */
  public clear(): void {
    this.quotas.clear();
  }
}

// ---------------------------------------------------------------------------
// Quota Dimension
// ---------------------------------------------------------------------------

export interface QuotaDimensionOptions {
  readonly quotaTracker: QuotaTracker;

  /**
   * Usage ratio at which score starts dropping (0–1).
   * Default: 0.7 (score starts dropping at 70% usage)
   */
  readonly warningThreshold?: number;

  /**
   * Usage ratio at which score reaches 0 (0–1).
   * Default: 1.0 (score = 0 at 100% usage)
   */
  readonly criticalThreshold?: number;
}

/**
 * Quota-aware routing dimension.
 *
 * Scores accounts based on remaining quota. Accounts approaching their
 * limits get proportionally lower scores. Accounts with no quota
 * configured receive a neutral score.
 */
export class QuotaDimension implements ScoringDimension {
  public readonly name = "quota";

  private readonly tracker: QuotaTracker;
  private readonly warningThreshold: number;
  private readonly criticalThreshold: number;

  public constructor(options: QuotaDimensionOptions) {
    this.tracker = options.quotaTracker;
    this.warningThreshold = options.warningThreshold ?? 0.7;
    this.criticalThreshold = options.criticalThreshold ?? 1.0;
  }

  public score(
    account: AccountReadModel,
    _context: RoutingContext
  ): DimensionScoreResult {
    const state = this.tracker.getState(account.id);

    if (state === undefined) {
      return {
        score: 50,
        explanation: "No quota configured for this account — neutral score (50)"
      };
    }

    const usageRatio = state.requestsLimit > 0
      ? state.requestsUsed / state.requestsLimit
      : 0;

    if (usageRatio >= this.criticalThreshold) {
      return {
        score: 0,
        explanation: `Quota exhausted — ${state.requestsUsed}/${state.requestsLimit} requests used (${(usageRatio * 100).toFixed(0)}%)`
      };
    }

    if (usageRatio <= this.warningThreshold) {
      return {
        score: 100,
        explanation: `Quota well within limits — ${state.requestsUsed}/${state.requestsLimit} requests used (${(usageRatio * 100).toFixed(0)}%)`
      };
    }

    // Linear drop from warningThreshold → criticalThreshold
    const range = this.criticalThreshold - this.warningThreshold;
    const position = (usageRatio - this.warningThreshold) / range;
    const score = Math.round((1 - position) * 100);

    return {
      score,
      explanation: `Quota at ${(usageRatio * 100).toFixed(0)}% — ${state.requestsUsed}/${state.requestsLimit} requests used, score ${score}`
    };
  }
}
