// ---------------------------------------------------------------------------
// AIGateway Core — Logging billing hook
// ---------------------------------------------------------------------------

import type { BillingHook, UsageRecord } from "./types.js";

/**
 * BillingHook that logs each usage record to the console as structured JSON
 * and maintains a count of processed records.
 */
export class LoggingBillingHook implements BillingHook {
  private totalRecords = 0;

  public async onRequestComplete(usage: UsageRecord): Promise<void> {
    this.totalRecords += 1;

    console.log(JSON.stringify({
      event: "billing.usage",
      requestId: usage.requestId,
      tenantId: usage.tenantId,
      workspaceId: usage.workspaceId,
      model: usage.model,
      providerId: usage.providerId,
      promptTokens: usage.promptTokens,
      completionTokens: usage.completionTokens,
      totalTokens: usage.totalTokens,
      durationMs: usage.durationMs,
      timestamp: usage.timestamp
    }));
  }

  /**
   * Return the total number of records processed by this hook.
   */
  public getTotalRecords(): number {
    return this.totalRecords;
  }
}
