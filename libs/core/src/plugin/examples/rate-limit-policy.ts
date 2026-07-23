/**
 * Example: Rate Limit Policy Plugin.
 *
 * Demonstrates how to create a PolicyPlugin that enforces per-tenant
 * rate limits with hot-reloadable configuration.
 *
 * @module plugin/examples/rate-limit-policy
 */

import { PolicyPlugin, type PolicyContext, type PolicyResult, type PolicyRule } from "../index.js";
import type { PluginContext } from "../types.js";

// ---------------------------------------------------------------------------
// Example rate limit rule
// ---------------------------------------------------------------------------

class TenantRateLimitRule implements PolicyRule {
  public readonly name = "tenant-rate-limit";
  public readonly type = "rate_limit" as const;
  public readonly priority = 10;

  // In production, use a distributed counter (Redis, etc.)
  private readonly counters = new Map<string, { count: number; resetAt: number }>();

  public constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number
  ) {}

  public evaluate(context: PolicyContext): PolicyResult {
    const tenantId = context.workspaceId ?? context.userId;
    if (tenantId === undefined) {
      return { allowed: true }; // No tenant context — allow
    }

    const now = Date.now();
    const entry = this.counters.get(tenantId);

    if (entry === undefined || now >= entry.resetAt) {
      // New window
      this.counters.set(tenantId, { count: 1, resetAt: now + this.windowMs });
      return { allowed: true };
    }

    entry.count += 1;

    if (entry.count > this.maxRequests) {
      return {
        allowed: false,
        reason: `Tenant ${tenantId} exceeded rate limit of ${this.maxRequests} per ${this.windowMs}ms`,
        statusCode: 429,
        metadata: { retryAfterMs: entry.resetAt - now, currentCount: entry.count, limit: this.maxRequests },
      };
    }

    return { allowed: true };
  }
}

// ---------------------------------------------------------------------------
// Rate Limit Policy Plugin
// ---------------------------------------------------------------------------

/**
 * Rate limiting policy plugin.
 *
 * Applies per-tenant rate limits with configurable thresholds
 * and windows. Can be hot-reloaded without gateway restart.
 *
 * Plugin manifest (plugin.json):
 * ```json
 * {
 *   "id": "policy:rate-limits",
 *   "name": "Rate Limit Policy",
 *   "type": "policy",
 *   "version": { "major": 1, "minor": 0, "patch": 0 },
 *   "description": "Per-tenant rate limiting with configurable thresholds",
 *   "entrypoint": "./rate-limit-policy.js",
 *   "sdkVersion": { "major": 1, "minor": 0, "patch": 0 },
 *   "configSchema": {
 *     "type": "object",
 *     "properties": {
 *       "maxRequests": { "type": "number", "default": 100 },
 *       "windowMs": { "type": "number", "default": 60000 }
 *     }
 *   }
 * }
 * ```
 */
export class RateLimitPolicyPlugin extends PolicyPlugin {
  public override readonly manifest = {
    id: "policy:rate-limits",
    name: "Rate Limit Policy",
    type: "policy" as const,
    version: { major: 1, minor: 0, patch: 0 } as const,
    description: "Per-tenant rate limiting with configurable thresholds",
    entrypoint: "./rate-limit-policy.js",
    sdkVersion: { major: 1, minor: 0, patch: 0 } as const,
    permissions: ["storage:read"] as const,
  };

  private maxRequests = 100;
  private windowMs = 60_000; // 1 minute
  private rule!: TenantRateLimitRule;

  public constructor() {
    super();
    this.rule = new TenantRateLimitRule(this.maxRequests, this.windowMs);
  }

  public override get rules(): readonly PolicyRule[] {
    return [this.rule];
  }

  public override async init(context: PluginContext): Promise<void> {
    await super.init(context);

    // Read config
    const config = context.config;
    if (typeof config.maxRequests === "number") {
      this.maxRequests = config.maxRequests;
    }
    if (typeof config.windowMs === "number") {
      this.windowMs = config.windowMs;
    }

    // Re-create rule with configured parameters
    this.rule = new TenantRateLimitRule(this.maxRequests, this.windowMs);
  }
}
