import { randomInt } from "node:crypto";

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
 * Options for constructing a RandomStrategy.
 */
export interface RandomStrategyOptions {
  /**
   * Use cryptographically secure random selection
   * (`crypto.randomInt`) instead of Math.random().
   * Takes precedence over `seed` when both are set.
   */
  readonly crypto?: boolean;

  /**
   * Optional seed for deterministic random selection.
   * When provided, a seeded PRNG (mulberry32) is used instead of
   * `Math.random()`, enabling reproducible test results.
   * Ignored when `crypto` is true.
   */
  readonly seed?: number;
}

/**
 * Random scheduling strategy.
 *
 * Selects an eligible account uniformly at random.
 *
 * Selection rules:
 * 1. Exclude disabled accounts (`enabled === false`)
 * 2. Exclude failed accounts (CIRCUIT_OPEN, INVALID_CREDENTIALS, QUOTA_EXHAUSTED)
 * 3. Exclude cooling accounts (COOLDOWN status or active cooldownUntil)
 * 4. Pick uniformly at random from remaining candidates
 *
 * Three random modes:
 * - **Default**: Uses `Math.random()` — fast, suitable for most cases
 * - **Crypto-safe**: Uses `crypto.randomInt()` — suitable for security-sensitive
 *   contexts where predictability of account selection must be minimised
 * - **Seeded**: Uses mulberry32 PRNG with a fixed seed — enables
 *   deterministic, reproducible results for testing
 */
export class RandomStrategy implements SchedulingStrategy {
  public readonly name = "random";

  private readonly mode: "standard" | "crypto" | "seeded";
  private readonly seededRandom?: () => number;

  public constructor(options?: RandomStrategyOptions) {
    if (options?.crypto === true) {
      this.mode = "crypto";
    } else if (options?.seed !== undefined) {
      this.mode = "seeded";
      this.seededRandom = mulberry32(options.seed);
    } else {
      this.mode = "standard";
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

    const index = this.pickIndex(eligible.length);

    const selected = eligible[index]!;

    return {
      account: selected.id,
      strategy: this.name,
      score: Math.round((1 / eligible.length) * 100),
      reason: `Random selected account (mode=${this.mode}, total=${eligible.length})`,
      metadata: {
        mode: this.mode,
        eligibleCount: eligible.length,
        filteredCount: candidates.length - eligible.length,
        selectedIndex: index
      }
    };
  }

  /**
   * Pick a random index in [0, max).
   */
  private pickIndex(max: number): number {
    switch (this.mode) {
      case "crypto":
        return randomInt(max);
      case "seeded":
        return Math.floor(this.seededRandom!() * max);
      case "standard":
      default:
        return Math.floor(Math.random() * max);
    }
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
 * numbers in [0, 1) for a given seed.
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
