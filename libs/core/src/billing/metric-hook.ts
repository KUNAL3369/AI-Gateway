// ---------------------------------------------------------------------------
// AIGateway Core — Metric billing hook
// ---------------------------------------------------------------------------

import type { BillingHook, UsageRecord, UsageSummary } from "./types.js";
import { RateCardResolver } from "./rate-card-resolver.js";

/**
 * BillingHook that accumulates usage metrics in memory and produces
 * an aggregated UsageSummary per tenant.
 */
export class MetricBillingHook implements BillingHook {
  private readonly records: UsageRecord[] = [];
  private readonly resolver: RateCardResolver;

  public constructor(resolver: RateCardResolver) {
    this.resolver = resolver;
  }

  public async onRequestComplete(usage: UsageRecord): Promise<void> {
    this.records.push(usage);
  }

  /**
   * Aggregate all recorded usage for the given tenant and return
   * a frozen UsageSummary.
   */
  public getSummary(
    tenantId: string,
    period: "daily" | "monthly"
  ): UsageSummary {
    const tenantRecords = this.records.filter((r) => r.tenantId === tenantId);

    let totalTokens = 0;
    let totalCost = 0;
    const breakdownByModel: Record<string, number> = {};
    const breakdownByProvider: Record<string, number> = {};

    for (const record of tenantRecords) {
      totalTokens += record.totalTokens;

      const estimate = this.resolver.estimateCost(
        record.model,
        record.providerId,
        record.promptTokens,
        record.completionTokens
      );
      totalCost += estimate.totalCost;

      breakdownByModel[record.model] =
        (breakdownByModel[record.model] ?? 0) + estimate.totalCost;
      breakdownByProvider[record.providerId] =
        (breakdownByProvider[record.providerId] ?? 0) + estimate.totalCost;
    }

    return Object.freeze({
      tenantId,
      period,
      totalTokens,
      totalCost: roundToFourDecimals(totalCost),
      breakdownByModel: Object.freeze(breakdownByModel),
      breakdownByProvider: Object.freeze(breakdownByProvider)
    });
  }
}

function roundToFourDecimals(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}
