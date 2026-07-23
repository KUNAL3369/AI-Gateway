// ---------------------------------------------------------------------------
// AIGateway Core — Billing manager
// ---------------------------------------------------------------------------

import type { BillingConfig, BillingHook, CostEstimate, UsageRecord } from "./types.js";
import { RateCardResolver } from "./rate-card-resolver.js";

/**
 * Central billing orchestrator that records usage, delegates to registered
 * hooks, and computes cost estimates via the configured rate cards.
 */
export class BillingManager {
  private readonly hooks = new Map<string, BillingHook>();
  private readonly usageStore = new Map<string, UsageRecord[]>();
  private readonly resolver: RateCardResolver;
  private readonly enabled: boolean;

  public constructor(config: BillingConfig) {
    this.resolver = new RateCardResolver(config.rateCards);
    this.enabled = config.enabled;
  }

  // ---------------------------------------------------------------
  // Hook management
  // ---------------------------------------------------------------

  /**
   * Register a billing hook under the given name.
   * Overwrites any existing hook with the same name.
   */
  public registerHook(name: string, hook: BillingHook): void {
    this.hooks.set(name, hook);
  }

  /**
   * Remove a previously registered hook by name.
   */
  public unregisterHook(name: string): void {
    this.hooks.delete(name);
  }

  // ---------------------------------------------------------------
  // Usage tracking
  // ---------------------------------------------------------------

  /**
   * Record a usage event. The record is persisted in the in-memory store
   * and forwarded to every registered hook.
   */
  public async recordUsage(usage: UsageRecord): Promise<void> {
    if (!this.enabled) {
      return;
    }

    // Store the record
    const existing = this.usageStore.get(usage.tenantId);
    if (existing !== undefined) {
      existing.push(usage);
    } else {
      this.usageStore.set(usage.tenantId, [usage]);
    }

    // Notify all hooks sequentially so failures are observable
    for (const hook of this.hooks.values()) {
      await hook.onRequestComplete(usage);
    }
  }

  // ---------------------------------------------------------------
  // Cost estimation
  // ---------------------------------------------------------------

  /**
   * Estimate the cost for the given model and token counts using
   * the configured rate cards.
   */
  public estimateCost(
    model: string,
    promptTokens: number,
    completionTokens: number
  ): CostEstimate {
    // When the model is not found by the resolver, estimateCost on the
    // resolver already returns a zero-cost estimate.
    // We pass the model as both model and as a wildcard provider lookup —
    // if the caller needs provider-specific pricing, they should use
    // RateCardResolver directly. For simplicity, the first matching card
    // across all providers is used.
    return this.resolveEstimate(model, promptTokens, completionTokens);
  }

  /**
   * Return an immutable snapshot of all stored usage records for the
   * given tenant.
   */
  public getUsage(tenantId: string): readonly UsageRecord[] {
    const records = this.usageStore.get(tenantId);
    if (records === undefined) {
      return [];
    }
    return Object.freeze([...records]);
  }

  // ---------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------

  private resolveEstimate(
    model: string,
    promptTokens: number,
    completionTokens: number
  ): CostEstimate {
    // Iterate all rate cards to find a match for the model name
    // regardless of provider. If multiple providers have the same model,
    // the first match wins.
    for (const card of this.resolver["rateCards"]) {
      if (card.model === model) {
        return this.resolver.estimateCost(
          model,
          card.provider,
          promptTokens,
          completionTokens
        );
      }
    }

    // No matching rate card found — return zero cost
    return {
      inputCost: 0,
      outputCost: 0,
      totalCost: 0,
      currency: "USD"
    };
  }
}
