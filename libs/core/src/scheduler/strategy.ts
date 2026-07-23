import type { AccountReadModel } from "../account-manager/read-models.js";
import type { SelectionResult } from "./types.js";

/**
 * A strategy for selecting an account from a list of qualified candidates.
 *
 * Implementations receive pre-filtered candidates and must return a
 * selection result deterministically or by policy.
 */
export interface SchedulingStrategy {
  readonly name: string;

  /**
   * Select an account from the candidate list.
   *
   * @param candidates - pre-filtered, eligible accounts
   * @param requiredCapabilities - optional set of capabilities the selected
   *   account must support
   * @returns the selection result with the chosen account, or an empty-string
   *   account when no candidate fits the strategy's additional constraints
   */
  select(
    candidates: readonly AccountReadModel[],
    requiredCapabilities?: readonly string[]
  ): SelectionResult;
}
