import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

import type { GatewayEventMap } from "../domain/events/index.js";
import type { EventBus } from "../application/ports/event-bus.js";
import type { ProviderPlugin } from "../application/ports/provider-plugin.js";

import { ProviderHealthChecker } from "./health-checker.js";
import type { HealthCheckConfig } from "./types.js";

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyEvent = { name: string; payload: any };

interface MockEventBus {
  events: AnyEvent[];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  publish(event: AnyEvent): Promise<{ event: AnyEvent; listenerCount: number; failures: never[] }>;
  subscribe(): { unsubscribe(): void };
  once(): { unsubscribe(): void };
  unsubscribe(): boolean;
  clear(): void;
}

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

function createMockProvider(
  name: string,
  shouldFail = false
): ProviderPlugin {
  return {
    name() {
      return name;
    },
    async authenticate() {
      return { authenticated: true };
    },
    async listModels() {
      if (shouldFail) {
        throw new Error(`${name} is unavailable`);
      }
      return [
        { id: `${name}-model-1`, capabilities: ["chat" as const] }
      ];
    },
    async chat(request) {
      return { body: {} };
    },
    async embeddings(request) {
      return { body: {} };
    },
    classify(error, context) {
      return {
        code: "INTERNAL_ERROR",
        class: "INTERNAL_ERROR",
        message: "test",
        httpStatus: 500,
        retryable: false,
        accountScoped: false,
        providerScoped: false,
        opensCircuit: false,
        safeForClient: false
      };
    }
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("ProviderHealthChecker", () => {
  let eventBus: ReturnType<typeof createMockEventBus>;
  let healthyProvider: ProviderPlugin;
  let unhealthyProvider: ProviderPlugin;

  beforeEach(() => {
    eventBus = createMockEventBus();
    healthyProvider = createMockProvider("healthy-provider");
    unhealthyProvider = createMockProvider("unhealthy-provider", true);
  });

  it("initializes with unknown status for unmonitored providers", () => {
    const checker = new ProviderHealthChecker({
      getProvider: () => healthyProvider,
      eventBus
    });

    const health = checker.getHealth("unknown-provider");
    assert.equal(health.status, "unknown");
    assert.equal(health.consecutiveFailures, 0);
    assert.equal(health.consecutiveSuccesses, 0);
  });

  it("returns healthy status after successful check", async () => {
    const checker = new ProviderHealthChecker({
      getProvider: () => healthyProvider,
      eventBus
    });

    const result = await checker.checkNow("healthy-provider");
    assert.equal(result.healthy, true);
    assert.equal(result.error, undefined);

    const health = checker.getHealth("healthy-provider");
    assert.equal(health.status, "healthy");
    assert.equal(health.consecutiveSuccesses, 1);
  });

  it("returns unhealthy status after consecutive failures", async () => {
    const config: Partial<HealthCheckConfig> = {
      failureThreshold: 2,
      recoveryThreshold: 2
    };

    const checker = new ProviderHealthChecker({
      getProvider: () => unhealthyProvider,
      eventBus,
      config
    });

    // First failure → degraded
    await checker.checkNow("unhealthy-provider");
    let health = checker.getHealth("unhealthy-provider");
    assert.equal(health.status, "degraded");

    // Second failure → unhealthy
    await checker.checkNow("unhealthy-provider");
    health = checker.getHealth("unhealthy-provider");
    assert.equal(health.status, "unhealthy");
    assert.equal(health.consecutiveFailures, 2);
  });

  it("recovers from unhealthy to healthy after recovery threshold", async () => {
    const config: Partial<HealthCheckConfig> = {
      failureThreshold: 1,
      recoveryThreshold: 2
    };

    let failOnce = true;
    const recoveryProvider: ProviderPlugin = {
      ...createMockProvider("recovery-provider"),
      async listModels() {
        if (failOnce) {
          failOnce = false;
          throw new Error("temporary failure");
        }
        return [{ id: "model-1", capabilities: ["chat" as const] }];
      }
    };

    const checker = new ProviderHealthChecker({
      getProvider: () => recoveryProvider,
      eventBus,
      config
    });

    // First check → failure → unhealthy
    await checker.checkNow("recovery-provider");
    let health = checker.getHealth("recovery-provider");
    assert.equal(health.status, "unhealthy");

    // Second check → success → degraded (needs 2 consecutive)
    await checker.checkNow("recovery-provider");
    health = checker.getHealth("recovery-provider");
    assert.equal(health.status, "degraded");

    // Third check → success → healthy
    await checker.checkNow("recovery-provider");
    health = checker.getHealth("recovery-provider");
    assert.equal(health.status, "healthy");
  });

  it("publishes ProviderHealthChanged event on status change", async () => {
    const checker = new ProviderHealthChecker({
      getProvider: () => unhealthyProvider,
      eventBus,
      config: { failureThreshold: 1, recoveryThreshold: 1 }
    });

    await checker.checkNow("unhealthy-provider");

    const changedEvent = eventBus.events.find(
      (e) => e.name === "ProviderHealthChanged"
    );
    assert.notEqual(changedEvent, undefined);
    const payload = changedEvent?.payload as Record<string, unknown>;
    assert.equal(payload.providerId, "unhealthy-provider");
    assert.equal(payload.previousStatus, "unknown");
    assert.equal(payload.currentStatus, "unhealthy");
    assert.equal(payload.error, "unhealthy-provider is unavailable");
  });

  it("reports error when provider is not registered", async () => {
    const checker = new ProviderHealthChecker({
      getProvider: () => undefined,
      eventBus
    });

    const result = await checker.checkNow("missing-provider");
    assert.equal(result.healthy, false);
    assert.match(result.error!, /not registered/);
  });

  it("getAllHealth returns snapshots for all monitored providers", async () => {
    const checker = new ProviderHealthChecker({
      getProvider: (id) =>
        id === "p1" ? healthyProvider : unhealthyProvider,
      eventBus,
      config: { failureThreshold: 1 }
    });

    await checker.checkNow("p1");
    await checker.checkNow("p2");

    const all = checker.getAllHealth();
    assert.equal(all.length, 2);

    const p1 = all.find((h) => h.providerId === "p1");
    assert.equal(p1?.status, "healthy");

    const p2 = all.find((h) => h.providerId === "p2");
    assert.equal(p2?.status, "unhealthy");
  });

  it("getConfig returns current configuration", () => {
    const checker = new ProviderHealthChecker({
      getProvider: () => healthyProvider,
      eventBus,
      config: { intervalMs: 30_000 }
    });

    const config = checker.getConfig();
    assert.equal(config.intervalMs, 30_000);
    assert.equal(config.failureThreshold, 3); // default
  });

  it("stopAll clears all timers and prevents further checks", () => {
    const checker = new ProviderHealthChecker({
      getProvider: () => healthyProvider,
      eventBus
    });

    checker.startMonitoring("p1");
    checker.startMonitoring("p2");
    checker.stopAll();

    // stopAll only clears timers, not health data
    // But subsequent checkNow should still work
    assert.ok(checker.getConfig().intervalMs > 0);
  });

  it("startMonitoring is idempotent", () => {
    const checker = new ProviderHealthChecker({
      getProvider: () => healthyProvider,
      eventBus
    });

    checker.startMonitoring("p1");
    checker.startMonitoring("p1"); // Should not create duplicate timer

    checker.stopAll();
  });

  it("tracks latency of health checks", async () => {
    const checker = new ProviderHealthChecker({
      getProvider: () => healthyProvider,
      eventBus
    });

    await checker.checkNow("healthy-provider");
    const health = checker.getHealth("healthy-provider");
    assert.ok(health.latencyMs !== undefined);
    assert.ok(health.latencyMs >= 0);
  });

  it("records error message on failed checks", async () => {
    const checker = new ProviderHealthChecker({
      getProvider: () => unhealthyProvider,
      eventBus
    });

    await checker.checkNow("unhealthy-provider");
    const health = checker.getHealth("unhealthy-provider");
    assert.equal(health.error, "unhealthy-provider is unavailable");
  });

  it("clears consecutive successes on failure", async () => {
    let failToggle = false;
    const toggleProvider: ProviderPlugin = {
      ...createMockProvider("toggle-provider"),
      async listModels() {
        if (failToggle) {
          throw new Error("failure");
        }
        return [{ id: "model-1", capabilities: ["chat" as const] }];
      }
    };

    const checker = new ProviderHealthChecker({
      getProvider: () => toggleProvider,
      eventBus,
      config: { failureThreshold: 1, recoveryThreshold: 2 }
    });

    // Success
    await checker.checkNow("toggle-provider");
    let health = checker.getHealth("toggle-provider");
    assert.equal(health.consecutiveSuccesses, 1);

    // Success again
    await checker.checkNow("toggle-provider");
    health = checker.getHealth("toggle-provider");
    assert.equal(health.consecutiveSuccesses, 2);

    // Failure — resets consecutive successes
    failToggle = true;
    await checker.checkNow("toggle-provider");
    health = checker.getHealth("toggle-provider");
    assert.equal(health.consecutiveSuccesses, 0);
    assert.equal(health.consecutiveFailures, 1);
  });
});
