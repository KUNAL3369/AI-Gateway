// ---------------------------------------------------------------------------
// AIGateway Core — Rate card resolver
// ---------------------------------------------------------------------------

import type { CostEstimate, RateCard } from "./types.js";

const DEFAULT_CURRENCY = "USD";

/**
 * Resolves rate cards for model+provider combinations and computes
 * cost estimates from token counts.
 */
export class RateCardResolver {
  private readonly rateCards: readonly RateCard[];

  public constructor(rateCards: readonly RateCard[]) {
    this.rateCards = rateCards;
  }

  /**
   * Find the rate card matching the given model and provider.
   * Returns undefined when no matching card exists.
   */
  public resolve(model: string, provider: string): RateCard | undefined {
    return this.rateCards.find(
      (card) => card.model === model && card.provider === provider
    );
  }

  /**
   * Calculate a cost estimate for the given token counts using the
   * matching rate card. Returns a zero-cost estimate when no card
   * matches.
   */
  public estimateCost(
    model: string,
    provider: string,
    promptTokens: number,
    completionTokens: number
  ): CostEstimate {
    const card = this.resolve(model, provider);

    if (card === undefined) {
      return Object.freeze({
        inputCost: 0,
        outputCost: 0,
        totalCost: 0,
        currency: DEFAULT_CURRENCY
      });
    }

    const inputCost = (promptTokens / 1_000) * card.costPer1KTokens;
    const outputCost = (completionTokens / 1_000) * card.costPer1KTokensOutput;

    return Object.freeze({
      inputCost: roundToFourDecimals(inputCost),
      outputCost: roundToFourDecimals(outputCost),
      totalCost: roundToFourDecimals(inputCost + outputCost),
      currency: DEFAULT_CURRENCY
    });
  }
}

function roundToFourDecimals(value: number): number {
  return Math.round(value * 10_000) / 10_000;
}
