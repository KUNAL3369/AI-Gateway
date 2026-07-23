/**
 * Explanation builder for routing decisions.
 *
 * Generates human-readable explanations for why a particular account
 * was selected, including per-dimension breakdowns and comparative
 * analysis against other candidates.
 */

import type { ScoredAccount, RoutingDecision } from "./types.js";

// ---------------------------------------------------------------------------
// Explanation Builder
// ---------------------------------------------------------------------------

/**
 * Builds human-readable explanations for routing decisions.
 */
export class ExplanationBuilder {
  /**
   * Generate a comprehensive routing decision explanation.
   *
   * @param decision - the complete routing decision data
   * @returns formatted multi-line explanation string
   */
  public static explain(decision: RoutingDecision): string {
    const lines: string[] = [];
    const selected = decision.scoredAccounts.find(
      (sa) => sa.accountId === decision.selectedAccount
    );

    lines.push(`Routing Decision for request "${decision.requestId}":`);
    lines.push(`  Model: ${decision.model}`);
    lines.push(`  Selected: ${decision.selectedAccount}`);
    lines.push(`  Total Score: ${decision.totalScore.toFixed(1)}`);
    lines.push("");

    if (selected !== undefined) {
      lines.push("Per-Dimension Breakdown:");
      for (const dim of selected.dimensions) {
        const bar = scoreBar(dim.score);
        lines.push(
          `  [${bar}] ${dim.dimension.padEnd(12)} ` +
          `score: ${dim.score.toFixed(0).padStart(3)} ` +
          `(weight: ${dim.weight.toFixed(2)}) ` +
          `weighted: ${dim.weightedScore.toFixed(1)}`
        );
        lines.push(`         ${dim.explanation}`);
      }
      lines.push("");
    }

    // Compare with other candidates
    const others = decision.scoredAccounts.filter(
      (sa) => sa.accountId !== decision.selectedAccount
    );
    if (others.length > 0) {
      lines.push("Other Candidates (ranked):");
      for (const other of others) {
        const diff = (other.totalScore - decision.totalScore).toFixed(1);
        const sign = diff.startsWith("-") ? "" : "+";
        lines.push(
          `  ${other.accountId.padEnd(20)} ` +
          `score: ${other.totalScore.toFixed(1).padStart(6)} ` +
          `(${sign}${diff} vs selected) ` +
          `${other.eligible ? "" : `[INELIGIBLE: ${other.ineligibilityReason ?? ""}]`}`
        );
      }
      lines.push("");
    }

    if (decision.successful !== undefined) {
      lines.push(`Outcome: ${decision.successful ? "SUCCESS" : "FAILURE"}` +
        (decision.latencyMs !== undefined ? ` (${decision.latencyMs}ms)` : ""));
    }

    return lines.join("\n");
  }

  /**
   * Generate a short one-line summary of a routing decision.
   */
  public static summarize(decision: RoutingDecision): string {
    const selected = decision.scoredAccounts.find(
      (sa) => sa.accountId === decision.selectedAccount
    );
    const topDimensions = selected?.dimensions
      ?.filter((d) => d.weightedScore > 0)
      .sort((a, b) => b.weightedScore - a.weightedScore)
      .slice(0, 3)
      .map((d) => `${d.dimension}=${d.score.toFixed(0)}`)
      .join(", ");

    return `[${decision.model}] ${decision.selectedAccount} ` +
      `score ${decision.totalScore.toFixed(1)} ` +
      `(top factors: ${topDimensions ?? "none"})`;
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Render a simple visual score bar (10 characters wide).
 */
function scoreBar(score: number): string {
  const filled = Math.round(clamp(score, 0, 100) / 10);
  const empty = 10 - filled;
  return "█".repeat(filled) + "░".repeat(empty);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}
