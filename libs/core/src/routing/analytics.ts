/**
 * Routing analytics — stores routing decisions in a ring buffer
 * and provides aggregated analytics for dashboard display.
 */

import type { RoutingDecision } from "./types.js";
import type { ScoredAccount } from "./types.js";

// ---------------------------------------------------------------------------
// Routing Analytics
// ---------------------------------------------------------------------------

export interface RoutingAnalyticsOptions {
  /** Max routing decisions to retain. Default: 1000 */
  readonly maxDecisions?: number;
}

export interface RoutingAnalyticsSummary {
  readonly totalDecisions: number;
  readonly successRate: number;
  readonly avgScore: number;
  readonly topAccounts: ReadonlyArray<{
    readonly accountId: string;
    readonly count: number;
    readonly avgScore: number;
    readonly successRate: number;
  }>;
  readonly avgLatencyMs: number;
  readonly dimensionEffectiveness: Readonly<Record<string, number>>;
}

/**
 * Stores routing decisions in a ring buffer for dashboard
 * display and analytics aggregation.
 */
export class RoutingAnalytics {
  private readonly decisions: RoutingDecision[] = [];
  private readonly maxDecisions: number;

  public constructor(options?: RoutingAnalyticsOptions) {
    this.maxDecisions = options?.maxDecisions ?? 1000;
  }

  /**
   * Record a routing decision.
   */
  public record(decision: RoutingDecision): void {
    this.decisions.push(decision);

    // Trim oldest entries (ring buffer)
    while (this.decisions.length > this.maxDecisions) {
      this.decisions.shift();
    }
  }

  /**
   * Update a previously recorded decision with completion data.
   */
  public updateOutcome(
    requestId: string,
    successful: boolean,
    latencyMs: number
  ): boolean {
    const decisionIndex = this.decisions.findIndex(
      (d) => d.requestId === requestId
    );
    if (decisionIndex === -1) return false;

    const decision = this.decisions[decisionIndex]!;
    this.decisions[decisionIndex] = {
      ...decision,
      successful,
      latencyMs
    };
    return true;
  }

  /**
   * Get all stored routing decisions (newest first).
   */
  public getDecisions(): readonly RoutingDecision[] {
    return [...this.decisions].reverse();
  }

  /**
   * Get decisions for a specific time window.
   */
  public getDecisionsSince(timestamp: string): readonly RoutingDecision[] {
    const since = new Date(timestamp).getTime();
    return this.decisions.filter(
      (d) => new Date(d.timestamp).getTime() >= since
    );
  }

  /**
   * Get decisions for a specific account.
   */
  public getDecisionsForAccount(accountId: string): readonly RoutingDecision[] {
    return this.decisions.filter((d) => d.selectedAccount === accountId);
  }

  /**
   * Compute aggregated analytics summary.
   */
  public getSummary(): RoutingAnalyticsSummary {
    const completed = this.decisions.filter(
      (d) => d.successful !== undefined
    );

    const totalDecisions = this.decisions.length;
    const successRate = completed.length > 0
      ? completed.filter((d) => d.successful).length / completed.length
      : 0;
    const avgScore = totalDecisions > 0
      ? this.decisions.reduce((s, d) => s + d.totalScore, 0) / totalDecisions
      : 0;

    // Per-account stats
    const accountStats = new Map<string, {
      count: number;
      scoreSum: number;
      successes: number;
      completedCount: number;
    }>();

    for (const decision of this.decisions) {
      let stats = accountStats.get(decision.selectedAccount);
      if (stats === undefined) {
        stats = { count: 0, scoreSum: 0, successes: 0, completedCount: 0 };
        accountStats.set(decision.selectedAccount, stats);
      }
      stats.count += 1;
      stats.scoreSum += decision.totalScore;
      if (decision.successful !== undefined) {
        stats.completedCount += 1;
        if (decision.successful) stats.successes += 1;
      }
    }

    const topAccounts = [...accountStats.entries()]
      .map(([accountId, stats]) => ({
        accountId,
        count: stats.count,
        avgScore: stats.count > 0 ? stats.scoreSum / stats.count : 0,
        successRate: stats.completedCount > 0
          ? stats.successes / stats.completedCount
          : 0
      }))
      .sort((a, b) => b.count - a.count);

    // Average latency for completed decisions
    const withLatency = this.decisions.filter(
      (d) => d.latencyMs !== undefined
    );
    const avgLatencyMs = withLatency.length > 0
      ? withLatency.reduce((s, d) => s + (d.latencyMs ?? 0), 0) / withLatency.length
      : 0;

    // Dimension effectiveness: how often did each dimension's top-scorer win?
    const dimEffectiveness = this.computeDimensionEffectiveness();

    return {
      totalDecisions,
      successRate: Math.round(successRate * 10000) / 10000,
      avgScore: Math.round(avgScore * 100) / 100,
      topAccounts,
      avgLatencyMs: Math.round(avgLatencyMs * 100) / 100,
      dimensionEffectiveness: dimEffectiveness
    };
  }

  /**
   * Get all stored routing decisions (no limit, ordered by insertion).
   * For exporting or detailed analysis.
   */
  public getAllDecisions(): readonly RoutingDecision[] {
    return [...this.decisions];
  }

  /**
   * Clear all stored decisions.
   */
  public clear(): void {
    this.decisions.length = 0;
  }

  /**
   * Number of decisions currently stored.
   */
  public get size(): number {
    return this.decisions.length;
  }

  // ---------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------

  /**
   * Compute how effective each dimension was at predicting the winner.
   * Effectiveness = how often the account with the highest score in this
   * dimension was the one selected.
   */
  private computeDimensionEffectiveness(): Readonly<Record<string, number>> {
    const dimStats = new Map<string, { total: number; matched: number }>();

    for (const decision of this.decisions) {
      const selected = decision.scoredAccounts.find(
        (sa) => sa.accountId === decision.selectedAccount
      );
      if (selected === undefined) continue;

      for (const dim of selected.dimensions) {
        let stats = dimStats.get(dim.dimension);
        if (stats === undefined) {
          stats = { total: 0, matched: 0 };
          dimStats.set(dim.dimension, stats);
        }
        stats.total += 1;

        // Check if this dimension's highest scorer was the selected account
        const topInDim = this.getTopScorerForDimension(
          decision.scoredAccounts,
          dim.dimension
        );
        if (topInDim === decision.selectedAccount) {
          stats.matched += 1;
        }
      }
    }

    const result: Record<string, number> = {};
    for (const [dim, stats] of dimStats) {
      result[dim] = stats.total > 0
        ? Math.round((stats.matched / stats.total) * 10000) / 100
        : 0;
    }
    return result;
  }

  private getTopScorerForDimension(
    scoredAccounts: readonly ScoredAccount[],
    dimensionName: string
  ): string {
    let bestAccount = "";
    let bestScore = -1;

    for (const sa of scoredAccounts) {
      const dim = sa.dimensions.find((d) => d.dimension === dimensionName);
      if (dim !== undefined && dim.score > bestScore) {
        bestScore = dim.score;
        bestAccount = sa.accountId;
      }
    }

    return bestAccount;
  }
}
