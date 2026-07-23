import { describe, it } from "node:test";
import assert from "node:assert/strict";

import type { RateCard } from "./types.js";
import { RateCardResolver } from "./rate-card-resolver.js";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const RATE_CARDS: readonly RateCard[] = [
  { model: "gpt-4o", costPer1KTokens: 0.005, costPer1KTokensOutput: 0.015, provider: "openai" },
  { model: "claude-3-opus", costPer1KTokens: 0.015, costPer1KTokensOutput: 0.075, provider: "anthropic" },
  { model: "gpt-4o", costPer1KTokens: 0.006, costPer1KTokensOutput: 0.018, provider: "azure" }
];

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

void describe("RateCardResolver", () => {
  // -----------------------------------------------------------------------
  // resolve
  // -----------------------------------------------------------------------

  void describe("resolve", () => {
    void it("returns the matching rate card for model and provider", () => {
      const resolver = new RateCardResolver(RATE_CARDS);

      const card = resolver.resolve("gpt-4o", "openai");
      assert.notEqual(card, undefined);
      assert.equal(card!.costPer1KTokens, 0.005);
      assert.equal(card!.costPer1KTokensOutput, 0.015);
    });

    void it("returns a different card when provider differs", () => {
      const resolver = new RateCardResolver(RATE_CARDS);

      const card = resolver.resolve("gpt-4o", "azure");
      assert.notEqual(card, undefined);
      assert.equal(card!.costPer1KTokens, 0.006);
      assert.equal(card!.costPer1KTokensOutput, 0.018);
    });

    void it("returns undefined for an unknown model", () => {
      const resolver = new RateCardResolver(RATE_CARDS);

      const card = resolver.resolve("unknown-model", "openai");
      assert.equal(card, undefined);
    });

    void it("returns undefined for an unknown provider", () => {
      const resolver = new RateCardResolver(RATE_CARDS);

      const card = resolver.resolve("gpt-4o", "unknown-provider");
      assert.equal(card, undefined);
    });

    void it("returns undefined when rate cards list is empty", () => {
      const resolver = new RateCardResolver([]);

      const card = resolver.resolve("gpt-4o", "openai");
      assert.equal(card, undefined);
    });
  });

  // -----------------------------------------------------------------------
  // estimateCost
  // -----------------------------------------------------------------------

  void describe("estimateCost", () => {
    void it("calculates correct costs for a matching card", () => {
      const resolver = new RateCardResolver(RATE_CARDS);

      // gpt-4o @ openai: input=0.005/1k, output=0.015/1k
      // 1000 input tokens => 1000/1000 * 0.005 = 0.005
      // 2000 output tokens => 2000/1000 * 0.015 = 0.030
      const estimate = resolver.estimateCost("gpt-4o", "openai", 1000, 2000);

      assert.equal(estimate.inputCost, 0.005);
      assert.equal(estimate.outputCost, 0.03);
      assert.equal(estimate.totalCost, 0.035);
      assert.equal(estimate.currency, "USD");
    });

    void it("handles fractional token costs correctly", () => {
      const resolver = new RateCardResolver(RATE_CARDS);

      // 500 input tokens => 500/1000 * 0.005 = 0.0025
      // 300 output tokens => 300/1000 * 0.015 = 0.0045
      const estimate = resolver.estimateCost("gpt-4o", "openai", 500, 300);

      assert.equal(estimate.inputCost, 0.0025);
      assert.equal(estimate.outputCost, 0.0045);
      assert.equal(estimate.totalCost, 0.007);
    });

    void it("returns zero-cost estimate for unknown model", () => {
      const resolver = new RateCardResolver(RATE_CARDS);

      const estimate = resolver.estimateCost("unknown", "openai", 1000, 500);

      assert.equal(estimate.inputCost, 0);
      assert.equal(estimate.outputCost, 0);
      assert.equal(estimate.totalCost, 0);
      assert.equal(estimate.currency, "USD");
    });

    void it("returns zero-cost estimate for unknown provider", () => {
      const resolver = new RateCardResolver(RATE_CARDS);

      const estimate = resolver.estimateCost("gpt-4o", "unknown", 1000, 500);

      assert.equal(estimate.totalCost, 0);
    });

    void it("returns zero-cost estimate when no rate cards exist", () => {
      const resolver = new RateCardResolver([]);

      const estimate = resolver.estimateCost("gpt-4o", "openai", 1000, 500);

      assert.equal(estimate.totalCost, 0);
    });

    void it("returns zero-cost estimate for zero tokens", () => {
      const resolver = new RateCardResolver(RATE_CARDS);

      const estimate = resolver.estimateCost("gpt-4o", "openai", 0, 0);

      assert.equal(estimate.inputCost, 0);
      assert.equal(estimate.outputCost, 0);
      assert.equal(estimate.totalCost, 0);
    });

    void it("returns a frozen CostEstimate", () => {
      const resolver = new RateCardResolver(RATE_CARDS);

      const estimate = resolver.estimateCost("gpt-4o", "openai", 100, 50);
      assert.ok(Object.isFrozen(estimate));
    });
  });
});
