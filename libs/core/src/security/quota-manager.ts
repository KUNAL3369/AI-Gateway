/**
 * Quota management — per API key, workspace, provider, and model quotas
 * with daily and monthly windows.
 */

import { randomUUID } from "node:crypto";
import type { EventBus } from "../application/ports/event-bus.js";
import type { QuotaConfig, QuotaLimit, QuotaScope, QuotaWindow } from "./types.js";
import type { SecurityEventMap } from "./events.js";

// ---------------------------------------------------------------------------
// Quota check result
// ---------------------------------------------------------------------------

export interface QuotaCheckResult {
  readonly allowed: boolean;
  readonly limit: number;
  readonly current: number;
  readonly remaining: number;
  readonly resetAt: string;
  readonly exceededLimits: readonly QuotaLimit[];
}

// ---------------------------------------------------------------------------
// Quota state entry
// ---------------------------------------------------------------------------

interface QuotaStateEntry {
  readonly limit: QuotaLimit;
  currentValue: number;
  resetAt: string;
}

// ---------------------------------------------------------------------------
// Quota Manager
// ---------------------------------------------------------------------------

export class QuotaManager {
  private readonly config: QuotaConfig;
  private readonly state = new Map<string, QuotaStateEntry>();
  private readonly eventBus: EventBus<SecurityEventMap> | undefined;

  public constructor(config: QuotaConfig, eventBus: EventBus<SecurityEventMap> | undefined = undefined) {
    this.config = config;
    this.eventBus = eventBus;
    this.initializeState();
  }

  /**
   * Check all applicable quota limits for a given scope.
   * Returns the combined result — all limits must pass.
   */
  public async checkQuota(
    scope: QuotaScope,
    scopeId: string
  ): Promise<QuotaCheckResult> {
    if (!this.config.enabled) {
      return {
        allowed: true,
        limit: Infinity,
        current: 0,
        remaining: Infinity,
        resetAt: "",
        exceededLimits: []
      };
    }

    const applicableLimits = this.getApplicableLimits(scope, scopeId);
    const exceededLimits: QuotaLimit[] = [];
    let overallRemaining = Infinity;
    let overallLimit = Infinity;
    let overallCurrent = 0;
    let overallResetAt = "";

    for (const limit of applicableLimits) {
      const entry = this.getOrCreateEntry(limit);
      const remaining = limit.maxValue - entry.currentValue;

      if (remaining <= 0) {
        exceededLimits.push(limit);
      }

      if (remaining < overallRemaining) {
        overallRemaining = remaining;
        overallLimit = limit.maxValue;
        overallCurrent = entry.currentValue;
        overallResetAt = entry.resetAt;
      }
    }

    const allowed = exceededLimits.length === 0;

    if (!allowed) {
      await this.publishExceeded(scopeId, scope, exceededLimits);
    }

    return {
      allowed,
      limit: overallLimit,
      current: overallCurrent,
      remaining: Math.max(0, overallRemaining),
      resetAt: overallResetAt,
      exceededLimits
    };
  }

  /**
   * Increment usage counters for all applicable limits.
   */
  public async incrementUsage(scope: QuotaScope, scopeId: string, amount: number = 1): Promise<void> {
    const applicableLimits = this.getApplicableLimits(scope, scopeId);

    for (const limit of applicableLimits) {
      const entry = this.getOrCreateEntry(limit);
      entry.currentValue += amount;
    }
  }

  /**
   * Get current usage for a specific scope.
   */
  public getUsage(scope: QuotaScope, scopeId: string): number {
    const applicableLimits = this.getApplicableLimits(scope, scopeId);
    let total = 0;

    for (const limit of applicableLimits) {
      const key = this.makeKey(limit);
      const entry = this.state.get(key);
      if (entry !== undefined) {
        total += entry.currentValue;
      }
    }

    return total;
  }

  /**
   * Reset all quota state.
   */
  public async reset(): Promise<void> {
    this.state.clear();
    this.initializeState();
  }

  private initializeState(): void {
    for (const limit of this.config.limits) {
      this.getOrCreateEntry(limit);
    }
  }

  private getApplicableLimits(scope: QuotaScope, scopeId: string): QuotaLimit[] {
    return this.config.limits.filter((limit) => {
      // Match global limits
      if (limit.scope === "global") return true;

      // Match scope-specific limits
      if (limit.scope !== scope) return false;

      // If scopeId is specified, match it
      if (limit.scopeId !== undefined && limit.scopeId !== scopeId) return false;

      return true;
    });
  }

  private getOrCreateEntry(limit: QuotaLimit): QuotaStateEntry {
    const key = this.makeKey(limit);
    let entry = this.state.get(key);

    if (entry === undefined || this.isExpired(entry)) {
      const now = new Date();
      const resetAt = this.calculateResetAt(limit.window, now);

      entry = {
        limit: { ...limit },
        currentValue: limit.currentValue ?? 0,
        resetAt: resetAt.toISOString()
      };
      this.state.set(key, entry);
    }

    return entry;
  }

  private makeKey(limit: QuotaLimit): string {
    const parts: string[] = [limit.scope, limit.window];
    if (limit.scopeId !== undefined) {
      parts.push(limit.scopeId);
    }
    parts.push(limit.id);
    return parts.join(":");
  }

  private isExpired(entry: QuotaStateEntry): boolean {
    return new Date(entry.resetAt) <= new Date();
  }

  private calculateResetAt(window: QuotaWindow, from: Date): Date {
    const resetAt = new Date(from);

    switch (window) {
      case "daily":
        // Reset at end of current day (midnight UTC)
        resetAt.setUTCHours(23, 59, 59, 999);
        break;
      case "monthly":
        // Reset at end of current month
        resetAt.setUTCDate(1);
        resetAt.setUTCMonth(resetAt.getUTCMonth() + 1);
        resetAt.setUTCDate(0);
        resetAt.setUTCHours(23, 59, 59, 999);
        break;
    }

    return resetAt;
  }

  private async publishExceeded(
    scopeId: string,
    scope: QuotaScope,
    limits: readonly QuotaLimit[]
  ): Promise<void> {
    if (this.eventBus === undefined || limits.length === 0) return;

    for (const limit of limits) {
      const entry = this.state.get(this.makeKey(limit));
      await this.eventBus.publish({
        id: randomUUID(),
        name: "QuotaExceeded",
        occurredAt: new Date(),
        payload: {
          identityId: scopeId,
          scope: limit.scope,
          ...(limit.scopeId !== undefined ? { scopeId: limit.scopeId } : {}),
          window: limit.window,
          limit: limit.maxValue,
          current: entry?.currentValue ?? 0,
          timestamp: new Date().toISOString()
        }
      } as SecurityEventMap["QuotaExceeded"]);
    }
  }
}
