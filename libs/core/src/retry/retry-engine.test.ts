import { describe, it } from "node:test";
import assert from "node:assert/strict";

import type { EventBus } from "../application/ports/event-bus.js";
import type { AccountStatus } from "../domain/account/index.js";
import type { GatewayEventMap } from "../domain/events/index.js";
import type { RuntimeStateEventMap } from "../state/index.js";
import type { RetryConfig } from "../domain/config/index.js";
import type { Result } from "@aigateway/shared";

import { AccountManager } from "../account-manager/account-manager.js";
import { CircuitBreaker } from "../circuit-breaker/circuit-breaker.js";
import { CircuitBreakerPolicy } from "../circuit-breaker/policy.js";
import { createInProcessEventBus } from "../application/ports/event-bus.js";
import { createRuntimeState } from "../state/index.js";

import { RetryEngine } from "./retry-engine.js";
import { RetryPolicy } from "./policy.js";
import { FakeClock } from "./clock.js";
import { FixedBackoff, LinearBackoff, ExponentialBackoff, ExponentialJitterBackoff, getBackoffCalculator } from "./backoff.js";
import { isRetryableError as checkIsRetryable } from "./context.js";
import type { RetryError } from "./errors.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type PublishedEvent = {
  readonly name: string;
  readonly payload: Record<string, unknown>;
};

interface TestContext {
  engine: RetryEngine;
  clock: FakeClock;
  events: PublishedEvent[];
  eventBus: EventBus<RuntimeStateEventMap>;
  circuitBreaker?: CircuitBreaker;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function createEvents(): { events: PublishedEvent[]; eventBus: EventBus<RuntimeStateEventMap> } {
  const events: PublishedEvent[] = [];
  const eventBus = createInProcessEventBus<RuntimeStateEventMap>();

  const originalPublish = eventBus.publish.bind(eventBus);
  eventBus.publish = async (event: any) => {
    events.push({ name: event.name, payload: event.payload as Record<string, unknown> });
    return originalPublish(event as any);
  };

  return { events, eventBus };
}

function createTestContext(
  overrides: {
    maxAttempts?: number;
    initialDelayMs?: number;
    maxDelayMs?: number;
    maxElapsedTimeMs?: number;
    backoffCalculator?: string;
    withCircuitBreaker?: boolean;
  } = {}
): TestContext {
  const { events, eventBus } = createEvents();
  const clock = new FakeClock(1000);

  const policy = RetryPolicy.create({
    maxAttempts: overrides.maxAttempts ?? 3,
    initialDelayMs: overrides.initialDelayMs ?? 100,
    maxDelayMs: overrides.maxDelayMs ?? 1000,
    backoffStrategy: (overrides.backoffCalculator ?? "exponential") as any,
    maxElapsedTimeMs: overrides.maxElapsedTimeMs ?? 10_000
  });

  let circuitBreaker: CircuitBreaker | undefined;

  if (overrides.withCircuitBreaker === true) {
    const runtimeState = createRuntimeState({
      eventBus,
      initialState: {
        configuration: {
          server: { host: "0.0.0.0", port: 8080 },
          providers: {},
          accounts: [
            { id: "acc-1", providerId: "test", label: "Test Account", apiKeyRef: "ref://key", priority: 10, weight: 1, enabled: true, status: "ACTIVE" as AccountStatus }
          ],
          aliases: {},
          affinity: {}
        }
      }
    });

    const accountManager = new AccountManager({ runtimeState, eventBus });
    accountManager.loadAccounts();

    circuitBreaker = new CircuitBreaker({
      accountManager,
      eventBus,
      policy: CircuitBreakerPolicy.create({
        failureThreshold: 2,
        successThreshold: 1,
        cooldownDurationMs: 10_000,
        halfOpenMaxRequests: 1,
        rollingWindowMs: 60_000
      })
    });
  }

  const engine = new RetryEngine({
    policy,
    clock,
    eventBus,
    ...(circuitBreaker !== undefined ? { circuitBreaker } : {})
  });

  return { engine, clock, events, eventBus, ...(circuitBreaker !== undefined ? { circuitBreaker } : {}) };
}

function findEvent(events: PublishedEvent[], name: string): PublishedEvent | undefined {
  return events.find(e => e.name === name);
}

function filterEvents(events: PublishedEvent[], name: string): PublishedEvent[] {
  return events.filter(e => e.name === name);
}

async function assertOk<T>(result: Result<T, RetryError>): Promise<T> {
  assert.equal(result.ok, true);
  return (result as { ok: true; value: T }).value;
}

function assertError(result: Result<unknown, RetryError>, code: string): RetryError {
  assert.equal(result.ok, false);
  const error = (result as { ok: false; error: RetryError }).error;
  assert.equal(error.code, code);
  return error;
}

// ---------------------------------------------------------------------------
// RetryPolicy
// ---------------------------------------------------------------------------

void describe("RetryPolicy", () => {
  void it("applies defaults when no config is provided", () => {
    const policy = RetryPolicy.fromConfig(undefined);
    assert.equal(policy.maxAttempts, 3);
    assert.equal(policy.initialDelayMs, 1_000);
    assert.equal(policy.maxDelayMs, 30_000);
    assert.equal(policy.backoffStrategy, "exponential");
    assert.equal(policy.maxElapsedTimeMs, 120_000);
  });

  void it("uses provided config values", () => {
    const policy = RetryPolicy.fromConfig({
      maxAttempts: 5,
      initialDelayMs: 500,
      maxDelayMs: 5_000,
      backoffStrategy: "fixed",
      maxElapsedTimeMs: 60_000
    });
    assert.equal(policy.maxAttempts, 5);
    assert.equal(policy.initialDelayMs, 500);
    assert.equal(policy.maxDelayMs, 5_000);
    assert.equal(policy.backoffStrategy, "fixed");
    assert.equal(policy.maxElapsedTimeMs, 60_000);
  });

  void it("creates with custom values", () => {
    const policy = RetryPolicy.create({
      maxAttempts: 2,
      initialDelayMs: 50,
      maxDelayMs: 200,
      backoffStrategy: "linear",
      maxElapsedTimeMs: 5_000
    });
    assert.equal(policy.maxAttempts, 2);
    assert.equal(policy.backoffStrategy, "linear");
  });

  void it("is frozen (immutable)", () => {
    const policy = RetryPolicy.create({
      maxAttempts: 3,
      initialDelayMs: 100,
      maxDelayMs: 1000,
      backoffStrategy: "exponential",
      maxElapsedTimeMs: 10_000
    });
    assert.equal(Object.isFrozen(policy), true);
  });

  void it("partially overrides config defaults", () => {
    const policy = RetryPolicy.fromConfig({
      maxAttempts: 10,
      backoffStrategy: "fixed"
    } as RetryConfig);
    assert.equal(policy.maxAttempts, 10);
    assert.equal(policy.initialDelayMs, 1_000); // default
    assert.equal(policy.backoffStrategy, "fixed");
  });
});

// ---------------------------------------------------------------------------
// Backoff calculators
// ---------------------------------------------------------------------------

void describe("BackoffCalculator", () => {
  void describe("FixedBackoff", () => {
    const calc = new FixedBackoff();

    void it("returns initialDelayMs capped at maxDelayMs", () => {
      assert.equal(calc.calculate(1, 100, 1000), 100);
      assert.equal(calc.calculate(5, 100, 1000), 100);
    });

    void it("caps at maxDelayMs", () => {
      assert.equal(calc.calculate(1, 2000, 1000), 1000);
    });
  });

  void describe("LinearBackoff", () => {
    const calc = new LinearBackoff();

    void it("scales linearly with attempt number", () => {
      assert.equal(calc.calculate(1, 100, 5000), 100);
      assert.equal(calc.calculate(2, 100, 5000), 200);
      assert.equal(calc.calculate(3, 100, 5000), 300);
    });

    void it("caps at maxDelayMs", () => {
      assert.equal(calc.calculate(10, 100, 500), 500);
    });
  });

  void describe("ExponentialBackoff", () => {
    const calc = new ExponentialBackoff();

    void it("grows exponentially with attempt number", () => {
      assert.equal(calc.calculate(1, 100, 5000), 100);
      assert.equal(calc.calculate(2, 100, 5000), 200);
      assert.equal(calc.calculate(3, 100, 5000), 400);
      assert.equal(calc.calculate(4, 100, 5000), 800);
    });

    void it("caps at maxDelayMs", () => {
      assert.equal(calc.calculate(10, 100, 1000), 1000);
    });
  });

  void describe("ExponentialJitterBackoff", () => {
    const calc = new ExponentialJitterBackoff();

    void it("returns a value between 0 and the capped delay", () => {
      for (let i = 0; i < 50; i++) {
        const result = calc.calculate(3, 100, 5000);
        assert.ok(result >= 0);
        assert.ok(result <= 400); // 100 * 2^2 = 400 = capped
      }
    });

    void it("returns 0 sometimes", () => {
      let sawZero = false;
      for (let i = 0; i < 200; i++) {
        if (calc.calculate(1, 100, 5000) === 0) {
          sawZero = true;
          break;
        }
      }
      assert.equal(sawZero, true);
    });
  });
});

// ---------------------------------------------------------------------------
// FakeClock
// ---------------------------------------------------------------------------

void describe("FakeClock", () => {
  void it("returns configured initial time", () => {
    const clock = new FakeClock(5000);
    assert.equal(clock.now(), 5000);
  });

  void it("advances time on delay", async () => {
    const clock = new FakeClock(1000);
    await clock.delay(500);
    assert.equal(clock.now(), 1500);
  });

  void it("supports manual advance", () => {
    const clock = new FakeClock(1000);
    clock.advance(200);
    assert.equal(clock.now(), 1200);
  });

  void it("supports explicit setTime", () => {
    const clock = new FakeClock(1000);
    clock.setTime(9999);
    assert.equal(clock.now(), 9999);
  });
});

// ---------------------------------------------------------------------------
// RetryEngine — Success scenarios
// ---------------------------------------------------------------------------

void describe("RetryEngine", () => {
  void describe("success scenarios", () => {
    void it("returns value on first attempt when operation succeeds", async () => {
      const { engine, events } = createTestContext();
      const result = await engine.execute("req-1", async () => "hello");

      const value = await assertOk(result);
      assert.equal(value, "hello");

      // No retry events should be published
      assert.equal(events.length, 0);
    });

    void it("succeeds on first attempt with a numeric value", async () => {
      const { engine } = createTestContext();
      const result = await engine.execute("req-1", async () => 42);

      const value = await assertOk(result);
      assert.equal(value, 42);
    });

    void it("succeeds on first attempt with an object", async () => {
      const { engine } = createTestContext();
      const result = await engine.execute("req-1", async () => ({ key: "value" }));

      const value = await assertOk<{ key: string }>(result);
      assert.equal(value.key, "value");
    });

    void it("succeeds after retries", async () => {
      const { engine, events } = createTestContext();
      let callCount = 0;

      const result = await engine.execute("req-1", async () => {
        callCount++;
        if (callCount < 3) {
          throw new Error("temporary failure");
        }
        return "success";
      });

      const value = await assertOk(result);
      assert.equal(value, "success");
      assert.equal(callCount, 3);
    });

    void it("publishes RetrySucceeded event after successful retry", async () => {
      const { engine, events } = createTestContext();
      let callCount = 0;

      await engine.execute("req-1", async () => {
        callCount++;
        if (callCount < 2) {
          throw new Error("temporary failure");
        }
        return "ok";
      });

      const succeeded = findEvent(events, "RetrySucceeded");
      assert.notEqual(succeeded, undefined);
      assert.equal(succeeded?.payload.attempt, 2);
      assert.equal(succeeded?.payload.totalAttempts, 2);
    });
  });

  // -----------------------------------------------------------------------
  // Max attempts
  // -----------------------------------------------------------------------

  void describe("max attempts", () => {
    void it("exhausts retries when operation keeps failing", async () => {
      const { engine, events } = createTestContext({ maxAttempts: 3 });
      let callCount = 0;

      const result = await engine.execute("req-1", async () => {
        callCount++;
        throw new Error("persistent failure");
      });

      const error = assertError(result, "MAX_ATTEMPTS_EXCEEDED");
      assert.equal(error.attempts, 3);
      assert.equal(callCount, 3);

      // Should have RetryExhausted event
      const exhausted = findEvent(events, "RetryExhausted");
      assert.notEqual(exhausted, undefined);
      assert.equal(exhausted?.payload.attempts, 3);
    });

    void it("exhausts after exactly maxAttempts calls", async () => {
      const { engine } = createTestContext({ maxAttempts: 5 });
      let callCount = 0;

      const result = await engine.execute("req-1", async () => {
        callCount++;
        throw new Error("fail");
      });

      assertError(result, "MAX_ATTEMPTS_EXCEEDED");
      assert.equal(callCount, 5);
    });

    void it("fails immediately when maxAttempts is 1 and operation fails", async () => {
      const { engine, events } = createTestContext({ maxAttempts: 1 });

      const result = await engine.execute("req-1", async () => {
        throw new Error("fail");
      });

      assertError(result, "MAX_ATTEMPTS_EXCEEDED");
      assert.equal(events.length, 1); // Only RetryExhausted
      assert.equal(events[0]?.name, "RetryExhausted");
    });

    void it("succeeds on first try when maxAttempts is 1", async () => {
      const { engine } = createTestContext({ maxAttempts: 1 });

      const result = await engine.execute("req-1", async () => "single");
      const value = await assertOk(result);
      assert.equal(value, "single");
    });

    void it("publishes RetryFailed events before RetryExhausted", async () => {
      const { engine, events } = createTestContext({ maxAttempts: 3 });

      await engine.execute("req-1", async () => {
        throw new Error("fail");
      });

      const retryFailed = filterEvents(events, "RetryFailed");
      const exhausted = findEvent(events, "RetryExhausted");

      // RetryFailed should fire for attempts 2 and 3, but not attempt 1
      assert.equal(retryFailed.length, 2);
      assert.equal(retryFailed[0]?.payload.attempt, 2);
      assert.equal(retryFailed[0]?.payload.willRetry, true);
      assert.equal(retryFailed[1]?.payload.attempt, 3);
      assert.equal(retryFailed[1]?.payload.willRetry, false);
      assert.notEqual(exhausted, undefined);
    });
  });

  // -----------------------------------------------------------------------
  // Max elapsed time
  // -----------------------------------------------------------------------

  void describe("max elapsed time", () => {
    void it("exhausts when elapsed time exceeds limit", async () => {
      const { engine, clock, events } = createTestContext({
        maxAttempts: 10,
        maxElapsedTimeMs: 500
      });
      let callCount = 0;

      // Each delay of 300ms × 2 retries = 600ms > 500ms limit
      const result = await engine.execute("req-1", async () => {
        callCount++;
        throw new Error("fail");
      });

      const error = assertError(result, "MAX_ELAPSED_TIME_EXCEEDED");
      assert.ok(callCount < 10); // Should not exhaust all 10 attempts
      assert.ok(callCount >= 2); // Should have made at least 2 attempts

      const exhausted = findEvent(events, "RetryExhausted");
      assert.notEqual(exhausted, undefined);
      assert.equal(exhausted?.payload.attempts, callCount);
    });

    void it("respects clock time for elapsed limit", async () => {
      const { engine, clock, events } = createTestContext({
        maxAttempts: 5,
        initialDelayMs: 100,
        maxElapsedTimeMs: 250,
        backoffCalculator: "fixed"
      });

      // Fixed backoff of 100ms, so:
      // Attempt 1: t=0, fail
      // Wait 100ms → t=100
      // Attempt 2: t=100, fail, elapsed=100 < 250
      // Wait 100ms → t=200
      // Attempt 3: t=200, fail, elapsed=200 < 250
      // Wait 100ms → t=300
      // Attempt 4: t=300, fail, elapsed=300 >= 250 → MAX_ELAPSED_TIME_EXCEEDED
      const result = await engine.execute("req-1", async () => {
        throw new Error("fail");
      });

      assertError(result, "MAX_ELAPSED_TIME_EXCEEDED");
    });
  });

  // -----------------------------------------------------------------------
  // Non-retryable errors
  // -----------------------------------------------------------------------

  void describe("non-retryable errors", () => {
    void it("returns NON_RETRYABLE on first attempt when error is not retryable", async () => {
      const { engine, events } = createTestContext();

      const result = await engine.execute("req-1", async () => {
        throw { code: "NON_RETRYABLE", message: "bad request" };
      });

      const error = assertError(result, "NON_RETRYABLE");
      assert.equal(error.attempts, 1);

      // No RetryFailed for initial attempt
      const retryFailed = findEvent(events, "RetryFailed");
      assert.equal(retryFailed, undefined);
    });

    void it("returns NON_RETRYABLE on retry when error is not retryable", async () => {
      const { engine, events } = createTestContext({ maxAttempts: 3 });
      let callCount = 0;

      const result = await engine.execute("req-1", async () => {
        callCount++;
        if (callCount === 1) {
          throw new Error("retryable");
        }
        throw { code: "NON_RETRYABLE", message: "bad request" };
      });

      const error = assertError(result, "NON_RETRYABLE");
      assert.equal(callCount, 2);
      assert.equal(error.attempts, 2);

      // RetryFailed should fire for the retry attempt that was non-retryable
      const retryFailed = filterEvents(events, "RetryFailed");
      assert.equal(retryFailed.length, 1);
      assert.equal(retryFailed[0]?.payload.attempt, 2);
      assert.equal(retryFailed[0]?.payload.willRetry, false);
    });

    void it("uses custom isRetryable function", async () => {
      const { engine } = createTestContext();

      const result = await engine.execute("req-1", async () => {
        throw new Error("this is a validation error");
      }, {
        isRetryable: (error) => {
          if (error instanceof Error && error.message.includes("validation")) {
            return false;
          }
          return true;
        }
      });

      assertError(result, "NON_RETRYABLE");
    });
  });

  // -----------------------------------------------------------------------
  // AbortSignal
  // -----------------------------------------------------------------------

  void describe("abort signal", () => {
    void it("cancels before start when signal already aborted", async () => {
      const { engine, events } = createTestContext();
      const controller = new AbortController();
      controller.abort();

      const result = await engine.execute("req-1", async () => "should not run", {
        abortSignal: controller.signal
      });

      const error = assertError(result, "CANCELLED");
      assert.equal(error.attempts, 0);

      const cancelledEvent = findEvent(events, "RetryCancelled");
      assert.notEqual(cancelledEvent, undefined);
    });

    void it("cancels during backoff delay", async () => {
      const { engine, events } = createTestContext({
        maxAttempts: 3,
        initialDelayMs: 5000,
        backoffCalculator: "fixed"
      });
      const controller = new AbortController();
      let callCount = 0;

      // Schedule abort after first failure (during the delay)
      const resultPromise = engine.execute("req-1", async () => {
        callCount++;
        if (callCount === 1) {
          throw new Error("fail");
        }
        return "ok";
      }, {
        abortSignal: controller.signal
      });

      // Trigger abort during the delay
      controller.abort();

      const result = await resultPromise;
      const error = assertError(result, "CANCELLED");
      assert.equal(error.attempts, 1);

      const cancelledEvent = findEvent(events, "RetryCancelled");
      assert.notEqual(cancelledEvent, undefined);
    });

    void it("cancels with reason from abort signal", async () => {
      const { engine, events } = createTestContext({
        maxAttempts: 3,
        initialDelayMs: 5000,
        backoffCalculator: "fixed"
      });
      const controller = new AbortController();
      let callCount = 0;

      const resultPromise = engine.execute("req-1", async () => {
        callCount++;
        throw new Error("fail");
      }, {
        abortSignal: controller.signal
      });

      controller.abort(new Error("timeout"));

      const result = await resultPromise;
      const error = assertError(result, "CANCELLED");

      const cancelledEvent = findEvent(events, "RetryCancelled");
      assert.notEqual(cancelledEvent, undefined);
      assert.ok(String(cancelledEvent?.payload.reason).includes("timeout"));
    });
  });

  // -----------------------------------------------------------------------
  // Event sequence
  // -----------------------------------------------------------------------

  void describe("event sequence", () => {
    void it("publishes correct event sequence on successful retry", async () => {
      const { engine, events } = createTestContext({
        maxAttempts: 3,
        initialDelayMs: 100,
        backoffCalculator: "fixed"
      });
      let callCount = 0;

      await engine.execute("req-1", async () => {
        callCount++;
        if (callCount < 3) {
          throw new Error("fail");
        }
        return "ok";
      });

      const names = events.map(e => e.name);

      // First failure → schedule retry → wait → start retry
      // Second failure → retry failed (willRetry=true) → schedule retry → wait → start retry
      // Third success → retry succeeded
      assert.deepEqual(names, [
        "RetryScheduled",
        "RetryStarted",
        "RetryFailed",
        "RetryScheduled",
        "RetryStarted",
        "RetrySucceeded"
      ]);
    });

    void it("publishes RetryScheduled with correct delay", async () => {
      const { engine, events } = createTestContext({
        initialDelayMs: 200,
        backoffCalculator: "fixed"
      });

      await engine.execute("req-1", async () => {
        throw new Error("fail");
      }, { isRetryable: () => true });

      const scheduled = filterEvents(events, "RetryScheduled");
      assert.ok(scheduled.length >= 1);
      assert.equal(scheduled[0]?.payload.delayMs, 200);
    });

    void it("publishes RetryStarted with correct strategy name", async () => {
      const { engine, events } = createTestContext({
        backoffCalculator: "exponential"
      });

      await engine.execute("req-1", async () => {
        throw new Error("fail");
      });

      const started = findEvent(events, "RetryStarted");
      assert.notEqual(started, undefined);
      assert.equal(started?.payload.strategy, "exponential");
    });

    void it("publishes RetryFailed with willRetry=true before next retry", async () => {
      const { engine, events } = createTestContext({
        maxAttempts: 3,
        initialDelayMs: 100,
        backoffCalculator: "fixed"
      });

      await engine.execute("req-1", async () => {
        throw new Error("fail");
      });

      const retryFailed = filterEvents(events, "RetryFailed");
      assert.equal(retryFailed.length, 2);
      assert.equal(retryFailed[0]?.payload.willRetry, true);
      assert.equal(retryFailed[1]?.payload.willRetry, false);
    });

    void it("publishes RetryCancelled on abort during retry", async () => {
      const { engine, events } = createTestContext({
        maxAttempts: 5,
        initialDelayMs: 1000,
        backoffCalculator: "fixed"
      });
      const controller = new AbortController();
      let callCount = 0;

      const resultPromise = engine.execute("req-1", async () => {
        callCount++;
        throw new Error("fail");
      }, {
        abortSignal: controller.signal
      });

      controller.abort();

      await resultPromise;
      const cancelled = findEvent(events, "RetryCancelled");
      assert.notEqual(cancelled, undefined);
    });
  });

  // -----------------------------------------------------------------------
  // Backoff strategies
  // -----------------------------------------------------------------------

  void describe("backoff strategies", () => {
    void it("uses fixed backoff strategy", async () => {
      const { engine, clock, events } = createTestContext({
        maxAttempts: 3,
        initialDelayMs: 50,
        backoffCalculator: "fixed"
      });
      let callCount = 0;

      await engine.execute("req-1", async () => {
        callCount++;
        throw new Error("fail");
      });

      // Each retry should have delayMs = 50
      const scheduled = filterEvents(events, "RetryScheduled");
      for (const event of scheduled) {
        assert.equal(event.payload.delayMs, 50);
      }
    });

    void it("uses linear backoff strategy", async () => {
      const { engine, clock, events } = createTestContext({
        maxAttempts: 4,
        initialDelayMs: 100,
        maxDelayMs: 5000,
        backoffCalculator: "linear"
      });
      let callCount = 0;

      await engine.execute("req-1", async () => {
        callCount++;
        throw new Error("fail");
      });

      // attempt 1 (initial failure): delay = 100 * 1 = 100
      // attempt 2 (1st retry failure): delay = 100 * 2 = 200
      // attempt 3 (2nd retry failure): delay = 100 * 3 = 300
      const scheduled = filterEvents(events, "RetryScheduled");
      assert.equal(scheduled[0]?.payload.delayMs, 100);
      assert.equal(scheduled[1]?.payload.delayMs, 200);
      assert.equal(scheduled[2]?.payload.delayMs, 300);
    });

    void it("uses exponential backoff strategy", async () => {
      const { engine, clock, events } = createTestContext({
        maxAttempts: 4,
        initialDelayMs: 100,
        maxDelayMs: 5000,
        backoffCalculator: "exponential"
      });
      let callCount = 0;

      await engine.execute("req-1", async () => {
        callCount++;
        throw new Error("fail");
      });

      // attempt 1 (initial failure): delay = 100 * 2^0 = 100
      // attempt 2 (1st retry failure): delay = 100 * 2^1 = 200
      // attempt 3 (2nd retry failure): delay = 100 * 2^2 = 400
      const scheduled = filterEvents(events, "RetryScheduled");
      assert.equal(scheduled[0]?.payload.delayMs, 100);
      assert.equal(scheduled[1]?.payload.delayMs, 200);
      assert.equal(scheduled[2]?.payload.delayMs, 400);
    });

    void it("respects maxDelayMs cap", async () => {
      const { engine, clock, events } = createTestContext({
        maxAttempts: 5,
        initialDelayMs: 100,
        maxDelayMs: 250,
        backoffCalculator: "exponential"
      });
      let callCount = 0;

      await engine.execute("req-1", async () => {
        callCount++;
        throw new Error("fail");
      });

      // attempt 1: 100, attempt 2: 200, attempt 3: 400→250, attempt 4: 800→250
      const scheduled = filterEvents(events, "RetryScheduled");
      for (const event of scheduled) {
        assert.ok((event.payload.delayMs as number) <= 250);
      }
    });

    void it("uses custom backoff calculator", async () => {
      const { events, eventBus } = createEvents();
      const clock = new FakeClock(1000);
      const customCalc = new FixedBackoff();
      const policy = RetryPolicy.create({
        maxAttempts: 3,
        initialDelayMs: 999,
        maxDelayMs: 5000,
        backoffStrategy: "exponential",
        maxElapsedTimeMs: 10_000
      });

      const engine = new RetryEngine({
        policy,
        clock,
        eventBus,
        backoffCalculator: customCalc
      });

      let callCount = 0;
      await engine.execute("req-1", async () => {
        callCount++;
        throw new Error("fail");
      });

      // Should use fixed backoff (999) regardless of policy's exponential strategy
      const scheduled = filterEvents(events, "RetryScheduled");
      for (const event of scheduled) {
        assert.equal(event.payload.delayMs, 999);
      }
    });
  });

  // -----------------------------------------------------------------------
  // Clock abstraction
  // -----------------------------------------------------------------------

  void describe("clock interaction", () => {
    void it("advances fake clock on retry delays", async () => {
      const { engine, clock } = createTestContext({
        maxAttempts: 3,
        initialDelayMs: 100,
        backoffCalculator: "fixed"
      });
      let callCount = 0;

      const startTime = clock.now();
      await engine.execute("req-1", async () => {
        callCount++;
        throw new Error("fail");
      });

      // Fixed 100ms delay per retry, 2 retries = 200ms elapsed
      const endTime = clock.now();
      assert.equal(endTime - startTime, 200);
      assert.equal(callCount, 3);
    });

    void it("tracks elapsed time correctly", async () => {
      const { engine, clock, events } = createTestContext({
        maxAttempts: 3,
        initialDelayMs: 100,
        backoffCalculator: "fixed"
      });
      let callCount = 0;

      await engine.execute("req-1", async () => {
        callCount++;
        throw new Error("fail");
      });

      // Elapsed time in RetryExhausted should reflect total clock advance
      const exhausted = findEvent(events, "RetryExhausted");
      assert.notEqual(exhausted, undefined);
      assert.ok((exhausted?.payload.totalElapsedMs as number) > 0);
    });
  });

  // -----------------------------------------------------------------------
  // Circuit breaker integration
  // -----------------------------------------------------------------------

  void describe("circuit breaker integration", () => {
    void it("records failure on circuit breaker on retry", async () => {
      const { engine, events, circuitBreaker } = createTestContext({
        maxAttempts: 3,
        initialDelayMs: 100,
        backoffCalculator: "fixed",
        withCircuitBreaker: true
      });
      let callCount = 0;

      await engine.execute("req-1", async () => {
        callCount++;
        throw new Error("fail");
      }, { accountId: "acc-1" });

      // Should have circuit failure events from the circuit breaker
      const circuitFailures = filterEvents(events, "CircuitFailureRecorded");
      assert.ok(circuitFailures.length >= 2); // At least 2 retries
    });

    void it("does not record circuit failure when no accountId", async () => {
      const { engine, events } = createTestContext({
        maxAttempts: 3,
        initialDelayMs: 100,
        backoffCalculator: "fixed",
        withCircuitBreaker: true
      });

      await engine.execute("req-1", async () => {
        throw new Error("fail");
      });
      // No accountId → no circuit interaction

      const circuitFailures = filterEvents(events, "CircuitFailureRecorded");
      assert.equal(circuitFailures.length, 0);
    });

    void it("cancels retry when circuit breaker blocks", async () => {
      const { engine, events, circuitBreaker } = createTestContext({
        maxAttempts: 5,
        initialDelayMs: 100,
        backoffCalculator: "fixed",
        withCircuitBreaker: true
      });
      let callCount = 0;

      // Record failures to trip the circuit (threshold = 2)
      await circuitBreaker!.recordFailure("acc-1");
      await circuitBreaker!.recordFailure("acc-1");

      const result = await engine.execute("req-1", async () => {
        callCount++;
        throw new Error("fail");
      }, { accountId: "acc-1" });

      // After 2 failures, circuit should be OPEN and cancel retries
      const cancelled = findEvent(events, "RetryCancelled");
      assert.notEqual(cancelled, undefined);
      const error = assertError(result, "CANCELLED");
    });
  });

  // -----------------------------------------------------------------------
  // Multiple requests isolation
  // -----------------------------------------------------------------------

  void describe("request isolation", () => {
    void it("handles multiple independent requests", async () => {
      const { engine } = createTestContext({ maxAttempts: 3, backoffCalculator: "fixed" });

      const [result1, result2] = await Promise.all([
        engine.execute("req-1", async () => {
          throw new Error("fail");
        }),
        engine.execute("req-2", async () => "success")
      ]);

      assertError(result1, "MAX_ATTEMPTS_EXCEEDED");
      const val2 = await assertOk(result2);
      assert.equal(val2, "success");
    });
  });

  // -----------------------------------------------------------------------
  // Edge cases
  // -----------------------------------------------------------------------

  void describe("edge cases", () => {
    void it("handles operation returning undefined", async () => {
      const { engine } = createTestContext();

      const result = await engine.execute("req-1", async () => undefined);
      const value = await assertOk(result);
      assert.equal(value, undefined);
    });

    void it("handles operation returning null", async () => {
      const { engine } = createTestContext();

      const result = await engine.execute("req-1", async () => null);
      const value = await assertOk(result);
      assert.equal(value, null);
    });

    void it("handles operation returning empty string", async () => {
      const { engine } = createTestContext();

      const result = await engine.execute("req-1", async () => "");
      const value = await assertOk(result);
      assert.equal(value, "");
    });

    void it("reports correct attempt count in error", async () => {
      const { engine } = createTestContext({ maxAttempts: 4 });

      const result = await engine.execute("req-1", async () => {
        throw new Error("fail");
      });

      const error = assertError(result, "MAX_ATTEMPTS_EXCEEDED");
      assert.equal(error.attempts, 4);
    });

    void it("includes lastError in RetryExhausted event", async () => {
      const { engine, events } = createTestContext({ maxAttempts: 2 });

      await engine.execute("req-1", async () => {
        throw new Error("last error message");
      });

      const exhausted = findEvent(events, "RetryExhausted");
      assert.notEqual(exhausted, undefined);
      assert.notEqual(exhausted?.payload.lastError, undefined);
    });

    void it("includes lastError in MAX_ATTEMPTS_EXCEEDED error", async () => {
      const { engine } = createTestContext({ maxAttempts: 2 });

      const result = await engine.execute("req-1", async () => {
        throw new Error("specific error");
      });

      const error = assertError(result, "MAX_ATTEMPTS_EXCEEDED");
      assert.notEqual(error.lastError, undefined);
    });

    void it("succeeds on the very last retry attempt", async () => {
      const { engine } = createTestContext({ maxAttempts: 5 });
      let callCount = 0;

      const result = await engine.execute("req-1", async () => {
        callCount++;
        if (callCount < 5) {
          throw new Error("fail");
        }
        return "last-chance";
      });

      const value = await assertOk(result);
      assert.equal(value, "last-chance");
      assert.equal(callCount, 5);
    });

    void it("only publishes RetryScheduled for attempts that are retried", async () => {
      const { engine, events } = createTestContext({ maxAttempts: 3 });

      await engine.execute("req-1", async () => {
        throw new Error("fail");
      });

      // RetryScheduled for attempts 2, 3 (not for attempt 4 since we exhausted at 3)
      const scheduled = filterEvents(events, "RetryScheduled");
      assert.equal(scheduled.length, 2);
    });

    void it("does not publish duplicate events on success", async () => {
      const { engine, events } = createTestContext();

      await engine.execute("req-1", async () => "direct-success");

      // No events should be published for a direct success
      assert.equal(events.length, 0);
    });

    void it("handles very fast retry delays correctly", async () => {
      const { engine, clock } = createTestContext({
        maxAttempts: 3,
        initialDelayMs: 1,
        backoffCalculator: "fixed"
      });
      let callCount = 0;

      const result = await engine.execute("req-1", async () => {
        callCount++;
        if (callCount < 3) {
          throw new Error("fail");
        }
        return "fast";
      });

      const value = await assertOk(result);
      assert.equal(value, "fast");
      assert.equal(callCount, 3);
    });

    void it("handles zero initial delay", async () => {
      const { engine, clock } = createTestContext({
        maxAttempts: 2,
        initialDelayMs: 0,
        backoffCalculator: "fixed"
      });
      let callCount = 0;

      const result = await engine.execute("req-1", async () => {
        callCount++;
        if (callCount < 2) {
          throw new Error("fail");
        }
        return "zero-delay";
      });

      const value = await assertOk(result);
      assert.equal(value, "zero-delay");
      assert.equal(callCount, 2);
    });

    void it("uses exponential by default when unknown strategy", async () => {
      const clock = new FakeClock(1000);
      const { events, eventBus } = createEvents();
      const policy = RetryPolicy.create({
        maxAttempts: 3,
        initialDelayMs: 100,
        maxDelayMs: 5000,
        backoffStrategy: "unknown" as any,
        maxElapsedTimeMs: 10_000
      });

      const engine = new RetryEngine({ policy, clock, eventBus });
      let callCount = 0;

      await engine.execute("req-1", async () => {
        callCount++;
        throw new Error("fail");
      });

      const scheduled = filterEvents(events, "RetryScheduled");
      // Exponential: 100 * 2^0 = 100, 100 * 2^1 = 200
      assert.equal(scheduled[0]?.payload.delayMs, 100);
      assert.equal(scheduled[1]?.payload.delayMs, 200);
    });

    void it("handles requestId correctly in all events", async () => {
      const { engine, events } = createTestContext({
        maxAttempts: 2,
        backoffCalculator: "fixed"
      });

      await engine.execute("custom-req-id", async () => {
        throw new Error("fail");
      });

      for (const event of events) {
        assert.equal(event.payload.requestId, "custom-req-id");
      }
    });
  });

  // -----------------------------------------------------------------------
  // RetryContext
  // -----------------------------------------------------------------------

  void describe("RetryContext", () => {
    void it("isRetryableError detects NON_RETRYABLE code", () => {
      assert.equal(checkIsRetryable({ code: "NON_RETRYABLE" }), false);
      assert.equal(checkIsRetryable({ code: "SOME_OTHER" }), true);
      assert.equal(checkIsRetryable(new Error("generic")), true);
    });
  });
});
