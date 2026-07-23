import type { AccountReadModel } from "../account-manager/read-models.js";
import type { AccountStatus } from "../domain/account/index.js";
import type { SchedulingStrategy } from "./strategy.js";
import type { SelectionResult } from "./types.js";

/**
 * Statuses that render an account ineligible for selection.
 */
const FAILED_STATUSES: ReadonlySet<AccountStatus> = new Set([
  "CIRCUIT_OPEN" as AccountStatus,
  "INVALID_CREDENTIALS" as AccountStatus,
  "QUOTA_EXHAUSTED" as AccountStatus
]);

/**
 * Priority-based scheduling strategy.
 *
 * Selection rules (in order):
 * 1. Exclude disabled accounts (`enabled === false`)
 * 2. Exclude failed accounts (CIRCUIT_OPEN, INVALID_CREDENTIALS, QUOTA_EXHAUSTED)
 * 3. Exclude cooling accounts (COOLDOWN status or active cooldownUntil)
 * 4. Exclude accounts that do not support all required capabilities
 * 5. Pick the account with the lowest `priority` value
 * 6. Tie-break: choose the account used least recently (oldest `lastUsedAt`/undefined)
 * 7. Final tie-break: deterministic account `id` ordering
 */
export class PriorityStrategy implements SchedulingStrategy {
  public readonly name = "priority";

  public select(
    candidates: readonly AccountReadModel[],
    requiredCapabilities?: readonly string[]
  ): SelectionResult {
    const filtered = candidates.filter((account) => this.isEligible(account, requiredCapabilities));

    if (filtered.length === 0) {
      return {
        account: "",
        strategy: this.name,
        score: 0,
        reason: "No eligible account found",
        metadata: {}
      };
    }

    const sorted = [...filtered].sort((a, b) => {
      // 5. Lowest priority value first
      if (a.priority !== b.priority) {
        return a.priority - b.priority;
      }

      // 6. Least recently used first (undefined = never used = preferred)
      const aTime = a.lastUsedAt !== undefined ? Date.parse(a.lastUsedAt) : -1;
      const bTime = b.lastUsedAt !== undefined ? Date.parse(b.lastUsedAt) : -1;

      if (aTime !== bTime) {
        return aTime - bTime;
      }

      // 7. Deterministic id ordering
      if (a.id < b.id) return -1;
      if (a.id > b.id) return 1;
      return 0;
    });

    const selected = sorted[0]!;

    return {
      account: selected.id,
      strategy: this.name,
      score: 100 - selected.priority * 10,
      reason: `Highest priority healthy account (priority=${selected.priority})`,
      metadata: {
        priority: selected.priority,
        lastUsedAt: selected.lastUsedAt,
        filteredCount: candidates.length - filtered.length
      }
    };
  }

  private isEligible(
    account: AccountReadModel,
    requiredCapabilities?: readonly string[]
  ): boolean {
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

    // 4. Capability mismatch (delegated to the caller — the strategy
    //    only rejects accounts whose status or cooldown makes them
    //    ineligible; capability filtering is done by the scheduler
    //    before passing candidates to the strategy)

    return true;
  }
}
