import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import type { BillingHook, UsageRecord } from "./types.js";
import { BillingManager } from "./billing-manager.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function createUsageRecord(overrides: Partial<UsageRecord> = {}): UsageRecord {
  return Object.freeze({
    requestId: overrides.requestId ?? "req-1",
    tenantId: overrides.tenantId ?? "tenant-1",
    workspaceId: overrides.workspaceId ?? "ws-1",
    model: overrides.model ?? "gpt-4o",
    providerId: overrides.providerId ?? "openai",
    promptTokens: overrides.promptTokens ?? 100,
    completionTokens: overrides.completionTokens ?? 50,
    totalTokens: overrides.totalTokens ?? 150,
    durationMs: overrides.durationMs ?? 320,
    timestamp: overrides.timestamp ?? "2025-07-16T12:00:00.000Z"
  });
}

function createSpyHook(): BillingHook & { calls: UsageRecord[] } {
  const calls: UsageRecord[] = [];
  return {
    calls,
    onRequestComplete: async (usage: UsageRecord) => {
      calls.push(usage);
    }
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

void describe("BillingManager", () => {
  // -----------------------------------------------------------------------
  // registerHook / unregisterHook
  // -----------------------------------------------------------------------

  void describe("registerHook", () => {
    void it("registers a hook that can be invoked later", async () => {
      const manager = new BillingManager({
        hooks: [],
        rateCards: [],
        enabled: true
      });
      const hook = createSpyHook();
      manager.registerHook("test", hook);

      await manager.recordUsage(createUsageRecord());

      assert.equal(hook.calls.length, 1);
    });

    void it("overwrites a hook registered under the same name", async () => {
      const manager = new BillingManager({
        hooks: [],
        rateCards: [],
        enabled: true
      });
      const hook1 = createSpyHook();
      const hook2 = createSpyHook();

      manager.registerHook("test", hook1);
      manager.registerHook("test", hook2);

      await manager.recordUsage(createUsageRecord());

      assert.equal(hook1.calls.length, 0);
      assert.equal(hook2.calls.length, 1);
    });
  });

  void describe("unregisterHook", () => {
    void it("removes a registered hook so it is no longer called", async () => {
      const manager = new BillingManager({
        hooks: [],
        rateCards: [],
        enabled: true
      });
      const hook = createSpyHook();
      manager.registerHook("test", hook);

      await manager.recordUsage(createUsageRecord());
      assert.equal(hook.calls.length, 1);

      manager.unregisterHook("test");

      await manager.recordUsage(createUsageRecord());
      assert.equal(hook.calls.length, 1); // unchanged
    });

    void it("silently ignores unregistering a name that was never registered", () => {
      const manager = new BillingManager({
        hooks: [],
        rateCards: [],
        enabled: true
      });
      // Should not throw
      manager.unregisterHook("nonexistent");
    });
  });

  // -----------------------------------------------------------------------
  // recordUsage
  // -----------------------------------------------------------------------

  void describe("recordUsage", () => {
    void it("invokes all registered hooks with the usage record", async () => {
      const manager = new BillingManager({
        hooks: [],
        rateCards: [],
        enabled: true
      });
      const hook1 = createSpyHook();
      const hook2 = createSpyHook();
      manager.registerHook("hook-1", hook1);
      manager.registerHook("hook-2", hook2);

      const usage = createUsageRecord({ requestId: "req-42" });
      await manager.recordUsage(usage);

      assert.equal(hook1.calls.length, 1);
      assert.equal(hook2.calls.length, 1);
      assert.equal(hook1.calls[0]!.requestId, "req-42");
      assert.equal(hook2.calls[0]!.requestId, "req-42");
    });

    void it("does not invoke hooks when billing is disabled", async () => {
      const manager = new BillingManager({
        hooks: [],
        rateCards: [],
        enabled: false
      });
      const hook = createSpyHook();
      manager.registerHook("test", hook);

      await manager.recordUsage(createUsageRecord());

      assert.equal(hook.calls.length, 0);
    });

    void it("stores the usage record accessible via getUsage", async () => {
      const manager = new BillingManager({
        hooks: [],
        rateCards: [],
        enabled: true
      });

      const usage = createUsageRecord({ tenantId: "tenant-A" });
      await manager.recordUsage(usage);

      const records = manager.getUsage("tenant-A");
      assert.equal(records.length, 1);
      assert.equal(records[0]!.requestId, "req-1");
    });

    void it("returns an immutable array from getUsage", async () => {
      const manager = new BillingManager({
        hooks: [],
        rateCards: [],
        enabled: true
      });

      await manager.recordUsage(createUsageRecord({ tenantId: "tenant-A" }));

      const records = manager.getUsage("tenant-A");
      assert.throws(() => {
        (records as UsageRecord[]).push({} as UsageRecord);
      }, /Cannot add property/);
    });

    void it("returns empty array for tenant with no records", () => {
      const manager = new BillingManager({
        hooks: [],
        rateCards: [],
        enabled: true
      });

      const records = manager.getUsage("nonexistent");
      assert.equal(records.length, 0);
    });
  });

  // -----------------------------------------------------------------------
  // estimateCost
  // -----------------------------------------------------------------------

  void describe("estimateCost", () => {
    void it("calculates cost using a matching rate card", () => {
      const manager = new BillingManager({
        hooks: [],
        rateCards: [
          { model: "gpt-4o", costPer1KTokens: 0.005, costPer1KTokensOutput: 0.015, provider: "openai" }
        ],
        enabled: true
      });

      // 1000 input tokens => 1000/1000 * 0.005 = 0.005
      // 2000 output tokens => 2000/1000 * 0.015 = 0.03
      const estimate = manager.estimateCost("gpt-4o", 1000, 2000);

      assert.equal(estimate.inputCost, 0.005);
      assert.equal(estimate.outputCost, 0.03);
      assert.equal(estimate.totalCost, 0.035);
      assert.equal(estimate.currency, "USD");
    });

    void it("returns zero cost for an unknown model", () => {
      const manager = new BillingManager({
        hooks: [],
        rateCards: [
          { model: "gpt-4o", costPer1KTokens: 0.005, costPer1KTokensOutput: 0.015, provider: "openai" }
        ],
        enabled: true
      });

      const estimate = manager.estimateCost("unknown-model", 1000, 500);

      assert.equal(estimate.inputCost, 0);
      assert.equal(estimate.outputCost, 0);
      assert.equal(estimate.totalCost, 0);
      assert.equal(estimate.currency, "USD");
    });

    void it("returns zero cost when no rate cards are configured", () => {
      const manager = new BillingManager({
        hooks: [],
        rateCards: [],
        enabled: true
      });

      const estimate = manager.estimateCost("gpt-4o", 100, 50);

      assert.equal(estimate.totalCost, 0);
    });

    void it("produces a frozen CostEstimate", () => {
      const manager = new BillingManager({
        hooks: [],
        rateCards: [
          { model: "gpt-4o", costPer1KTokens: 0.005, costPer1KTokensOutput: 0.015, provider: "openai" }
        ],
        enabled: true
      });

      const estimate = manager.estimateCost("gpt-4o", 100, 50);
      assert.ok(Object.isFrozen(estimate));
    });
  });

  // -----------------------------------------------------------------------
  // Integration: hooks + usage storage
  // -----------------------------------------------------------------------

  void describe("integration", () => {
    void it("stores multiple records for the same tenant", async () => {
      const manager = new BillingManager({
        hooks: [],
        rateCards: [],
        enabled: true
      });

      await manager.recordUsage(createUsageRecord({ tenantId: "t-1", requestId: "r-1" }));
      await manager.recordUsage(createUsageRecord({ tenantId: "t-1", requestId: "r-2" }));
      await manager.recordUsage(createUsageRecord({ tenantId: "t-1", requestId: "r-3" }));

      const records = manager.getUsage("t-1");
      assert.equal(records.length, 3);
    });

    void it("isolates records by tenant", async () => {
      const manager = new BillingManager({
        hooks: [],
        rateCards: [],
        enabled: true
      });

      await manager.recordUsage(createUsageRecord({ tenantId: "t-1" }));
      await manager.recordUsage(createUsageRecord({ tenantId: "t-2" }));

      assert.equal(manager.getUsage("t-1").length, 1);
      assert.equal(manager.getUsage("t-2").length, 1);
      assert.equal(manager.getUsage("t-3").length, 0);
    });

    void it("calls hooks in registration order", async () => {
      const order: string[] = [];
      const hookA: BillingHook = {
        onRequestComplete: async () => { order.push("a"); }
      };
      const hookB: BillingHook = {
        onRequestComplete: async () => { order.push("b"); }
      };

      const manager = new BillingManager({
        hooks: [],
        rateCards: [],
        enabled: true
      });
      manager.registerHook("a", hookA);
      manager.registerHook("b", hookB);

      await manager.recordUsage(createUsageRecord());

      assert.deepEqual(order, ["a", "b"]);
    });
  });
});
