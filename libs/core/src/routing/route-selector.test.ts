import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import type { GatewayEventMap } from "../domain/events/index.js";
import type { EventBus } from "../application/ports/event-bus.js";
import type { ProviderAccount } from "../domain/account/index.js";
import type { ProviderHealthSnapshot } from "../health/types.js";

import { RouteSelector } from "./route-selector.js";
import type { FallbackChain, RoutingConfig } from "./types.js";

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyEvent = { name: string; payload: any };

function createMockEventBus(): EventBus<GatewayEventMap> & { events: AnyEvent[] } {
  const events: AnyEvent[] = [];

  return {
    events,
    async publish(event: { name: string; payload: unknown }) {
      events.push({ name: event.name, payload: event.payload });
      return { event, listenerCount: 0, failures: [] };
    },
    subscribe() {
      return { unsubscribe() {} };
    },
    once() {
      return { unsubscribe() {} };
    },
    unsubscribe() {
      return false;
    },
    clear() {}
  } as EventBus<GatewayEventMap> & { events: AnyEvent[] };
}

function createAccount(overrides: Partial<ProviderAccount>): ProviderAccount {
  return {
    id: overrides.id ?? "acc-1",
    providerId: overrides.providerId ?? "openai",
    label: overrides.label ?? "Test Account",
    apiKeyRef: overrides.apiKeyRef ?? "key-ref",
    priority: overrides.priority ?? 5,
    weight: overrides.weight ?? 10,
    enabled: overrides.enabled ?? true,
    status: overrides.status ?? "ACTIVE"
  };
}

function createHealthSnapshot(
  overrides: Partial<ProviderHealthSnapshot> & { providerId: string }
): ProviderHealthSnapshot {
  return {
    status: overrides.status ?? "healthy",
    lastCheckedAt: overrides.lastCheckedAt ?? new Date(),
    lastHealthyAt: overrides.lastHealthyAt ?? new Date(),
    consecutiveFailures: overrides.consecutiveFailures ?? 0,
    consecutiveSuccesses: overrides.consecutiveSuccesses ?? 5,
    latencyMs: overrides.latencyMs ?? 100,
    error: overrides.error ?? undefined,
    ...overrides
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("RouteSelector", () => {
  let eventBus: ReturnType<typeof createMockEventBus>;

  beforeEach(() => {
    eventBus = createMockEventBus();
  });

  it("selects account with highest score", async () => {
    const selector = new RouteSelector({ eventBus });

    const accounts = [
      createAccount({ id: "low", weight: 1, priority: 10 }),
      createAccount({ id: "high", providerId: "openai", weight: 10, priority: 1 })
    ];

    const healthMap = new Map([
      ["openai", createHealthSnapshot({ providerId: "openai", status: "healthy" })]
    ]);

    const result = await selector.select(
      "req-1",
      "gpt-4",
      accounts,
      healthMap,
      new Map()
    );

    assert.equal(result.accountId, "high");
    assert.equal(result.providerId, "openai");
    assert.ok(result.score > 0);
  });

  it("returns empty result when no accounts provided", async () => {
    const selector = new RouteSelector({ eventBus });

    const result = await selector.select(
      "req-1",
      "gpt-4",
      [],
      new Map(),
      new Map()
    );

    assert.equal(result.accountId, "");
    assert.equal(result.providerId, "");
    assert.equal(result.score, 0);
  });

  it("penalizes unhealthy providers", async () => {
    const selector = new RouteSelector({ eventBus });

    const accounts = [
      createAccount({ id: "unhealthy", providerId: "bad-provider", weight: 10 }),
      createAccount({ id: "healthy", providerId: "good-provider", weight: 5 })
    ];

    const healthMap = new Map([
      ["bad-provider", createHealthSnapshot({ providerId: "bad-provider", status: "unhealthy" })],
      ["good-provider", createHealthSnapshot({ providerId: "good-provider", status: "healthy" })]
    ]);

    const result = await selector.select(
      "req-1",
      "gpt-4",
      accounts,
      healthMap,
      new Map()
    );

    // Healthy provider should be selected despite lower weight
    assert.equal(result.accountId, "healthy");
  });

  it("publishes RouteSelected event", async () => {
    const selector = new RouteSelector({ eventBus });

    const accounts = [
      createAccount({ id: "acc-1", providerId: "openai" })
    ];

    const healthMap = new Map([
      ["openai", createHealthSnapshot({ providerId: "openai", status: "healthy" })]
    ]);

    await selector.select("req-1", "gpt-4", accounts, healthMap, new Map());

    const routeEvent = eventBus.events.find(
      (e) => e.name === "RouteSelected"
    );
    assert.notEqual(routeEvent, undefined);
    const payload = routeEvent?.payload as Record<string, unknown>;
    assert.equal(payload.requestId, "req-1");
    assert.equal(payload.providerId, "openai");
    assert.equal(payload.accountId, "acc-1");
    assert.equal(payload.model, "gpt-4");
    assert.deepEqual(payload.fallbackChain, []);
  });

  it("publishes FallbackTriggered event", async () => {
    const selector = new RouteSelector({ eventBus });

    await selector.notifyFallback(
      "req-1",
      "openai",
      "anthropic",
      "openai returned 500"
    );

    const fallbackEvent = eventBus.events.find(
      (e) => e.name === "FallbackTriggered"
    );
    assert.notEqual(fallbackEvent, undefined);
    assert.deepEqual(fallbackEvent?.payload, {
      requestId: "req-1",
      fromProviderId: "openai",
      toProviderId: "anthropic",
      reason: "openai returned 500"
    });
  });

  it("includes fallback chain in route selection when model matches", async () => {
    const chain: FallbackChain = {
      id: "chain-1",
      name: "GPT Fallback",
      entries: [
        { providerId: "openai", model: "gpt-4", weight: 10 },
        { providerId: "anthropic", model: "claude-3-opus", weight: 5 }
      ]
    };

    const selector = new RouteSelector({
      eventBus,
      config: { fallbackChains: [chain] }
    });

    const accounts = [
      createAccount({ id: "acc-1", providerId: "openai" })
    ];

    const healthMap = new Map([
      ["openai", createHealthSnapshot({ providerId: "openai", status: "healthy" })]
    ]);

    const result = await selector.select(
      "req-1",
      "gpt-4",
      accounts,
      healthMap,
      new Map()
    );

    assert.deepEqual(result.fallbackChain, ["openai", "anthropic"]);
  });

  it("records success and updates adaptive scores", () => {
    const selector = new RouteSelector({ eventBus });

    selector.recordSuccess("openai", 150);
    selector.recordSuccess("openai", 200);

    const scores = selector.getScores();
    const openaiScore = scores.find((s) => s.providerId === "openai");

    assert.notEqual(openaiScore, undefined);
    assert.ok(openaiScore!.latencyScore > 0);
    assert.equal(openaiScore!.successRateScore, 1.0); // no failures
  });

  it("records failure and adjusts scores", () => {
    const selector = new RouteSelector({ eventBus });

    selector.recordSuccess("openai", 100);
    selector.recordFailure("openai");

    const scores = selector.getScores();
    const openaiScore = scores.find((s) => s.providerId === "openai");

    assert.notEqual(openaiScore, undefined);
    assert.ok(openaiScore!.successRateScore < 1.0); // some failures
  });

  it("getConfig returns current config", () => {
    const selector = new RouteSelector({ eventBus });
    const config = selector.getConfig();

    assert.equal(config.fallbackChains.length, 0);
    assert.equal(config.adaptive.enabled, true);
    assert.equal(config.loadBalancing.strategy, "weighted");
  });

  it("supports custom config", () => {
    const customConfig: Partial<RoutingConfig> = {
      adaptive: { enabled: false, latencyWeight: 0, successRateWeight: 0, healthWeight: 0, windowMs: 0 },
      loadBalancing: { strategy: "round_robin" }
    };

    const selector = new RouteSelector({ eventBus, config: customConfig });
    const config = selector.getConfig();

    assert.equal(config.adaptive.enabled, false);
    assert.equal(config.loadBalancing.strategy, "round_robin");
  });

  it("uses round-robin load balancing when configured", async () => {
    const selector = new RouteSelector({
      eventBus,
      config: {
        loadBalancing: { strategy: "round_robin" }
      }
    });

    const accounts = [
      createAccount({ id: "a1", providerId: "openai", weight: 10 }),
      createAccount({ id: "a2", providerId: "anthropic", weight: 10 })
    ];

    const healthMap = new Map([
      ["openai", createHealthSnapshot({ providerId: "openai" })],
      ["anthropic", createHealthSnapshot({ providerId: "anthropic" })]
    ]);

    const results: string[] = [];
    for (let i = 0; i < 4; i++) {
      const result = await selector.select(`req-${i}`, "model", accounts, healthMap, new Map());
      results.push(result.accountId);
    }

    // Should alternate between the two accounts
    assert.equal(results[0], results[2]);
    assert.equal(results[1], results[3]);
  });

  it("notifyFallback penalizes failed provider", async () => {
    const selector = new RouteSelector({ eventBus });

    selector.recordSuccess("openai", 100);
    selector.recordSuccess("openai", 100);

    await selector.notifyFallback("req-1", "openai", "anthropic", "500 error");

    const scores = selector.getScores();
    const openaiScore = scores.find((s) => s.providerId === "openai");

    assert.notEqual(openaiScore, undefined);
    // After fallback, success rate dropped below 1.0
    assert.ok(openaiScore!.successRateScore < 1.0);
  });
});
