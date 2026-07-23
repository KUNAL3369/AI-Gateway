// ---------------------------------------------------------------------------
// AIGateway Core — Billing types
// ---------------------------------------------------------------------------

/**
 * A single usage record captured when a request completes.
 */
export interface UsageRecord {
  readonly requestId: string;
  readonly tenantId: string;
  readonly workspaceId: string;
  readonly model: string;
  readonly providerId: string;
  readonly promptTokens: number;
  readonly completionTokens: number;
  readonly totalTokens: number;
  readonly durationMs: number;
  readonly timestamp: string;
}

/**
 * Billing hook invoked after a request completes.
 */
export interface BillingHook {
  onRequestComplete(usage: UsageRecord): Promise<void>;
}

/**
 * Pricing entry for a given model and provider.
 */
export interface RateCard {
  readonly model: string;
  readonly costPer1KTokens: number;
  readonly costPer1KTokensOutput: number;
  readonly provider: string;
}

/**
 * Top-level billing configuration.
 */
export interface BillingConfig {
  readonly hooks: readonly string[];
  readonly rateCards: readonly RateCard[];
  readonly enabled: boolean;
}

/**
 * Cost estimate for a single request.
 */
export interface CostEstimate {
  readonly inputCost: number;
  readonly outputCost: number;
  readonly totalCost: number;
  readonly currency: string;
}

/**
 * Aggregated usage summary for a tenant over a given period.
 */
export interface UsageSummary {
  readonly tenantId: string;
  readonly period: "daily" | "monthly";
  readonly totalTokens: number;
  readonly totalCost: number;
  readonly breakdownByModel: Readonly<Record<string, number>>;
  readonly breakdownByProvider: Readonly<Record<string, number>>;
}
