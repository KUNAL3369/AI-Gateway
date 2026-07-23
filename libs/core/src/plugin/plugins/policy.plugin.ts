/**
 * Plugin SDK — Policy Plugin Adapter.
 *
 * A new plugin type for defining configurable policies:
 * - Rate limiting rules
 * - Retry policies
 * - Circuit breaker rules
 * - Other policy-based extensions
 *
 * Unlike other adapters that wrap existing interfaces, the PolicyPlugin
 * is a NEW abstraction — it provides a standard way to register
 * dynamic policies into the gateway's policy engine.
 *
 * @module plugin/plugins/policy
 */

import { Plugin } from "../interface.js";
import type { PluginManifest, PluginContext } from "../types.js";

// ---------------------------------------------------------------------------
// Policy Types
// ---------------------------------------------------------------------------

/**
 * Policy types supported by the policy plugin system.
 */
export type PolicyType =
  | "rate_limit"
  | "retry"
  | "circuit_breaker"
  | "custom";

/**
 * A policy evaluation context — what the policy inspects to decide.
 */
export interface PolicyContext {
  readonly requestId?: string;
  readonly accountId?: string;
  readonly providerId?: string;
  readonly model?: string;
  readonly userId?: string;
  readonly workspaceId?: string;
  readonly [key: string]: unknown;
}

/**
 * Result of a policy evaluation.
 */
export interface PolicyResult {
  readonly allowed: boolean;
  readonly reason?: string;
  readonly statusCode?: number;
  readonly metadata?: Readonly<Record<string, unknown>>;
}

/**
 * A single policy rule.
 */
export interface PolicyRule {
  readonly name: string;
  readonly type: PolicyType;
  readonly priority: number;
  evaluate(context: PolicyContext): PolicyResult | Promise<PolicyResult>;
}

// ---------------------------------------------------------------------------
// Policy Plugin
// ---------------------------------------------------------------------------

/**
 * Plugin for defining policy rules.
 *
 * Policies allow externalising rate limit thresholds, retry budgets,
 * and circuit breaker rules into plugins that can be hot-reloaded
 * without a gateway restart.
 *
 * @example
 * ```typescript
 * class RateLimitPolicy extends PolicyPlugin {
 *   public readonly manifest = {
 *     id: "policy:rate-limits",
 *     name: "Custom Rate Limits",
 *     type: "policy",
 *     version: { major: 1, minor: 0, patch: 0 },
 *     entrypoint: "./rate-limit-policy.js",
 *     sdkVersion: { major: 1, minor: 0, patch: 0 },
 *   };
 *
 *   public readonly rules = [
 *     {
 *       name: "burst-limit",
 *       type: "rate_limit",
 *       priority: 10,
 *       evaluate: (ctx) => ({
 *         allowed: ctx.userId !== "free-tier" || getRecentCount(ctx.userId) < 10,
 *         reason: "Free tier burst limit exceeded"
 *       })
 *     }
 *   ];
 * }
 * ```
 */
export class PolicyPlugin extends Plugin {
  public declare readonly manifest: PluginManifest;

  /**
   * Policy rules this plugin provides.
   * Override to return the plugin's rules.
   */
  public get rules(): readonly PolicyRule[] {
    return [];
  }

  // -------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------

  public override async init(context: PluginContext): Promise<void> {
    await super.init(context);
  }

  public override async start(): Promise<void> {
    await super.start();
  }

  public override async stop(): Promise<void> {
    await super.stop();
  }

  public override async destroy(): Promise<void> {
    await super.destroy();
  }

  // -------------------------------------------------------------------
  // Policy evaluation
  // -------------------------------------------------------------------

  /**
   * Evaluate all rules in priority order.
   * Returns the first non-allowed result, or an allowed result if all pass.
   */
  public async evaluateAll(context: PolicyContext): Promise<PolicyResult> {
    this.assertState("active");

    const sorted = [...this.rules].sort((a, b) => a.priority - b.priority);

    for (const rule of sorted) {
      const result = await rule.evaluate(context);
      if (!result.allowed) {
        return result;
      }
    }

    return { allowed: true };
  }
}
