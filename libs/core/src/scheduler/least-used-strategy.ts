import type { AccountReadModel } from "../account-manager/read-models.js";
import type { AccountStatus } from "../domain/account/index.js";
import type { SchedulingStrategy } from "./strategy.js";
import type { SelectionResult } from "./types.js";

/**
 * Statuses that render an account ineligible for selection.
 */
const FAILED_STATUSES: ReadonlySet<AccountStatus> = new Set([
  "CIRCUIT_OPEN",
  "INVALID_CREDENTIALS",
  "QUOTA_EXHAUSTED"
]);

/**
 * Least-used scheduling strategy.
 *
 * Selects the account with the lowest total usage count
 * (`successCount + failureCount`), favouring under-utilised
 * accounts and distributing load evenly across all eligible
 * candidates.
 *
 * Selection rules (in order):
 * 1. Exclude disabled accounts (`enabled === false`)
 * 2. Exclude failed accounts (CIRCUIT_OPEN, INVALID_CREDENTIALS, QUOTA_EXHAUSTED)
 * 3. Exclude cooling accounts (COOLDOWN status or active cooldownUntil)
 * 4. Sort remaining candidates by total usage ascending
 * 5. Tie-break: lowest `priority` value first
 * 6. Final tie-break: deterministic account `id` ordering
 * 7. Starvation prevention: after `minSelectionPerAccount` picks of the
 *    same least-used account, rotate to the next least-used
 *
 * Starvation prevention ensures that a single account with very low
 * usage does not monopolise selection while other eligible accounts
 * are never picked. When the top pick has been selected more than
 * `minSelectionPerAccount` times, the next-best account is chosen
 * instead.
 */
export class LeastUsedStrategy implements SchedulingStrategy {
  public readonly name = "least-used";

  /**
   * Per-account selection count for starvation prevention.
   * Maps account id → number of times selected.
   */
  private readonly selectionCounts: Map<string, number>;
  private readonly minSelectionPerAccount: number;

  public constructor(minSelectionPerAccount = 3) {
    this.selectionCounts = new Map();
    this.minSelectionPerAccount = minSelectionPerAccount;
  }

  public select(
    candidates: readonly AccountReadModel[],
    _requiredCapabilities?: readonly string[]
  ): SelectionResult {
    const eligible = candidates.filter((account) => this.isEligible(account));

    if (eligible.length === 0) {
      return {
        account: "",
        strategy: this.name,
        score: 0,
        reason: "No eligible account found",
        metadata: {}
      };
    }

    // Sort by usage ascending, then priority ascending, then id ascending
    const sorted = [...eligible].sort((a, b) => {
      const usageA = a.successCount + a.failureCount;
      const usageB = b.successCount + b.failureCount;

      if (usageA !== usageB) {
        return usageA - usageB;
      }

      if (a.priority !== b.priority) {
        return a.priority - b.priority;
      }

      if (a.id < b.id) return -1;
      if (a.id > b.id) return 1;
      return 0;
    });

    // Starvation prevention: find the first account whose selection count
    // is below the per-account limit, or fall back to the best-ranked
    // candidate if all have reached the limit.
    let selectedIndex = 0;
    for (let i = 0; i < sorted.length; i++) {
      const account = sorted[i]!;
      const count = this.selectionCounts.get(account.id) ?? 0;

      if (count < this.minSelectionPerAccount) {
        selectedIndex = i;
        break;
      }

      // If all accounts have reached the limit, reset counts and
      // pick the best-ranked account again
      if (i === sorted.length - 1) {
        this.selectionCounts.clear();
        selectedIndex = 0;
      }
    }

    const selected = sorted[selectedIndex]!;
    const currentCount = this.selectionCounts.get(selected.id) ?? 0;
    this.selectionCounts.set(selected.id, currentCount + 1);

    const usage = selected.successCount + selected.failureCount;

    return {
      account: selected.id,
      strategy: this.name,
      score: Math.max(1, 100 - usage * 5 - selected.priority),
      reason: `Least-used selected account (totalUsage=${usage}, priority=${selected.priority})`,
      metadata: {
        totalUsage: usage,
        priority: selected.priority,
        selectionCount: currentCount + 1,
        eligibleCount: eligible.length,
        filteredCount: candidates.length - eligible.length,
        rank: selectedIndex
      }
    };
  }

  /**
   * Reset internal selection counts.
   * Useful for testing or configuration reloads.
   */
  public resetCounts(): void {
    this.selectionCounts.clear();
  }

  private isEligible(account: AccountReadModel): boolean {
    // 1. Disabled accounts
    if (!account.enabled) {
      return false;
    }

    // 2. Failed accounts
    if (FAILED_STATUSES.has(account.status)) {
      return false;
    }

    // 3. Cooling accounts
    if (account.status === "COOLDOWN") {
      return false;
    }
    if (
      account.cooldownUntil !== undefined &&
      new Date(account.cooldownUntil) > new Date()
    ) {
      return false;
    }

    return true;
  }
}
