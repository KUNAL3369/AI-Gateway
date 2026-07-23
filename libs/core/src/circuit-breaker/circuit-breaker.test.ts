import { describe, it } from "node:test";
import assert from "node:assert/strict";

import type { EventBus } from "../application/ports/event-bus.js";
import type { AccountStatus } from "../domain/account/index.js";
import type { GatewayEventMap } from "../domain/events/index.js";
import type { RuntimeStateEventMap } from "../state/index.js";
import type { CircuitBreakerConfig } from "../domain/config/index.js";
import { AccountManager } from "../account-manager/account-manager.js";
import { createInProcessEventBus } from "../application/ports/event-bus.js";
import { createRuntimeState } from "../state/index.js";

import { CircuitBreaker } from "./circuit-breaker.js";
import { CircuitBreakerPolicy } from "./policy.js";

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

type PublishedEvent = {
  readonly name: string;
  readonly payload: Record<string, unknown>;
};

const TEST_POLICY = CircuitBreakerPolicy.create({
  failureThreshold: 3,
  successThreshold: 2,
  cooldownDurationMs: 1_000_000, // Long so OPEN→HALF_OPEN doesn't happen by accident
  halfOpenMaxRequests: 2,
  rollingWindowMs: 60_000
});

const SHORT_COOLDOWN_POLICY = CircuitBreakerPolicy.create({
  failureThreshold: 3,
  successThreshold: 2,
  cooldownDurationMs: 0, // Immediate expiry for tests that need OPEN→HALF_OPEN transition
  halfOpenMaxRequests: 2,
  rollingWindowMs: 60_000
});

const BLOCKING_COOLDOWN_POLICY = CircuitBreakerPolicy.create({
  failureThreshold: 3,
  successThreshold: 2,
  cooldownDurationMs: 100, // Non-zero so requests are blocked after re-opening
  halfOpenMaxRequests: 2,
  rollingWindowMs: 60_000
});

/** Advance real time by enough to expire the BLOCKING_COOLDOWN_POLICY cooldown. */
function delay(ms = 120): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface TestHarness {
  circuitBreaker: CircuitBreaker;
  accountManager: AccountManager;
  events: PublishedEvent[];
  eventBus: EventBus<RuntimeStateEventMap>;
}

function createTestHarness(
  policy: CircuitBreakerPolicy = TEST_POLICY
): TestHarness {
  const events: PublishedEvent[] = [];
  const eventBus = createInProcessEventBus<RuntimeStateEventMap>();

  // Wrap publish to capture events
  const originalPublish = eventBus.publish.bind(eventBus);
  eventBus.publish = async (event: any) => {
    events.push({ name: event.name, payload: event.payload as Record<string, unknown> });
    return originalPublish(event as any);
  };

  const runtimeState = createRuntimeState({
    eventBus,
    initialState: {
      configuration: {
        server: { host: "0.0.0.0", port: 8080 },
        providers: {},
        accounts: [
          { id: "acc-1", providerId: "test-provider", label: "Account 1", apiKeyRef: "ref://key", priority: 10, weight: 1, enabled: true, status: "ACTIVE" as AccountStatus },
          { id: "acc-2", providerId: "test-provider", label: "Account 2", apiKeyRef: "ref://key", priority: 5, weight: 1, enabled: true, status: "ACTIVE" as AccountStatus },
          { id: "acc-3", providerId: "other-provider", label: "Account 3", apiKeyRef: "ref://key", priority: 1, weight: 1, enabled: true, status: "ACTIVE" as AccountStatus }
        ],
        aliases: {},
        affinity: {}
      }
    }
  });

  const accountManager = new AccountManager({ runtimeState, eventBus });
  accountManager.loadAccounts();

  const circuitBreaker = new CircuitBreaker({
    accountManager,
    eventBus,
    policy
  });

  return { circuitBreaker, accountManager, events, eventBus };
}

// ---------------------------------------------------------------------------
// CircuitBreakerPolicy
// ---------------------------------------------------------------------------

void describe("CircuitBreakerPolicy", () => {
  void it("applies defaults when no config is provided", () => {
    const policy = CircuitBreakerPolicy.fromConfig(undefined);
    assert.equal(policy.failureThreshold, 5);
    assert.equal(policy.successThreshold, 3);
    assert.equal(policy.cooldownDurationMs, 30_000);
    assert.equal(policy.halfOpenMaxRequests, 3);
    assert.equal(policy.rollingWindowMs, 60_000);
  });

  void it("applies provided config values", () => {
    const policy = CircuitBreakerPolicy.create({
      failureThreshold: 10,
      successThreshold: 5,
      cooldownDurationMs: 60_000,
      halfOpenMaxRequests: 1,
      rollingWindowMs: 120_000
    });
    assert.equal(policy.failureThreshold, 10);
    assert.equal(policy.successThreshold, 5);
    assert.equal(policy.cooldownDurationMs, 60_000);
    assert.equal(policy.halfOpenMaxRequests, 1);
    assert.equal(policy.rollingWindowMs, 120_000);
  });

  void it("is frozen", () => {
    const policy = CircuitBreakerPolicy.fromConfig(undefined);
    assert.ok(Object.isFrozen(policy));
  });
});

// ---------------------------------------------------------------------------
// Initial state
// ---------------------------------------------------------------------------

void describe("Initial state", () => {
  void it("returns undefined for unknown accounts", () => {
    const { circuitBreaker } = createTestHarness();
    const state = circuitBreaker.getState("unknown");
    assert.equal(state, undefined);
  });

  void it("starts as CLOSED after reset", () => {
    const { circuitBreaker } = createTestHarness();
    circuitBreaker.reset("acc-1");
    const state = circuitBreaker.getState("acc-1");
    assert.equal(state?.state, "CLOSED");
    assert.equal(state?.failureCount, 0);
    assert.equal(state?.successCount, 0);
    assert.equal(state?.consecutiveFailures, 0);
    assert.equal(state?.consecutiveSuccesses, 0);
    assert.equal(state?.halfOpenRequests, 0);
    assert.equal(state?.openedAt, undefined);
    assert.equal(state?.lastFailureAt, undefined);
    assert.equal(state?.lastSuccessAt, undefined);
    assert.equal(state?.accountId, "acc-1");
  });

  void it("returns an immutable snapshot", () => {
    const { circuitBreaker } = createTestHarness();
    circuitBreaker.reset("acc-1");
    const state = circuitBreaker.getState("acc-1")!;
    assert.ok(Object.isFrozen(state));
  });
});

// ---------------------------------------------------------------------------
// shouldAllowRequest — CLOSED state
// ---------------------------------------------------------------------------

void describe("shouldAllowRequest", () => {
  void it("allows requests in CLOSED state", async () => {
    const { circuitBreaker } = createTestHarness();
    circuitBreaker.reset("acc-1");
    const allowed = await circuitBreaker.shouldAllowRequest("acc-1");
    assert.equal(allowed, true);
  });

  void it("initialises state and allows requests for unknown accounts", async () => {
    const { circuitBreaker } = createTestHarness();
    const allowed = await circuitBreaker.shouldAllowRequest("new-acc");
    // Unknown account should get initialised and be allowed
    assert.equal(allowed, true);
    const state = circuitBreaker.getState("new-acc");
    assert.notEqual(state, undefined);
    assert.equal(state!.state, "CLOSED");
  });
});

// ---------------------------------------------------------------------------
// State machine: CLOSED → OPEN
// ---------------------------------------------------------------------------

void describe("State machine — CLOSED → OPEN", () => {
  void it("stays CLOSED when failures are below threshold", async () => {
    const { circuitBreaker } = createTestHarness();
    circuitBreaker.reset("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");

    const state = circuitBreaker.getState("acc-1")!;
    assert.equal(state.state, "CLOSED");
    assert.equal(state.consecutiveFailures, 2);
  });

  void it("trips to OPEN when failure threshold is reached", async () => {
    const { circuitBreaker, accountManager } = createTestHarness();
    circuitBreaker.reset("acc-1");

    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");

    const state = circuitBreaker.getState("acc-1")!;
    assert.equal(state.state, "OPEN");
    assert.equal(state.consecutiveFailures, 3);

    // Account status should be updated
    const account = accountManager.getById("acc-1")!;
    assert.equal(account.status, "CIRCUIT_OPEN");
  });

  void it("resets consecutiveFailures on success in CLOSED", async () => {
    const { circuitBreaker } = createTestHarness();
    circuitBreaker.reset("acc-1");

    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordSuccess("acc-1");

    const state = circuitBreaker.getState("acc-1")!;
    assert.equal(state.state, "CLOSED");
    assert.equal(state.consecutiveFailures, 0);
    assert.equal(state.consecutiveSuccesses, 1);
  });

  void it("blocks requests when OPEN and cooldown has not expired", async () => {
    const { circuitBreaker } = createTestHarness();
    circuitBreaker.reset("acc-1");

    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");

    const allowed = await circuitBreaker.shouldAllowRequest("acc-1");
    assert.equal(allowed, false);
  });
});

// ---------------------------------------------------------------------------
// State machine: OPEN → HALF_OPEN
// ---------------------------------------------------------------------------

void describe("State machine — OPEN → HALF_OPEN", () => {
  void it("transitions to HALF_OPEN when cooldown expires", async () => {
    const { circuitBreaker, accountManager } = createTestHarness(SHORT_COOLDOWN_POLICY);
    circuitBreaker.reset("acc-1");

    // Trip the circuit
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");

    // Cooldown is 1ms — should have expired
    const allowed = await circuitBreaker.shouldAllowRequest("acc-1");
    assert.equal(allowed, true);

    const state = circuitBreaker.getState("acc-1")!;
    assert.equal(state.state, "HALF_OPEN");
    assert.equal(state.halfOpenRequests, 1);

    // Account status should be updated
    const account = accountManager.getById("acc-1")!;
    assert.equal(account.status, "HALF_OPEN");
  });

  void it("allows limited requests in HALF_OPEN state", async () => {
    const { circuitBreaker } = createTestHarness(SHORT_COOLDOWN_POLICY);
    circuitBreaker.reset("acc-1");

    // Trip the circuit
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");

    // Transition to HALF_OPEN
    await circuitBreaker.shouldAllowRequest("acc-1");

    // Should allow up to halfOpenMaxRequests (2) — we already used 1 from the transition
    const allowed2 = await circuitBreaker.shouldAllowRequest("acc-1");
    assert.equal(allowed2, true);

    // Should now be at max
    const allowed3 = await circuitBreaker.shouldAllowRequest("acc-1");
    assert.equal(allowed3, false);
  });
});

// ---------------------------------------------------------------------------
// State machine: HALF_OPEN → CLOSED
// ---------------------------------------------------------------------------

void describe("State machine — HALF_OPEN → CLOSED", () => {
  void it("transitions to CLOSED after reaching success threshold", async () => {
    const { circuitBreaker, accountManager } = createTestHarness(SHORT_COOLDOWN_POLICY);
    circuitBreaker.reset("acc-1");

    // Trip and transition to HALF_OPEN
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.shouldAllowRequest("acc-1");

    // Heal with successThreshold (2) successes
    await circuitBreaker.recordSuccess("acc-1");
    await circuitBreaker.recordSuccess("acc-1");

    const state = circuitBreaker.getState("acc-1")!;
    assert.equal(state.state, "CLOSED");
    assert.equal(state.consecutiveSuccesses, 2);
    assert.equal(state.consecutiveFailures, 0);

    // Account status should be ACTIVE
    const account = accountManager.getById("acc-1")!;
    assert.equal(account.status, "ACTIVE");
  });

  void it("allows requests again in CLOSED after healing", async () => {
    const { circuitBreaker } = createTestHarness(SHORT_COOLDOWN_POLICY);
    circuitBreaker.reset("acc-1");

    // Trip, heal
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.shouldAllowRequest("acc-1");
    await circuitBreaker.recordSuccess("acc-1");
    await circuitBreaker.recordSuccess("acc-1");

    const allowed = await circuitBreaker.shouldAllowRequest("acc-1");
    assert.equal(allowed, true);
  });
});

// ---------------------------------------------------------------------------
// State machine: HALF_OPEN → OPEN
// ---------------------------------------------------------------------------

void describe("State machine — HALF_OPEN → OPEN", () => {
  void it("re-opens the circuit on failure in HALF_OPEN", async () => {
    const { circuitBreaker, accountManager } = createTestHarness(SHORT_COOLDOWN_POLICY);
    circuitBreaker.reset("acc-1");

    // Trip and transition to HALF_OPEN
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.shouldAllowRequest("acc-1");

    // One success, then a failure before reaching threshold
    await circuitBreaker.recordSuccess("acc-1");
    await circuitBreaker.recordFailure("acc-1");

    const state = circuitBreaker.getState("acc-1")!;
    assert.equal(state.state, "OPEN");
    assert.equal(state.consecutiveFailures, 1);

    // Account status should be CIRCUIT_OPEN
    const account = accountManager.getById("acc-1")!;
    assert.equal(account.status, "CIRCUIT_OPEN");
  });

  void it("blocks requests after re-opening", async () => {
    const { circuitBreaker } = createTestHarness(BLOCKING_COOLDOWN_POLICY);
    circuitBreaker.reset("acc-1");

    // Trip → HALF_OPEN → fail → OPEN
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await delay(); // Wait for cooldown to expire so OPEN→HALF_OPEN
    await circuitBreaker.shouldAllowRequest("acc-1");
    await circuitBreaker.recordFailure("acc-1");

    const allowed = await circuitBreaker.shouldAllowRequest("acc-1");
    assert.equal(allowed, false);
  });
});

// ---------------------------------------------------------------------------
// Multiple accounts
// ---------------------------------------------------------------------------

void describe("Multiple accounts", () => {
  void it("tracks state independently per account", async () => {
    const { circuitBreaker } = createTestHarness();
    circuitBreaker.reset("acc-1");
    circuitBreaker.reset("acc-2");

    // Trip acc-1 but not acc-2
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");

    const state1 = circuitBreaker.getState("acc-1")!;
    const state2 = circuitBreaker.getState("acc-2")!;

    assert.equal(state1.state, "OPEN");
    assert.equal(state2.state, "CLOSED");
  });

  void it("heals one account independently of others", async () => {
    const { circuitBreaker } = createTestHarness(SHORT_COOLDOWN_POLICY);
    circuitBreaker.reset("acc-1");
    circuitBreaker.reset("acc-2");

    // Trip both
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-2");
    await circuitBreaker.recordFailure("acc-2");
    await circuitBreaker.recordFailure("acc-2");

    // Heal only acc-1
    await circuitBreaker.shouldAllowRequest("acc-1");
    await circuitBreaker.recordSuccess("acc-1");
    await circuitBreaker.recordSuccess("acc-1");

    const state1 = circuitBreaker.getState("acc-1")!;
    const state2 = circuitBreaker.getState("acc-2")!;

    assert.equal(state1.state, "CLOSED");
    assert.equal(state2.state, "OPEN"); // Still open
  });
});

// ---------------------------------------------------------------------------
// Metrics updates
// ---------------------------------------------------------------------------

void describe("Metrics updates", () => {
  void it("tracks failureCount and consecutiveFailures", async () => {
    const { circuitBreaker } = createTestHarness();
    circuitBreaker.reset("acc-1");

    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");

    const state = circuitBreaker.getState("acc-1")!;
    assert.equal(state.failureCount, 3);
    assert.equal(state.consecutiveFailures, 3);
  });

  void it("tracks successCount and consecutiveSuccesses", async () => {
    const { circuitBreaker } = createTestHarness(SHORT_COOLDOWN_POLICY);
    circuitBreaker.reset("acc-1");

    // Trip
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.shouldAllowRequest("acc-1");

    await circuitBreaker.recordSuccess("acc-1");
    await circuitBreaker.recordSuccess("acc-1");

    const state = circuitBreaker.getState("acc-1")!;
    assert.equal(state.successCount, 2);
    assert.equal(state.consecutiveSuccesses, 2);
  });

  void it("updates lastFailureAt", async () => {
    const { circuitBreaker } = createTestHarness();
    circuitBreaker.reset("acc-1");

    await circuitBreaker.recordFailure("acc-1");

    const state = circuitBreaker.getState("acc-1")!;
    assert.ok(state.lastFailureAt !== undefined);
    assert.ok(typeof state.lastFailureAt === "number");
  });

  void it("updates lastSuccessAt", async () => {
    const { circuitBreaker } = createTestHarness();
    circuitBreaker.reset("acc-1");

    await circuitBreaker.recordSuccess("acc-1");

    const state = circuitBreaker.getState("acc-1")!;
    assert.ok(state.lastSuccessAt !== undefined);
    assert.ok(typeof state.lastSuccessAt === "number");
  });

  void it("tracks openedAt when circuit opens", async () => {
    const { circuitBreaker } = createTestHarness();
    circuitBreaker.reset("acc-1");

    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");

    const state = circuitBreaker.getState("acc-1")!;
    assert.ok(state.openedAt !== undefined);
    assert.equal(state.state, "OPEN");
  });

  void it("clears openedAt when circuit closes", async () => {
    const { circuitBreaker } = createTestHarness(SHORT_COOLDOWN_POLICY);
    circuitBreaker.reset("acc-1");

    // Trip and heal
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.shouldAllowRequest("acc-1");
    await circuitBreaker.recordSuccess("acc-1");
    await circuitBreaker.recordSuccess("acc-1");

    const state = circuitBreaker.getState("acc-1")!;
    assert.equal(state.openedAt, undefined);
    assert.equal(state.state, "CLOSED");
  });

  void it("tracks halfOpenRequests in HALF_OPEN state", async () => {
    const { circuitBreaker } = createTestHarness(SHORT_COOLDOWN_POLICY);
    circuitBreaker.reset("acc-1");

    // Trip
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");

    // Transition to HALF_OPEN
    await circuitBreaker.shouldAllowRequest("acc-1");

    const state = circuitBreaker.getState("acc-1")!;
    assert.equal(state.state, "HALF_OPEN");
    assert.equal(state.halfOpenRequests, 1);
  });
});

// ---------------------------------------------------------------------------
// Event emission
// ---------------------------------------------------------------------------

void describe("Event emission", () => {
  void it("emits CircuitFailureRecorded on failure", async () => {
    const { circuitBreaker, events } = createTestHarness();
    circuitBreaker.reset("acc-1");

    await circuitBreaker.recordFailure("acc-1");

    const names = events.map((e) => e.name);
    assert.ok(names.includes("CircuitFailureRecorded"));
  });

  void it("emits CircuitSuccessRecorded on success", async () => {
    const { circuitBreaker, events } = createTestHarness();
    circuitBreaker.reset("acc-1");

    await circuitBreaker.recordSuccess("acc-1");

    const names = events.map((e) => e.name);
    assert.ok(names.includes("CircuitSuccessRecorded"));
  });

  void it("emits CircuitOpened when circuit tripped (CLOSED → OPEN)", async () => {
    const { circuitBreaker, events } = createTestHarness();
    circuitBreaker.reset("acc-1");

    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");

    const names = events.map((e) => e.name);
    assert.ok(names.includes("CircuitOpened"));
  });

  void it("emits CircuitHalfOpened when transitioning OPEN → HALF_OPEN", async () => {
    const { circuitBreaker, events } = createTestHarness(SHORT_COOLDOWN_POLICY);
    circuitBreaker.reset("acc-1");

    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");

    await circuitBreaker.shouldAllowRequest("acc-1");

    const names = events.map((e) => e.name);
    assert.ok(names.includes("CircuitHalfOpened"));
  });

  void it("emits CircuitClosed when HALF_OPEN reaches success threshold", async () => {
    const { circuitBreaker, events } = createTestHarness(SHORT_COOLDOWN_POLICY);
    circuitBreaker.reset("acc-1");

    // Trip → HALF_OPEN → heal
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.shouldAllowRequest("acc-1");
    await circuitBreaker.recordSuccess("acc-1");
    await circuitBreaker.recordSuccess("acc-1");

    const names = events.map((e) => e.name);
    assert.ok(names.includes("CircuitClosed"));
  });

  void it("emits CircuitOpened when failure in HALF_OPEN re-opens", async () => {
    const { circuitBreaker, events } = createTestHarness(SHORT_COOLDOWN_POLICY);
    circuitBreaker.reset("acc-1");

    // Trip → HALF_OPEN → fail
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.shouldAllowRequest("acc-1");
    await circuitBreaker.recordFailure("acc-1");

    const openedEvents = events.filter((e) => e.name === "CircuitOpened");
    // Two CircuitOpened events: one from CLOSED→OPEN, one from HALF_OPEN→OPEN
    assert.equal(openedEvents.length, 2);
  });

  void it("emits CircuitOpened event with correct payload", async () => {
    const { circuitBreaker, events } = createTestHarness();
    circuitBreaker.reset("acc-1");

    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");

    const opened = events.find((e) => e.name === "CircuitOpened")!;
    assert.equal(opened.payload.accountId, "acc-1");
    assert.ok(typeof opened.payload.reason === "string");
    assert.ok(opened.payload.reason.length > 0);
  });

  void it("does not emit duplicate events for the same transition", async () => {
    const { circuitBreaker, events } = createTestHarness();
    circuitBreaker.reset("acc-1");

    // Trip the circuit
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");

    // Should only have ONE CircuitOpened
    const openedEvents = events.filter((e) => e.name === "CircuitOpened");
    assert.equal(openedEvents.length, 1);

    // Subsequent failures in OPEN should not emit another CircuitOpened
    await circuitBreaker.recordFailure("acc-1");
    const openedEvents2 = events.filter((e) => e.name === "CircuitOpened");
    assert.equal(openedEvents2.length, 1);
  });
});

// ---------------------------------------------------------------------------
// Reset
// ---------------------------------------------------------------------------

void describe("reset", () => {
  void it("resets a tripped circuit back to CLOSED", async () => {
    const { circuitBreaker } = createTestHarness();
    circuitBreaker.reset("acc-1");

    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");

    assert.equal(circuitBreaker.getState("acc-1")!.state, "OPEN");

    circuitBreaker.reset("acc-1");

    const state = circuitBreaker.getState("acc-1")!;
    assert.equal(state.state, "CLOSED");
    assert.equal(state.failureCount, 0);
    assert.equal(state.successCount, 0);
    assert.equal(state.consecutiveFailures, 0);
    assert.equal(state.consecutiveSuccesses, 0);
    assert.equal(state.openedAt, undefined);
    assert.equal(state.halfOpenRequests, 0);
  });

  void it("initises state for an unknown account", () => {
    const { circuitBreaker } = createTestHarness();
    circuitBreaker.reset("new-acc");

    const state = circuitBreaker.getState("new-acc")!;
    assert.equal(state.state, "CLOSED");
    assert.equal(state.accountId, "new-acc");
  });
});

// ---------------------------------------------------------------------------
// recordSuccess / recordFailure on unknown accounts (no-op)
// ---------------------------------------------------------------------------

void describe("Unknown accounts", () => {
  void it("recordSuccess is a no-op for unknown accounts", async () => {
    const { circuitBreaker } = createTestHarness();
    // Should not throw
    await circuitBreaker.recordSuccess("unknown");
    assert.equal(circuitBreaker.getState("unknown"), undefined);
  });

  void it("recordFailure is a no-op for unknown accounts", async () => {
    const { circuitBreaker } = createTestHarness();
    // Should not throw
    await circuitBreaker.recordFailure("unknown");
    assert.equal(circuitBreaker.getState("unknown"), undefined);
  });
});

// ---------------------------------------------------------------------------
// Integration: Full lifecycle
// ---------------------------------------------------------------------------

void describe("Full lifecycle", () => {
  void it("completes a full CLOSED → OPEN → HALF_OPEN → CLOSED cycle", async () => {
    const { circuitBreaker, accountManager, events } = createTestHarness(BLOCKING_COOLDOWN_POLICY);
    circuitBreaker.reset("acc-1");

    // 1. Initial state: CLOSED, requests allowed
    assert.equal(circuitBreaker.getState("acc-1")!.state, "CLOSED");
    assert.equal(await circuitBreaker.shouldAllowRequest("acc-1"), true);

    // 2. Trip to OPEN (3 failures)
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    assert.equal(circuitBreaker.getState("acc-1")!.state, "OPEN");
    assert.equal(await circuitBreaker.shouldAllowRequest("acc-1"), false);
    assert.equal(accountManager.getById("acc-1")!.status, "CIRCUIT_OPEN");

    // 3. Wait for cooldown, then HALF_OPEN
    await delay();
    await circuitBreaker.shouldAllowRequest("acc-1");
    assert.equal(circuitBreaker.getState("acc-1")!.state, "HALF_OPEN");
    assert.equal(accountManager.getById("acc-1")!.status, "HALF_OPEN");

    // 4. Heal → CLOSED
    await circuitBreaker.recordSuccess("acc-1");
    await circuitBreaker.recordSuccess("acc-1");
    assert.equal(circuitBreaker.getState("acc-1")!.state, "CLOSED");
    assert.equal(accountManager.getById("acc-1")!.status, "ACTIVE");
    assert.equal(await circuitBreaker.shouldAllowRequest("acc-1"), true);

    // 5. Verify event sequence
    const eventNames = events.map((e) => e.name);
    assert.ok(eventNames.indexOf("CircuitFailureRecorded") < eventNames.indexOf("CircuitOpened"));
    assert.ok(eventNames.indexOf("CircuitOpened") < eventNames.indexOf("CircuitHalfOpened"));
    assert.ok(eventNames.indexOf("CircuitHalfOpened") < eventNames.indexOf("CircuitSuccessRecorded"));
    assert.ok(eventNames.indexOf("CircuitSuccessRecorded") < eventNames.indexOf("CircuitClosed"));
  });

  void it("completes a full CLOSED → OPEN → HALF_OPEN → OPEN cycle", async () => {
    const { circuitBreaker, accountManager } = createTestHarness(BLOCKING_COOLDOWN_POLICY);
    circuitBreaker.reset("acc-1");

    // 1. CLOSED → OPEN
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    assert.equal(circuitBreaker.getState("acc-1")!.state, "OPEN");

    // 2. Wait for cooldown, then OPEN → HALF_OPEN
    await delay();
    await circuitBreaker.shouldAllowRequest("acc-1");
    assert.equal(accountManager.getById("acc-1")!.status, "HALF_OPEN");

    // 3. HALF_OPEN → OPEN (failure)
    await circuitBreaker.recordFailure("acc-1");
    assert.equal(circuitBreaker.getState("acc-1")!.state, "OPEN");
    assert.equal(accountManager.getById("acc-1")!.status, "CIRCUIT_OPEN");

    // Requests blocked again
    assert.equal(await circuitBreaker.shouldAllowRequest("acc-1"), false);
  });
});

// ---------------------------------------------------------------------------
// Edge cases
// ---------------------------------------------------------------------------

void describe("Edge cases", () => {
  void it("handles a single failure without tripping", async () => {
    const { circuitBreaker } = createTestHarness();
    circuitBreaker.reset("acc-1");

    await circuitBreaker.recordFailure("acc-1");
    const state = circuitBreaker.getState("acc-1")!;
    assert.equal(state.state, "CLOSED");
    assert.equal(state.failureCount, 1);
    assert.equal(state.consecutiveFailures, 1);
  });

  void it("handles a single success in CLOSED state", async () => {
    const { circuitBreaker } = createTestHarness();
    circuitBreaker.reset("acc-1");

    await circuitBreaker.recordSuccess("acc-1");
    const state = circuitBreaker.getState("acc-1")!;
    assert.equal(state.state, "CLOSED");
    assert.equal(state.successCount, 1);
    assert.equal(state.consecutiveSuccesses, 1);
  });

  void it("resets consecutiveSuccesses after a failure", async () => {
    const { circuitBreaker } = createTestHarness();
    circuitBreaker.reset("acc-1");

    await circuitBreaker.recordSuccess("acc-1");
    await circuitBreaker.recordFailure("acc-1");

    const state = circuitBreaker.getState("acc-1")!;
    assert.equal(state.consecutiveSuccesses, 0);
    assert.equal(state.consecutiveFailures, 1);
  });

  void it("does not transition from CLOSED when successThreshold would suggest it", async () => {
    // In CLOSED state, recordSuccess should NOT cause any state transition
    // even if consecutiveSuccesses >= successThreshold
    const { circuitBreaker } = createTestHarness();
    circuitBreaker.reset("acc-1");

    await circuitBreaker.recordSuccess("acc-1");
    await circuitBreaker.recordSuccess("acc-1");
    await circuitBreaker.recordSuccess("acc-1");

    const state = circuitBreaker.getState("acc-1")!;
    assert.equal(state.state, "CLOSED");
  });

  void it("resetting clears all metrics", async () => {
    const { circuitBreaker } = createTestHarness();
    circuitBreaker.reset("acc-1");

    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordSuccess("acc-1");

    circuitBreaker.reset("acc-1");

    const state = circuitBreaker.getState("acc-1")!;
    assert.equal(state.failureCount, 0);
    assert.equal(state.successCount, 0);
    assert.equal(state.consecutiveFailures, 0);
    assert.equal(state.consecutiveSuccesses, 0);
    assert.equal(state.halfOpenRequests, 0);
    assert.equal(state.openedAt, undefined);
    assert.equal(state.lastFailureAt, undefined);
    assert.equal(state.lastSuccessAt, undefined);
  });

  void it("decrements halfOpenRequests on recordSuccess in HALF_OPEN", async () => {
    const { circuitBreaker } = createTestHarness(SHORT_COOLDOWN_POLICY);
    circuitBreaker.reset("acc-1");

    // Trip → HALF_OPEN
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.shouldAllowRequest("acc-1");

    assert.equal(circuitBreaker.getState("acc-1")!.halfOpenRequests, 1);

    // Record success, which should decrement halfOpenRequests
    await circuitBreaker.recordSuccess("acc-1");

    const state = circuitBreaker.getState("acc-1")!;
    // After success but before reaching threshold, should be HALF_OPEN with 0 halfOpenRequests
    assert.equal(state.halfOpenRequests, 0);
  });

  void it("decrements halfOpenRequests on recordFailure in HALF_OPEN", async () => {
    const { circuitBreaker } = createTestHarness(SHORT_COOLDOWN_POLICY);
    circuitBreaker.reset("acc-1");

    // Trip → HALF_OPEN
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.recordFailure("acc-1");
    await circuitBreaker.shouldAllowRequest("acc-1");

    assert.equal(circuitBreaker.getState("acc-1")!.halfOpenRequests, 1);

    // Record failure in HALF_OPEN — decrements and re-opens
    await circuitBreaker.recordFailure("acc-1");

    const state = circuitBreaker.getState("acc-1")!;
    assert.equal(state.halfOpenRequests, 0);
    assert.equal(state.state, "OPEN");
  });

  void it("handles configuration via fromConfig with partial overrides", () => {
    const policy = CircuitBreakerPolicy.fromConfig({
      failureThreshold: 10,
      cooldownDurationMs: 15_000,
      halfOpenMaxRequests: 5
    } as CircuitBreakerConfig);

    assert.equal(policy.failureThreshold, 10);
    assert.equal(policy.successThreshold, 3); // default
    assert.equal(policy.cooldownDurationMs, 15_000);
    assert.equal(policy.halfOpenMaxRequests, 5);
    assert.equal(policy.rollingWindowMs, 60_000); // default
  });
});

// ---------------------------------------------------------------------------
// Configuration loading
// ---------------------------------------------------------------------------

void describe("Configuration from config system", () => {
  void it("uses defaults when no circuitBreaker config in GatewayConfig", () => {
    const policy = CircuitBreakerPolicy.fromConfig(undefined);
    assert.equal(policy.failureThreshold, 5);
    assert.equal(policy.successThreshold, 3);
    assert.equal(policy.cooldownDurationMs, 30_000);
    assert.equal(policy.halfOpenMaxRequests, 3);
    assert.equal(policy.rollingWindowMs, 60_000);
  });

  void it("accepts circuit breaker config values", () => {
    const policy = CircuitBreakerPolicy.fromConfig({
      failureThreshold: 7,
      successThreshold: 4,
      cooldownDurationMs: 45_000,
      halfOpenMaxRequests: 5,
      rollingWindowMs: 120_000
    });

    assert.equal(policy.failureThreshold, 7);
    assert.equal(policy.successThreshold, 4);
    assert.equal(policy.cooldownDurationMs, 45_000);
    assert.equal(policy.halfOpenMaxRequests, 5);
    assert.equal(policy.rollingWindowMs, 120_000);
  });
});
