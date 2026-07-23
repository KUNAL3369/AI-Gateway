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
 * Round-robin scheduling strategy.
 *
 * Distributes requests across eligible accounts in strict rotation.
 * Each call advances an internal index so the next call picks the
 * next eligible account.
 *
 * Selection rules:
 * 1. Exclude disabled accounts (`enabled === false`)
 * 2. Exclude failed accounts (CIRCUIT_OPEN, INVALID_CREDENTIALS, QUOTA_EXHAUSTED)
 * 3. Exclude cooling accounts (COOLDOWN status or active cooldownUntil)
 * 4. Rotate through remaining candidates via an internal index counter
 * 5. When no candidates remain, return an empty result
 *
 * Lock-free: the index is only written once per `select()` call,
 * and a stale read at worst means one account gets one extra request
 * before the next rotation — never data corruption.
 */
export class RoundRobinStrategy implements SchedulingStrategy {
  public readonly name = "round-robin";

  private nextIndex: number;

  public constructor(initialIndex = 0) {
    this.nextIndex = initialIndex;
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

    const index = this.nextIndex % eligible.length;
    this.nextIndex += 1;

    const selected = eligible[index]!;

    return {
      account: selected.id,
      strategy: this.name,
      score: Math.max(1, 100 - index * 10),
      reason: `Round-robin selected account (position=${index}, total=${eligible.length})`,
      metadata: {
        position: index,
        eligibleCount: eligible.length,
        filteredCount: candidates.length - eligible.length
      }
    };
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
