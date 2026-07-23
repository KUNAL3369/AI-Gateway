/**
 * Comprehensive tests for the multi-dimensional routing engine.
 *
 * Covers:
 * - ScoringEngine with multiple dimensions
 * - SmartRouterStrategy integration with the SchedulingStrategy interface
 * - All 8 scoring dimensions individually
 * - Explanation builder
 * - Routing analytics
 * - Trackers (LatencyTracker, QuotaTracker, StickinessTracker, AdaptiveTracker)
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";

import type { AccountReadModel } from "../account-manager/read-models.js";
import type { AccountStatus } from "../domain/account/index.js";

import { ScoringEngine, SmartRouterStrategy, buildSmartRouter } from "./engine.js";
import { RoutingAnalytics } from "./analytics.js";
import { ExplanationBuilder } from "./explanation.js";
import type { ScoringDimension, DimensionScoreResult, RoutingContext } from "./types.js";
import { DEFAULT_ROUTING_DIMENSIONS_CONFIG } from "./types.js";

import { LatencyTracker, LatencyDimension } from "./dimensions/latency.js";
import { CostDimension } from "./dimensions/cost.js";
import { HealthDimension } from "./dimensions/health.js";
import { QuotaTracker, QuotaDimension } from "./dimensions/quota.js";
import { CapabilityDimension } from "./dimensions/capability.js";
import { WeightDimension } from "./dimensions/weight.js";
import { StickinessTracker, StickyDimension } from "./dimensions/sticky.js";
import { AdaptiveTracker, AdaptiveDimension } from "./dimensions/adaptive.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeAccount(
  overrides: Partial<AccountReadModel> & { id: string }
): AccountReadModel {
  return Object.freeze({
    providerId: "test-provider",
    label: `Account ${overrides.id}`,
    apiKeyRef: "ref://test",
    priority: 10,
    weight: 1,
    enabled: true,
    status: "ACTIVE" as AccountStatus,
    successCount: 0,
    failureCount: 0,
    lastUsedAt: new Date().toISOString(),
    ...overrides
  });
}

const ALICE = makeAccount({ id: "alice", weight: 10, status: "ACTIVE", successCount: 95, failureCount: 5 });
const BOB = makeAccount({ id: "bob", weight: 5, status: "ACTIVE", successCount: 80, failureCount: 20 });
const CHARLIE = makeAccount({ id: "charlie", weight: 1, status: "DEGRADED" });

// ===========================================================================
// Dimension Tests
// ===========================================================================

describe("LatencyDimension", () => {
  it("returns neutral score (50) with insufficient data", () => {
    const tracker = new LatencyTracker();
    const dim = new LatencyDimension({ latencyTracker: tracker });
    const result = dim.score(ALICE, { requestId: "", model: "" });
    assert.equal(result.score, 50);
    assert.ok(result.explanation.includes("Insufficient"));
  });

  it("returns 100 when p95 is within target", () => {
    const tracker = new LatencyTracker();
    const dim = new LatencyDimension({ latencyTracker: tracker, targetLatencyMs: 500 });

    for (let i = 0; i < 10; i++) {
      tracker.record("alice", 100 + i);
    }

    const result = dim.score(ALICE, { requestId: "", model: "" });
    assert.equal(result.score, 100);
    assert.ok(result.explanation.includes("within target"));
  });

  it("returns 0 when p95 exceeds max", () => {
    const tracker = new LatencyTracker();
    const dim = new LatencyDimension({ latencyTracker: tracker, targetLatencyMs: 500, maxLatencyMs: 1000 });

    for (let i = 0; i < 10; i++) {
      tracker.record("alice", 2000 + i);
    }

    const result = dim.score(ALICE, { requestId: "", model: "" });
    assert.equal(result.score, 0);
    assert.ok(result.explanation.includes("exceeds maximum"));
  });
});

describe("LatencyTracker", () => {
  it("records and retrieves latency samples", () => {
    const tracker = new LatencyTracker();
    tracker.record("alice", 100);
    tracker.record("alice", 200);
    tracker.record("alice", 300);

    assert.equal(tracker.sampleCount("alice"), 3);
    assert.ok(tracker.getP50("alice") !== undefined);
    assert.ok(tracker.getP95("alice") !== undefined);
    assert.equal(tracker.getMean("alice")! as number, 200);
  });

  it("returns undefined for accounts with no samples", () => {
    const tracker = new LatencyTracker();
    assert.equal(tracker.getP50("nonexistent"), undefined);
    assert.equal(tracker.sampleCount("nonexistent"), 0);
  });

  it("clears all samples", () => {
    const tracker = new LatencyTracker();
    tracker.record("alice", 100);
    tracker.clear();
    assert.equal(tracker.sampleCount("alice"), 0);
  });
});

describe("CostDimension", () => {
  it("returns 100 for very cheap account", () => {
    const dim = new CostDimension({ costMap: { alice: 0.1 }, idealCost: 0.5 });
    const result = dim.score(ALICE, { requestId: "", model: "" });
    assert.equal(result.score, 100);
  });

  it("returns 0 for very expensive account", () => {
    const dim = new CostDimension({ costMap: { alice: 20 }, idealCost: 0.5, maxCost: 10 });
    const result = dim.score(ALICE, { requestId: "", model: "" });
    assert.equal(result.score, 0);
  });

  it("returns intermediate score for mid-range cost", () => {
    const dim = new CostDimension({ costMap: { alice: 3 }, idealCost: 0.5, maxCost: 10 });
    const result = dim.score(ALICE, { requestId: "", model: "" });
    assert.ok(result.score > 0 && result.score < 100);
  });

  it("uses default cost when no costMap entry exists", () => {
    const dim = new CostDimension({ defaultCost: 1.0, idealCost: 0.5 });
    const result = dim.score(ALICE, { requestId: "", model: "" });
    assert.ok(typeof result.score === "number");
  });
});

describe("HealthDimension", () => {
  it("returns 0 for fatal statuses", () => {
    const dim = new HealthDimension();
    const accounts = [
      makeAccount({ id: "c1", status: "CIRCUIT_OPEN" }),
      makeAccount({ id: "c2", status: "INVALID_CREDENTIALS" }),
      makeAccount({ id: "c3", status: "QUOTA_EXHAUSTED" }),
      makeAccount({ id: "c4", status: "DISABLED" })
    ];

    for (const acc of accounts) {
      const result = dim.score(acc, { requestId: "", model: "" });
      assert.equal(result.score, 0, `Expected 0 for ${acc.status}`);
    }
  });

  it("returns 20 for degraded statuses", () => {
    const dim = new HealthDimension();
    const degraded = makeAccount({ id: "d1", status: "DEGRADED" });
    const result = dim.score(degraded, { requestId: "", model: "" });
    assert.equal(result.score, 20);
  });

  it("returns 80+ for healthy active accounts", () => {
    const dim = new HealthDimension();
    const healthy = makeAccount({ id: "h1", status: "ACTIVE", successCount: 100, failureCount: 2 });
    const result = dim.score(healthy, { requestId: "", model: "" });
    assert.ok(result.score >= 80, `Expected >= 80, got ${result.score}`);
  });

  it("returns lower score for high failure count", () => {
    const dim = new HealthDimension({ failureThreshold: 5 });
    const failing = makeAccount({ id: "f1", status: "ACTIVE", successCount: 50, failureCount: 10 });
    const result = dim.score(failing, { requestId: "", model: "" });
    assert.ok(result.score < 100, `Expected < 100 for high failures, got ${result.score}`);
  });
});

describe("QuotaDimension", () => {
  it("returns neutral score when no quota configured", () => {
    const tracker = new QuotaTracker();
    const dim = new QuotaDimension({ quotaTracker: tracker });
    const result = dim.score(ALICE, { requestId: "", model: "" });
    assert.equal(result.score, 50);
  });

  it("returns 100 when quota is well within limits", () => {
    const tracker = new QuotaTracker();
    tracker.setLimit("alice", 100, 60_000);
    tracker.recordUsage("alice");
    tracker.recordUsage("alice");

    const dim = new QuotaDimension({ quotaTracker: tracker, warningThreshold: 0.7 });
    const result = dim.score(ALICE, { requestId: "", model: "" });
    assert.equal(result.score, 100);
  });

  it("returns 0 when quota is exhausted", () => {
    const tracker = new QuotaTracker();
    tracker.setLimit("alice", 3, 60_000);

    for (let i = 0; i < 3; i++) tracker.recordUsage("alice");

    const dim = new QuotaDimension({ quotaTracker: tracker });
    const result = dim.score(ALICE, { requestId: "", model: "" });
    assert.equal(result.score, 0);
  });
});

describe("QuotaTracker", () => {
  it("tracks usage and enforces limits", () => {
    const tracker = new QuotaTracker();
    tracker.setLimit("alice", 5, 60_000);

    for (let i = 0; i < 5; i++) {
      assert.ok(tracker.recordUsage("alice"), `Request ${i + 1} should be within limits`);
    }

    assert.equal(tracker.recordUsage("alice"), false, "6th request should exceed limit");
  });

  it("returns undefined for untracked accounts", () => {
    const tracker = new QuotaTracker();
    assert.equal(tracker.getState("nonexistent"), undefined);
  });
});

describe("CapabilityDimension", () => {
  it("returns 100 when no capabilities required", () => {
    const dim = new CapabilityDimension({ accountCapabilities: { alice: ["streaming"] } });
    const result = dim.score(ALICE, { requestId: "", model: "" });
    assert.equal(result.score, 100);
  });

  it("returns 100 when all required capabilities are supported", () => {
    const dim = new CapabilityDimension({ accountCapabilities: { alice: ["streaming", "vision", "function_calling"] } });
    const result = dim.score(ALICE, { requestId: "", model: "", capabilities: ["streaming", "vision"] });
    assert.equal(result.score, 100);
  });

  it("returns 0 in strict mode when capabilities are missing", () => {
    const dim = new CapabilityDimension({ accountCapabilities: { alice: ["streaming"] }, strict: true });
    const result = dim.score(ALICE, { requestId: "", model: "", capabilities: ["streaming", "vision"] });
    assert.equal(result.score, 0);
  });

  it("returns partial score in non-strict mode", () => {
    const dim = new CapabilityDimension({ accountCapabilities: { alice: ["streaming"] }, strict: false });
    const result = dim.score(ALICE, { requestId: "", model: "", capabilities: ["streaming", "vision"] });
    assert.ok(result.score > 0 && result.score < 100);
  });
});

describe("WeightDimension", () => {
  it("returns 0 for zero weight", () => {
    const dim = new WeightDimension();
    const zeroWeight = makeAccount({ id: "z", weight: 0 });
    const result = dim.score(zeroWeight, { requestId: "", model: "" });
    assert.equal(result.score, 0);
  });

  it("returns positive score for positive weight", () => {
    const dim = new WeightDimension();
    const result = dim.score(ALICE, { requestId: "", model: "" });
    assert.ok(result.score > 0);
    assert.ok(result.score <= 100);
  });
});

describe("StickyDimension", () => {
  it("returns neutral score when no identity is available", () => {
    const tracker = new StickinessTracker();
    const dim = new StickyDimension({ stickinessTracker: tracker });
    const result = dim.score(ALICE, { requestId: "", model: "" });
    assert.equal(result.score, 50);
  });

  it("returns boosted score for previously used account", () => {
    const tracker = new StickinessTracker();
    tracker.record("user:user1", "alice");
    const dim = new StickyDimension({ stickinessTracker: tracker, stickinessBoost: 30 });
    const result = dim.score(ALICE, { requestId: "", model: "", userId: "user1" });
    assert.equal(result.score, 80); // 50 + 30
  });

  it("returns low score for non-sticky account when one exists", () => {
    const tracker = new StickinessTracker();
    tracker.record("user:user1", "bob");
    const dim = new StickyDimension({ stickinessTracker: tracker });
    const result = dim.score(ALICE, { requestId: "", model: "", userId: "user1" });
    assert.equal(result.score, 20);
  });
});

describe("AdaptiveDimension", () => {
  it("returns neutral score with insufficient data", () => {
    const tracker = new AdaptiveTracker();
    const dim = new AdaptiveDimension({ adaptiveTracker: tracker, minDataPoints: 5 });
    const result = dim.score(ALICE, { requestId: "", model: "" });
    assert.equal(result.score, 50);
  });

  it("returns higher score for successful track record", () => {
    const tracker = new AdaptiveTracker();
    for (let i = 0; i < 10; i++) tracker.recordOutcome("alice", true);

    const dim = new AdaptiveDimension({ adaptiveTracker: tracker, minDataPoints: 5 });
    const result = dim.score(ALICE, { requestId: "", model: "" });
    assert.ok(result.score > 50, `Expected > 50, got ${result.score}`);
  });

  it("returns lower score for failing track record", () => {
    const tracker = new AdaptiveTracker();
    for (let i = 0; i < 10; i++) tracker.recordOutcome("alice", false);

    const dim = new AdaptiveDimension({ adaptiveTracker: tracker, minDataPoints: 5 });
    const result = dim.score(ALICE, { requestId: "", model: "" });
    assert.ok(result.score < 50, `Expected < 50, got ${result.score}`);
  });
});

// ===========================================================================
// ScoringEngine Tests
// ===========================================================================

describe("ScoringEngine", () => {
  it("returns scored accounts sorted by total score descending", () => {
    const tracker = new LatencyTracker();
    for (let i = 0; i < 10; i++) tracker.record("alice", 50 + i);
    for (let i = 0; i < 10; i++) tracker.record("bob", 500 + i);

    const dimensions: ScoringDimension[] = [
      new LatencyDimension({ latencyTracker: tracker }),
      new HealthDimension(),
      new WeightDimension()
    ];

    const engine = new ScoringEngine({ dimensions });
    const scored = engine.score([ALICE, BOB, CHARLIE], { requestId: "", model: "" });

    assert.equal(scored.length, 3);
    // alice (low latency, active, weight 10) should score higher than charlie (degraded)
    assert.ok(scored.find((s) => s.accountId === "alice")!.totalScore >= scored.find((s) => s.accountId === "charlie")!.totalScore);
  });

  it("respects dimension enable/disable via config", () => {
    const dimensions: ScoringDimension[] = [new HealthDimension()];
    const config = {
      ...DEFAULT_ROUTING_DIMENSIONS_CONFIG,
      health: { enabled: false, weight: 0 }
    };

    const engine = new ScoringEngine({ config, dimensions });
    const scored = engine.score([ALICE], { requestId: "", model: "" });

    // With health disabled, there are no active dimensions
    assert.equal(scored.length, 1);
    // Per-dimension breakdown should show only if dimensions were active
    assert.equal(scored[0]!.dimensions.length, 0);
  });

  it("assigns precise dimension scores and weighted scores", () => {
    const dim: ScoringDimension = {
      name: "test",
      score: () => ({ score: 75, explanation: "test dim" })
    };

    const engine = new ScoringEngine({
      dimensions: [dim],
      config: { ...DEFAULT_ROUTING_DIMENSIONS_CONFIG, health: { enabled: true, weight: 0.25 } }
    });

    const scored = engine.score([ALICE], { requestId: "", model: "" });
    const result = scored[0]!;

    assert.equal(result.dimensions.length, 1);
    assert.equal(result.dimensions[0]!.score, 75);
    assert.equal(result.dimensions[0]!.weight, 0.25);
    assert.equal(result.dimensions[0]!.weightedScore, (75 / 100) * (0.25 * 100));
  });

  it("handles empty candidates", () => {
    const engine = new ScoringEngine({ dimensions: [] });
    const scored = engine.score([], { requestId: "", model: "" });
    assert.equal(scored.length, 0);
  });

  it("handles zero active dimensions", () => {
    const engine = new ScoringEngine({ dimensions: [] });
    const scored = engine.score([ALICE, BOB], { requestId: "", model: "" });
    assert.equal(scored.length, 2);
    assert.equal(scored[0]!.totalScore, 0);
    assert.equal(scored[0]!.dimensions.length, 0);
  });
});

// ===========================================================================
// SmartRouterStrategy Tests
// ===========================================================================

describe("SmartRouterStrategy", () => {
  it("selects the highest-scoring account", () => {
    const dim: ScoringDimension = {
      name: "test",
      score: (account) => ({ score: account.id === "alice" ? 90 : 50, explanation: `${account.id} test` })
    };

    const engine = new ScoringEngine({ dimensions: [dim] });
    const strategy = new SmartRouterStrategy({ engine });
    const result = strategy.select([ALICE, BOB]);

    assert.equal(result.account, "alice");
    assert.ok(result.score > 0);
    assert.ok(result.reason.length > 0);
  });

  it("returns empty account when no eligible candidates remain", () => {
    const dim: ScoringDimension = {
      name: "test",
      score: () => ({ score: 0, explanation: "all fail" })
    };

    const engine = new ScoringEngine({ dimensions: [dim] });
    const strategy = new SmartRouterStrategy({ engine });
    const result = strategy.select([]);

    assert.equal(result.account, "");
    assert.equal(result.score, 0);
    assert.ok(result.reason.includes("No eligible"));
  });

  it("includes dimension scores in metadata", () => {
    const dim: ScoringDimension = {
      name: "health",
      score: () => ({ score: 85, explanation: "healthy" })
    };

    const engine = new ScoringEngine({ dimensions: [dim] });
    const strategy = new SmartRouterStrategy({ engine });
    const result = strategy.select([ALICE]);

    assert.equal(result.account, "alice");
    assert.ok(result.metadata !== undefined);
    const meta = result.metadata as Record<string, unknown>;
    assert.ok(typeof meta.dimensionScores === "object");
  });

  it("implements SchedulingStrategy interface with name 'smart_router'", () => {
    const engine = new ScoringEngine({ dimensions: [] });
    const strategy = new SmartRouterStrategy({ engine });
    assert.equal(strategy.name, "smart_router");
  });

  it("can select when capabilities are required", () => {
    const dim: ScoringDimension = {
      name: "test",
      score: () => ({ score: 80, explanation: "capable" })
    };

    const engine = new ScoringEngine({ dimensions: [dim] });
    const strategy = new SmartRouterStrategy({ engine });
    const result = strategy.select([ALICE, BOB], ["streaming"]);

    assert.equal(result.account, "alice");
    assert.ok(result.metadata !== undefined);
  });
});

// ===========================================================================
// ExplanationBuilder Tests
// ===========================================================================

describe("ExplanationBuilder", () => {
  it("generates a multi-line explanation string", () => {
    const decision = {
      requestId: "req-123",
      timestamp: new Date().toISOString(),
      model: "gpt-4",
      selectedAccount: "alice",
      scoredAccounts: [
        {
          accountId: "alice",
          totalScore: 85.5,
          maxPossibleScore: 100,
          dimensions: [
            { dimension: "health", score: 90, weight: 0.5, weightedScore: 45, explanation: "very healthy" },
            { dimension: "latency", score: 80, weight: 0.5, weightedScore: 40.5, explanation: "fast" }
          ],
          eligible: true
        },
        {
          accountId: "bob",
          totalScore: 60,
          maxPossibleScore: 100,
          dimensions: [],
          eligible: true
        }
      ],
      totalScore: 85.5,
      explanation: "",
      successful: undefined,
      latencyMs: undefined
    };

    const explanation = ExplanationBuilder.explain(decision);
    assert.ok(explanation.includes("req-123"));
    assert.ok(explanation.includes("alice"));
    assert.ok(explanation.includes("85.5"));
    assert.ok(explanation.includes("health"));
    assert.ok(explanation.includes("latency"));
    assert.ok(explanation.includes("bob"));
  });

  it("generates a short summary", () => {
    const decision = {
      requestId: "req-1",
      timestamp: new Date().toISOString(),
      model: "gpt-4",
      selectedAccount: "alice",
      scoredAccounts: [
        {
          accountId: "alice",
          totalScore: 85,
          maxPossibleScore: 100,
          dimensions: [{ dimension: "health", score: 90, weight: 0.5, weightedScore: 45, explanation: "good" }],
          eligible: true
        }
      ],
      totalScore: 85,
      explanation: "",
      successful: undefined,
      latencyMs: undefined
    };

    const summary = ExplanationBuilder.summarize(decision);
    assert.ok(summary.includes("gpt-4"));
    assert.ok(summary.includes("alice"));
    assert.ok(summary.includes("85"));
  });
});

// ===========================================================================
// RoutingAnalytics Tests
// ===========================================================================

describe("RoutingAnalytics", () => {
  function makeDecision(overrides: Partial<{
    selectedAccount: string;
    requestId: string;
    totalScore: number;
    successful: boolean | undefined;
    latencyMs: number | undefined;
  }>): import("./types.js").RoutingDecision {
    const top = makeAccount({ id: overrides.selectedAccount ?? "alice", weight: 10 });
    return {
      requestId: overrides.requestId ?? "req-1",
      timestamp: new Date().toISOString(),
      model: "gpt-4",
      selectedAccount: overrides.selectedAccount ?? "alice",
      scoredAccounts: [{
        accountId: overrides.selectedAccount ?? "alice",
        totalScore: overrides.totalScore ?? 85,
        maxPossibleScore: 100,
        dimensions: [{ dimension: "health", score: 85, weight: 0.5, weightedScore: 42.5, explanation: "good" }],
        eligible: true
      }],
      totalScore: overrides.totalScore ?? 85,
      explanation: "",
      successful: overrides.successful,
      latencyMs: overrides.latencyMs
    };
  }

  it("records and retrieves decisions newest-first", () => {
    const analytics = new RoutingAnalytics({ maxDecisions: 100 });
    analytics.record(makeDecision({ requestId: "req-1" }));
    analytics.record(makeDecision({ requestId: "req-2" }));

    const decisions = analytics.getDecisions();
    assert.equal(decisions.length, 2);
    assert.equal(decisions[0]!.requestId, "req-2"); // newest first
    assert.equal(decisions[1]!.requestId, "req-1");
  });

  it("enforces ring buffer max", () => {
    const analytics = new RoutingAnalytics({ maxDecisions: 3 });
    for (let i = 0; i < 10; i++) {
      analytics.record(makeDecision({ requestId: `req-${i}` }));
    }
    assert.equal(analytics.size, 3);
  });

  it("updates outcome by request ID", () => {
    const analytics = new RoutingAnalytics();
    analytics.record(makeDecision({ requestId: "req-1" }));
    analytics.record(makeDecision({ requestId: "req-2" }));

    const updated = analytics.updateOutcome("req-1", true, 200);
    assert.ok(updated);

    const decisions = analytics.getDecisions();
    const req1 = decisions.find((d) => d.requestId === "req-1");
    assert.ok(req1 !== undefined);
    assert.equal(req1!.successful, true);
    assert.equal(req1!.latencyMs, 200);
  });

  it("updateOutcome returns false for unknown request", () => {
    const analytics = new RoutingAnalytics();
    assert.equal(analytics.updateOutcome("unknown", true, 100), false);
  });

  it("computes analytics summary", () => {
    const analytics = new RoutingAnalytics();

    analytics.record(makeDecision({ requestId: "req-1", selectedAccount: "alice", totalScore: 85, successful: true, latencyMs: 100 }));
    analytics.record(makeDecision({ requestId: "req-2", selectedAccount: "bob", totalScore: 60, successful: false, latencyMs: 500 }));
    analytics.record(makeDecision({ requestId: "req-3", selectedAccount: "alice", totalScore: 90, successful: true, latencyMs: 150 }));

    const summary = analytics.getSummary();

    assert.equal(summary.totalDecisions, 3);
    assert.ok(summary.successRate > 0);
    assert.ok(summary.avgScore > 0);
    assert.ok(summary.topAccounts.length >= 2);
    assert.ok(summary.avgLatencyMs > 0);
  });

  it("getDecisionsForAccount filters correctly", () => {
    const analytics = new RoutingAnalytics();
    analytics.record(makeDecision({ requestId: "req-1", selectedAccount: "alice" }));
    analytics.record(makeDecision({ requestId: "req-2", selectedAccount: "bob" }));
    analytics.record(makeDecision({ requestId: "req-3", selectedAccount: "alice" }));

    const alice = analytics.getDecisionsForAccount("alice");
    assert.equal(alice.length, 2);

    const bob = analytics.getDecisionsForAccount("bob");
    assert.equal(bob.length, 1);
  });

  it("clears all decisions", () => {
    const analytics = new RoutingAnalytics();
    analytics.record(makeDecision({}));
    analytics.record(makeDecision({}));
    analytics.clear();
    assert.equal(analytics.size, 0);
  });
});

// ===========================================================================
// buildSmartRouter Factory Tests
// ===========================================================================

describe("buildSmartRouter", () => {
  it("creates a working SmartRouterStrategy with defaults", () => {
    const strategy = buildSmartRouter();
    assert.equal(strategy.name, "smart_router");

    const result = strategy.select([ALICE, BOB]);
    assert.ok(result.account.length > 0);
  });

  it("returns a selection result when no accounts", () => {
    const strategy = buildSmartRouter();
    const result = strategy.select([]);
    assert.equal(result.account, "");
  });

  it("accepts custom dimension config", () => {
    const analytics = new RoutingAnalytics();
    const strategy = buildSmartRouter({
      config: {
        ...DEFAULT_ROUTING_DIMENSIONS_CONFIG,
        health: { enabled: true, weight: 0.5 },
        capability: { enabled: true, weight: 0.5 }
      },
      analytics
    });

    const result = strategy.select([ALICE, BOB]);
    assert.equal(result.account, "alice");
    assert.ok(result.score > 0);
  });

  it("accepts external trackers", () => {
    const latencyTracker = new LatencyTracker();
    const strategy = buildSmartRouter({ latencyTracker });

    // No latency data yet — strategy still works
    const result = strategy.select([ALICE]);
    assert.equal(result.account, "alice");
  });
});
