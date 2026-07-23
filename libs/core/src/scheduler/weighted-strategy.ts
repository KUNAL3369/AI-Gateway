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
 * Options for constructing a WeightedStrategy.
 */
export interface WeightedStrategyOptions {
  /**
   * Optional seed for deterministic random selection.
   * When provided, a seeded PRNG (mulberry32) is used instead of
   * Math.random(), enabling reproducible test results.
   * When omitted, Math.random() is used for production.
   */
  readonly seed?: number;
}

/**
 * Weighted scheduling strategy.
 *
 * Distributes requests proportionally to each account's configured
 * weight. Accounts with higher weights receive proportionally more
 * traffic.
 *
 * Selection rules:
 * 1. Exclude disabled accounts (`enabled === false`)
 * 2. Exclude failed accounts (CIRCUIT_OPEN, INVALID_CREDENTIALS, QUOTA_EXHAUSTED)
 * 3. Exclude cooling accounts (COOLDOWN status or active cooldownUntil)
 * 4. Build a cumulative weight distribution from remaining candidates
 * 5. Generate a random value in [0, totalWeight) and select the
 *    account whose cumulative weight segment it falls into
 * 6. When no candidates remain, return an empty result
 *
 * Weights are read fresh from `AccountReadModel.weight` on each call,
 * so runtime weight updates from configuration changes take effect
 * immediately without any cache invalidation.
 */
export class WeightedStrategy implements SchedulingStrategy {
  public readonly name = "weighted";

  private readonly random: () => number;

  public constructor(options?: WeightedStrategyOptions) {
    if (options?.seed !== undefined) {
      this.random = mulberry32(options.seed);
    } else {
      this.random = Math.random;
    }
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

    const totalWeight = eligible.reduce((sum, account) => sum + Math.max(0, account.weight), 0);

    if (totalWeight <= 0) {
      // All eligible accounts have zero or negative weight
      return {
        account: "",
        strategy: this.name,
        score: 0,
        reason: "No eligible account with positive weight found",
        metadata: {
          eligibleCount: eligible.length,
          filteredCount: candidates.length - eligible.length,
          totalWeight
        }
      };
    }

    const pick = this.random() * totalWeight;
    let cumulative = 0;

    for (const account of eligible) {
      cumulative += Math.max(0, account.weight);

      if (pick < cumulative) {
        const weightRatio = account.weight / totalWeight;

        return {
          account: account.id,
          strategy: this.name,
          score: Math.round(weightRatio * 100),
          reason: `Weighted selected account (weight=${account.weight}, totalWeight=${totalWeight})`,
          metadata: {
            weight: account.weight,
            totalWeight,
            weightRatio,
            pick,
            eligibleCount: eligible.length,
            filteredCount: candidates.length - eligible.length
          }
        };
      }
    }

    // Floating-point edge case: pick was exactly totalWeight
    // Fall through to the last eligible account
    const last = eligible[eligible.length - 1]!;

    return {
      account: last.id,
      strategy: this.name,
      score: Math.round((last.weight / totalWeight) * 100),
      reason: `Weighted selected account (weight=${last.weight}, totalWeight=${totalWeight})`,
      metadata: {
        weight: last.weight,
        totalWeight,
        weightRatio: last.weight / totalWeight,
        pick: pick.toFixed(6),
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

/**
 * Mulberry32 — a simple seeded 32-bit PRNG.
 *
 * Returns a function that produces deterministic pseudo-random
 * numbers in [0, 1) for a given seed. Useful for testing.
 *
 * Reference: https://gist.github.com/tommyettinger/46a874533244883189143505d203312c
 */
function mulberry32(seed: number): () => number {
  let state = seed | 0;

  return (): number => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
