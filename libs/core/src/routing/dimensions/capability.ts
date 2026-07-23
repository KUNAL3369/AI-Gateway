/**
 * Capability scoring dimension.
 *
 * Evaluates accounts based on whether they support the required
 * model capabilities (e.g., streaming, function calling, vision).
 *
 * This is a binary/tristate dimension:
 * - Missing required capabilities → 0 (ineligible)
 * - Has all required capabilities → 100
 * - Has some but not all (if context has optionals) → 50
 */

import type { AccountReadModel } from "../../account-manager/read-models.js";
import type { ScoringDimension, DimensionScoreResult, RoutingContext } from "../types.js";

// ---------------------------------------------------------------------------
// Capability Dimension
// ---------------------------------------------------------------------------

export interface CapabilityDimensionOptions {
  /**
   * Map of account id → list of capabilities it supports.
   * Capabilities are arbitrary strings like "streaming",
   * "function_calling", "vision", "json_mode", etc.
   */
  readonly accountCapabilities: Readonly<Record<string, readonly string[]>>;

  /**
   * When true, accounts missing a required capability are
   * completely excluded (score = 0). Default: true.
   */
  readonly strict?: boolean;
}

/**
 * Capability-aware routing dimension.
 *
 * Filters accounts that don't support required capabilities.
 * When strict mode is off, missing optional capabilities only
 * reduce the score partially.
 */
export class CapabilityDimension implements ScoringDimension {
  public readonly name = "capability";

  private readonly accountCapabilities: Readonly<Record<string, readonly string[]>>;
  private readonly strict: boolean;

  public constructor(options: CapabilityDimensionOptions) {
    this.accountCapabilities = options.accountCapabilities;
    this.strict = options.strict ?? true;
  }

  public score(
    account: AccountReadModel,
    context: RoutingContext
  ): DimensionScoreResult {
    const capabilities = context.capabilities;

    // No capabilities required — all accounts are capable
    if (capabilities === undefined || capabilities.length === 0) {
      return {
        score: 100,
        explanation: "No capabilities required — account is eligible"
      };
    }

    const accountCaps = this.accountCapabilities[account.id];

    // Account has no capability listing
    if (accountCaps === undefined || accountCaps.length === 0) {
      if (this.strict) {
        return {
          score: 0,
          explanation: "Account has no capability listing — excluded in strict mode"
        };
      }
      return {
        score: 50,
        explanation: "Account has no capability listing — assigned partial score (50)"
      };
    }

    const missing = capabilities.filter((c) => !accountCaps.includes(c));

    if (missing.length === 0) {
      return {
        score: 100,
        explanation: `Account supports all required capabilities: ${capabilities.join(", ")}`
      };
    }

    if (this.strict) {
      return {
        score: 0,
        explanation: `Account missing required capabilities: ${missing.join(", ")}`
      };
    }

    // Non-strict: score proportionally to what's supported
    const supported = capabilities.length - missing.length;
    const ratio = capabilities.length > 0 ? supported / capabilities.length : 0;
    const score = Math.round(ratio * 100);

    return {
      score,
      explanation: `Account supports ${supported}/${capabilities.length} capabilities — missing ${missing.join(", ")}, score ${score}`
    };
  }
}
