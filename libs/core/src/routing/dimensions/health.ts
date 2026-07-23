/**
 * Health scoring dimension.
 *
 * Evaluates accounts based on:
 * - Runtime status (ACTIVE, DEGRADED, COOLDOWN, etc.)
 * - Circuit breaker state (OPEN, HALF_OPEN, CLOSED)
 * - Success/failure ratios
 * - Cooldown status
 * - Error rate trend
 *
 * This is the most critical dimension — unhealthy accounts should be
 * strongly penalised or excluded entirely.
 */

import type { AccountReadModel } from "../../account-manager/read-models.js";
import type { ScoringDimension, DimensionScoreResult, RoutingContext } from "../types.js";
import type { AccountStatus } from "../../domain/account/index.js";

// ---------------------------------------------------------------------------
// Health scoring constants
// ---------------------------------------------------------------------------

/**
 * Statuses that completely disqualify an account (score = 0).
 */
const FATAL_STATUSES: ReadonlySet<AccountStatus> = new Set<AccountStatus>([
  "CIRCUIT_OPEN",
  "INVALID_CREDENTIALS",
  "QUOTA_EXHAUSTED",
  "DISABLED"
]);

/**
 * Statuses that heavily penalise an account (score ≤ 20).
 */
const DEGRADED_STATUSES: ReadonlySet<AccountStatus> = new Set<AccountStatus>([
  "COOLDOWN",
  "RATE_LIMITED",
  "DEGRADED",
  "HALF_OPEN",
  "UNKNOWN"
]);

// ---------------------------------------------------------------------------
// Health Dimension
// ---------------------------------------------------------------------------

export interface HealthDimensionOptions {
  /**
   * Number of recent failures that indicates a problem.
   * Default: 5
   */
  readonly failureThreshold?: number;

  /**
   * Minimum success rate (0–1) for a healthy account.
   * Accounts below this get penalty. Default: 0.9
   */
  readonly minSuccessRate?: number;
}

/**
 * Health-aware routing dimension.
 *
 * Critical dimension: evaluates circuit breaker state, error rates,
 * and cooldown. Unhealthy accounts get very low scores.
 */
export class HealthDimension implements ScoringDimension {
  public readonly name = "health";

  private readonly failureThreshold: number;
  private readonly minSuccessRate: number;

  public constructor(options?: HealthDimensionOptions) {
    this.failureThreshold = options?.failureThreshold ?? 5;
    this.minSuccessRate = options?.minSuccessRate ?? 0.9;
  }

  public score(
    account: AccountReadModel,
    _context: RoutingContext
  ): DimensionScoreResult {
    // ── Fatal statuses ──
    if (FATAL_STATUSES.has(account.status)) {
      return {
        score: 0,
        explanation: `Account status "${account.status}" — excluded from routing`
      };
    }

    // ── Degraded statuses ──
    if (DEGRADED_STATUSES.has(account.status)) {
      return {
        score: 20,
        explanation: `Account status "${account.status}" — degraded, minimal score (20)`
      };
    }

    // ── Cooldown check ──
    if (account.cooldownUntil !== undefined && new Date(account.cooldownUntil) > new Date()) {
      return {
        score: 10,
        explanation: `Account in cooldown until ${new Date(account.cooldownUntil).toISOString()} — very low score (10)`
      };
    }

    // ── Success rate ──
    const totalOps = account.successCount + account.failureCount;
    if (totalOps > 0) {
      const successRate = account.successCount / totalOps;

      if (successRate < this.minSuccessRate) {
        const rawScore = Math.round(successRate * 100);
        return {
          score: Math.max(rawScore, 10),
          explanation: `Success rate ${(successRate * 100).toFixed(1)}% below threshold ${(this.minSuccessRate * 100).toFixed(1)}% — score ${Math.max(rawScore, 10)}`
        };
      }

      if (account.failureCount >= this.failureThreshold) {
        const penalty = Math.min(account.failureCount * 2, 30);
        const score = Math.max(100 - penalty, 50);
        return {
          score,
          explanation: `${account.failureCount} failures (threshold ${this.failureThreshold}) — ${penalty} point penalty, score ${score}`
        };
      }

      // Healthy account with good ratios
      const healthBonus = Math.round(successRate * 20); // 0–20 bonus
      const score = Math.min(80 + healthBonus, 100);
      return {
        score,
        explanation: `Healthy account — success rate ${(successRate * 100).toFixed(1)}% (${account.successCount}/${totalOps}), score ${score}`
      };
    }

    // ── New account with no history ──
    if (account.status === "ACTIVE") {
      return {
        score: 80,
        explanation: "New active account with no history — assigned baseline score (80)"
      };
    }

    // ── Fallback ──
    return {
      score: 50,
      explanation: `Account status "${account.status}" — neutral score (50)`
    };
  }
}
