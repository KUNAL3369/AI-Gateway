import { describe, it } from "node:test";
import assert from "node:assert/strict";

import type { EventBus } from "../application/ports/event-bus.js";
import type { SecurityEventMap } from "./events.js";
import type { QuotaConfig, QuotaLimit, QuotaScope, QuotaWindow } from "./types.js";
import { QuotaManager } from "./quota-manager.js";
import { createInProcessEventBus } from "../application/ports/event-bus.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeLimit(overrides: Partial<QuotaLimit> = {}): QuotaLimit {
  return {
    id: "limit-1",
    scope: "global",
    window: "daily",
    maxValue: 100,
    ...overrides
  };
}

function makeConfig(limits: QuotaLimit[] = []): QuotaConfig {
  return {
    enabled: true,
    limits
  };
}

function makeEventBus(): EventBus<SecurityEventMap> {
  return createInProcessEventBus<SecurityEventMap>();
}

// ---------------------------------------------------------------------------
// QuotaManager
// ---------------------------------------------------------------------------

describe("QuotaManager", () => {
  describe("checkQuota", () => {
    it("allows when quota is disabled", async () => {
      const qm = new QuotaManager({ enabled: false, limits: [] });
      const result = await qm.checkQuota("global", "test");
      assert.ok(result.allowed);
      assert.equal(result.limit, Infinity);
    });

    it("allows when under the limit", async () => {
      const limits = [makeLimit({ maxValue: 100 })];
      const qm = new QuotaManager(makeConfig(limits));
      const result = await qm.checkQuota("global", "test");
      assert.ok(result.allowed);
      assert.equal(result.remaining, 100);
    });

    it("denies when over the limit", async () => {
      const limits = [makeLimit({ id: "q1", scope: "global", window: "daily", maxValue: 5, currentValue: 5 })];
      const qm = new QuotaManager(makeConfig(limits));
      const result = await qm.checkQuota("global", "test");
      assert.ok(!result.allowed);
      assert.equal(result.remaining, 0);
      assert.equal(result.exceededLimits.length, 1);
    });

    it("respects scope-specific limits", async () => {
      const limits = [
        makeLimit({ id: "global-1", scope: "global", window: "daily", maxValue: 100 }),
        makeLimit({ id: "key-1", scope: "key", scopeId: "api-key-1", window: "daily", maxValue: 10, currentValue: 10 })
      ];
      const qm = new QuotaManager(makeConfig(limits));

      // Key-specific limit is exceeded
      const result = await qm.checkQuota("key", "api-key-1");
      assert.ok(!result.allowed);
      assert.equal(result.exceededLimits.length, 1);
    });

    it("ignores scope-specific limits for different scopeIds", async () => {
      const limits = [
        makeLimit({ id: "key-1", scope: "key", scopeId: "api-key-1", window: "daily", maxValue: 5, currentValue: 5 })
      ];
      const qm = new QuotaManager(makeConfig(limits));

      // Different key should not hit the limit
      const result = await qm.checkQuota("key", "api-key-2");
      assert.ok(result.allowed);
    });
  });

  describe("incrementUsage", () => {
    it("increments usage for applicable limits", async () => {
      const limits = [makeLimit({ id: "q1", scope: "global", window: "daily", maxValue: 10 })];
      const qm = new QuotaManager(makeConfig(limits));

      await qm.incrementUsage("global", "test");
      await qm.incrementUsage("global", "test", 3);

      const result = await qm.checkQuota("global", "test");
      assert.equal(result.current, 4);
      assert.equal(result.remaining, 6);
    });

    it("triggers exceeded after incrementing past the limit", async () => {
      const limits = [makeLimit({ id: "q1", scope: "global", window: "daily", maxValue: 3 })];
      const qm = new QuotaManager(makeConfig(limits));

      await qm.incrementUsage("global", "test", 3);
      const result = await qm.checkQuota("global", "test");
      assert.ok(!result.allowed);
    });
  });

  describe("getUsage", () => {
    it("returns 0 for unused quota", async () => {
      const limits = [makeLimit({ id: "q1", scope: "global", window: "daily", maxValue: 100 })];
      const qm = new QuotaManager(makeConfig(limits));
      assert.equal(qm.getUsage("global", "test"), 0);
    });

    it("returns current usage after increments", async () => {
      const limits = [makeLimit({ id: "q1", scope: "global", window: "daily", maxValue: 100 })];
      const qm = new QuotaManager(makeConfig(limits));

      await qm.incrementUsage("global", "test", 7);
      assert.equal(qm.getUsage("global", "test"), 7);
    });
  });

  describe("reset", () => {
    it("resets all quota state", async () => {
      const limits = [makeLimit({ id: "q1", scope: "global", window: "daily", maxValue: 100 })];
      const qm = new QuotaManager(makeConfig(limits));

      await qm.incrementUsage("global", "test", 50);

      const before = await qm.checkQuota("global", "test");
      assert.equal(before.current, 50);

      await qm.reset();

      const after = await qm.checkQuota("global", "test");
      assert.equal(after.current, 0);
    });
  });

  describe("event publishing", () => {
    it("publishes QuotaExceeded when limit exceeded", async () => {
      const bus = makeEventBus();
      const limits = [makeLimit({ id: "q1", scope: "global", window: "daily", maxValue: 2, currentValue: 2 })];
      const qm = new QuotaManager(makeConfig(limits), bus);

      const events: SecurityEventMap["QuotaExceeded"][] = [];
      bus.subscribe("QuotaExceeded", (e) => { events.push(e); });

      await qm.checkQuota("global", "test");
      assert.equal(events.length, 1);
      assert.equal(events[0]!.payload.identityId, "test");
      assert.equal(events[0]!.payload.limit, 2);
    });

    it("does not publish QuotaExceeded when under limit", async () => {
      const bus = makeEventBus();
      const limits = [makeLimit({ id: "q1", scope: "global", window: "daily", maxValue: 100 })];
      const qm = new QuotaManager(makeConfig(limits), bus);

      const events: SecurityEventMap["QuotaExceeded"][] = [];
      bus.subscribe("QuotaExceeded", (e) => { events.push(e); });

      await qm.checkQuota("global", "test");
      assert.equal(events.length, 0);
    });
  });
});
