import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { createInProcessEventBus } from "@aigateway/core";
import type { EventBus, GatewayEventMap } from "@aigateway/core";
import type { SecurityEventMap } from "@aigateway/core";
import { NoopMetricsRegistry, type MetricsRegistry } from "@aigateway/core";
import { createMetricsSubsystem, OTelMetricsRegistry, setupEventMetrics } from "./metrics.js";

// ---------------------------------------------------------------------------
// NoopMetricsRegistry tests (interface compliance)
// ---------------------------------------------------------------------------

describe("NoopMetricsRegistry", () => {
  it("all instrument types are created without error", () => {
    const reg = new NoopMetricsRegistry();
    assert.doesNotThrow(() => reg.createCounter("test"));
    assert.doesNotThrow(() => reg.createHistogram("test"));
    assert.doesNotThrow(() => reg.createUpDownCounter("test"));
    assert.doesNotThrow(() => reg.createGauge("test"));
  });

  it("all instrument methods are callable without error", () => {
    const reg = new NoopMetricsRegistry();
    reg.createCounter("c").add(1);
    reg.createHistogram("h").record(42);
    reg.createUpDownCounter("u").add(1);
    reg.createGauge("g").set(1);
    assert.ok(true, "no-throw instrument methods");
  });
});

// ---------------------------------------------------------------------------
// OTelMetricsRegistry tests
// ---------------------------------------------------------------------------

describe("OTelMetricsRegistry", () => {
  it("creates a registry with default service name", () => {
    const reg = new OTelMetricsRegistry();
    assert.ok(reg);
    assert.ok(reg.getProvider());
  });

  it("creates all instrument types", () => {
    const reg = new OTelMetricsRegistry();
    assert.ok(reg.createCounter("test.counter"));
    assert.ok(reg.createHistogram("test.histogram"));
    assert.ok(reg.createUpDownCounter("test.updown"));
    assert.ok(reg.createGauge("test.gauge"));
  });

  it("counter accepts add calls", () => {
    const reg = new OTelMetricsRegistry();
    const counter = reg.createCounter("test.callable");
    assert.doesNotThrow(() => counter.add(1));
    assert.doesNotThrow(() => counter.add(5, { label: "value" }));
  });

  it("histogram accepts record calls", () => {
    const reg = new OTelMetricsRegistry();
    const histogram = reg.createHistogram("test.hist_callable");
    assert.doesNotThrow(() => histogram.record(100));
    assert.doesNotThrow(() => histogram.record(200, { model: "gpt-4" }));
  });

  it("updown counter accepts add calls", () => {
    const reg = new OTelMetricsRegistry();
    const updown = reg.createUpDownCounter("test.updown_callable");
    assert.doesNotThrow(() => updown.add(1));
    assert.doesNotThrow(() => updown.add(-1));
  });

  it("gauge accepts set calls", () => {
    const reg = new OTelMetricsRegistry();
    const gauge = reg.createGauge("test.gauge_callable");
    assert.doesNotThrow(() => gauge.set(1));
    assert.doesNotThrow(() => gauge.set(0, { account: "acct-1" }));
  });
});

// ---------------------------------------------------------------------------
// setupEventMetrics — event-to-metrics wiring
// ---------------------------------------------------------------------------

describe("setupEventMetrics", () => {
  it("subscribes to events without error", () => {
    const gatewayBus = createInProcessEventBus<GatewayEventMap>();
    const securityBus = createInProcessEventBus<SecurityEventMap>();
    const reg = new NoopMetricsRegistry();

    const instruments = createTestInstruments(reg);
    const { cleanup } = setupEventMetrics(gatewayBus, securityBus, instruments);

    assert.ok(cleanup, "cleanup function returned");
    cleanup();
  });

  it("increments request counter on RequestStarted", async () => {
    const gatewayBus = createInProcessEventBus<GatewayEventMap>();
    const securityBus = createInProcessEventBus<SecurityEventMap>();
    const reg = new NoopMetricsRegistry();

    const instruments = createTestInstruments(reg);
    const { cleanup } = setupEventMetrics(gatewayBus, securityBus, instruments);

    // Track calls to the counter
    let addCount = 0;
    const origAdd = instruments.requestsTotal.add.bind(instruments.requestsTotal);
    instruments.requestsTotal.add = (value: number, _attrs?: Record<string, string>) => {
      addCount += value;
      origAdd(value, _attrs);
    };

    await gatewayBus.publish({
      id: "test-1",
      name: "RequestStarted",
      occurredAt: new Date(),
      payload: {
        requestId: "req-1",
        client: "test-client",
        model: "gpt-4"
      }
    });

    assert.equal(addCount, 1);
    cleanup();
  });

  it("increments auth success on AuthenticationSucceeded", async () => {
    const gatewayBus = createInProcessEventBus<GatewayEventMap>();
    const securityBus = createInProcessEventBus<SecurityEventMap>();
    const reg = new NoopMetricsRegistry();

    const instruments = createTestInstruments(reg);
    const { cleanup } = setupEventMetrics(gatewayBus, securityBus, instruments);

    let authAttempts = 0;
    let authSuccesses = 0;
    instruments.authAttempts.add = (v: number) => { authAttempts += v; };
    instruments.authSuccesses.add = (v: number) => { authSuccesses += v; };

    await securityBus.publish({
      id: "test-2",
      name: "AuthenticationSucceeded",
      occurredAt: new Date(),
      payload: {
        identityId: "user-1",
        identityType: "api",
        method: "api_key",
        timestamp: new Date().toISOString()
      }
    });

    assert.equal(authAttempts, 1);
    assert.equal(authSuccesses, 1);
    cleanup();
  });

  it("increments auth failure on AuthenticationFailed", async () => {
    const gatewayBus = createInProcessEventBus<GatewayEventMap>();
    const securityBus = createInProcessEventBus<SecurityEventMap>();
    const reg = new NoopMetricsRegistry();

    const instruments = createTestInstruments(reg);
    const { cleanup } = setupEventMetrics(gatewayBus, securityBus, instruments);

    let authFailures = 0;
    instruments.authFailures.add = (v: number) => { authFailures += v; };

    await securityBus.publish({
      id: "test-3",
      name: "AuthenticationFailed",
      occurredAt: new Date(),
      payload: {
        failureCode: "INVALID_KEY",
        failureReason: "bad key",
        method: "api_key",
        timestamp: new Date().toISOString()
      }
    });

    assert.equal(authFailures, 1);
    cleanup();
  });

  it("tracks rate limit hits", async () => {
    const gatewayBus = createInProcessEventBus<GatewayEventMap>();
    const securityBus = createInProcessEventBus<SecurityEventMap>();
    const reg = new NoopMetricsRegistry();

    const instruments = createTestInstruments(reg);
    const { cleanup } = setupEventMetrics(gatewayBus, securityBus, instruments);

    let hits = 0;
    instruments.rateLimitHits.add = (v: number) => { hits += v; };

    await securityBus.publish({
      id: "test-4",
      name: "RateLimitExceeded",
      occurredAt: new Date(),
      payload: {
        clientKey: "client-1",
        rule: "global",
        maxRequests: 100,
        windowMs: 60000,
        timestamp: new Date().toISOString()
      }
    });

    assert.equal(hits, 1);
    cleanup();
  });

  it("tracks circuit breaker state transitions", async () => {
    const gatewayBus = createInProcessEventBus<GatewayEventMap>();
    const securityBus = createInProcessEventBus<SecurityEventMap>();
    const reg = new NoopMetricsRegistry();

    const instruments = createTestInstruments(reg);
    const { cleanup } = setupEventMetrics(gatewayBus, securityBus, instruments);

    let transitions = 0;
    instruments.circuitTransitions.add = (v: number) => { transitions += v; };

    await gatewayBus.publish({
      id: "test-5",
      name: "CircuitOpened",
      occurredAt: new Date(),
      payload: {
        accountId: "acct-1",
        reason: "too many failures"
      }
    });

    assert.equal(transitions, 1);
    cleanup();
  });

  it("cleanup removes all listeners", async () => {
    const gatewayBus = createInProcessEventBus<GatewayEventMap>();
    const securityBus = createInProcessEventBus<SecurityEventMap>();
    const reg = new NoopMetricsRegistry();

    const instruments = createTestInstruments(reg);
    const { cleanup } = setupEventMetrics(gatewayBus, securityBus, instruments);

    cleanup();

    // After cleanup, publishing should not increment
    let addCount = 0;
    instruments.requestsTotal.add = (v: number) => { addCount += v; };

    await gatewayBus.publish({
      id: "test-6",
      name: "RequestStarted",
      occurredAt: new Date(),
      payload: {
        requestId: "req-2"
      }
    });

    assert.equal(addCount, 0);
  });
});

// ---------------------------------------------------------------------------
// createMetricsSubsystem
// ---------------------------------------------------------------------------

describe("createMetricsSubsystem", () => {
  it("creates a fully wired metrics subsystem", () => {
    const gatewayBus = createInProcessEventBus<GatewayEventMap>();
    const securityBus = createInProcessEventBus<SecurityEventMap>();

    const result = createMetricsSubsystem(gatewayBus, securityBus);

    assert.ok(result.registry);
    assert.ok(result.instruments);
    assert.ok(result.metricsHandler);
    assert.ok(typeof result.cleanup === "function");
    assert.ok(result.exporter);
    assert.ok(result.serializer);

    result.cleanup();
  });

  it("returns no-op when disabled", () => {
    const gatewayBus = createInProcessEventBus<GatewayEventMap>();
    const securityBus = createInProcessEventBus<SecurityEventMap>();

    const result = createMetricsSubsystem(gatewayBus, securityBus, {
      enabled: false
    });

    assert.ok(result.registry);
    assert.doesNotThrow(() => result.instruments.requestsTotal.add(1));
    assert.doesNotThrow(() => result.instruments.requestDuration.record(100));
    assert.doesNotThrow(() => result.cleanup());
  });

  it("metrics handler returns Prometheus text", async () => {
    const gatewayBus = createInProcessEventBus<GatewayEventMap>();
    const securityBus = createInProcessEventBus<SecurityEventMap>();

    const result = createMetricsSubsystem(gatewayBus, securityBus);

    // Trigger some metrics
    await gatewayBus.publish({
      id: "test-m1",
      name: "RequestStarted",
      occurredAt: new Date(),
      payload: { requestId: "req-1", client: "test" }
    });

    // Allow a tick for metric export
    await new Promise((resolve) => setTimeout(resolve, 50));

    // Verify handler produces output
    let responseText = "";
    const mockReply = {
      header: (_key: string, _val: string) => {},
      status: (_code: number) => ({}),
      send: async (body: string) => {
        responseText = body;
      }
    } as any;

    await result.metricsHandler({} as any, mockReply);

    // Should contain Prometheus-formatted data
    assert.ok(responseText.length > 0, "response should not be empty");
    assert.ok(
      responseText.includes("aigateway_") || responseText.includes("#"),
      "response should contain Prometheus prefix or comment"
    );

    result.cleanup();
  });
});

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

function createTestInstruments(reg: MetricsRegistry) {
  return {
    requestsTotal: reg.createCounter("test.requests.total"),
    requestDuration: reg.createHistogram("test.request.duration"),
    requestInFlight: reg.createUpDownCounter("test.request.in_flight"),
    authAttempts: reg.createCounter("test.auth.attempts"),
    authSuccesses: reg.createCounter("test.auth.successes"),
    authFailures: reg.createCounter("test.auth.failures"),
    rateLimitHits: reg.createCounter("test.rate_limit.hits"),
    quotaExceeded: reg.createCounter("test.quota.exceeded"),
    circuitTransitions: reg.createCounter("test.circuit.transitions"),
    circuitFailures: reg.createCounter("test.circuit.failures"),
    circuitSuccesses: reg.createCounter("test.circuit.successes"),
    circuitState: reg.createGauge("test.circuit.state"),
    accountStatusChanges: reg.createCounter("test.account.status_changes"),
    accountCooldowns: reg.createCounter("test.account.cooldowns"),
    schedulerAttempts: reg.createCounter("test.scheduler.attempts"),
    schedulerSelections: reg.createCounter("test.scheduler.selections"),
    schedulerNoCandidates: reg.createCounter("test.scheduler.no_candidates"),
    providerFailures: reg.createCounter("test.provider.failures"),
    retryAttempts: reg.createCounter("test.retry.attempts"),
    retrySuccesses: reg.createCounter("test.retry.successes"),
    retryExhausted: reg.createCounter("test.retry.exhausted"),
    up: reg.createGauge("test.up")
  };
}
