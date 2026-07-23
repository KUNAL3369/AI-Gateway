import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createDomainEvent,
  createInProcessEventBus
} from "../dist/index.js";

test("publish notifies subscribers in registration order", async () => {
  const bus = createInProcessEventBus();
  const calls = [];
  const event = createDomainEvent("RequestStarted", {
    requestId: "request-1"
  });

  bus.subscribe("RequestStarted", () => {
    calls.push("first");
  });
  bus.subscribe("RequestStarted", () => {
    calls.push("second");
  });

  const result = await bus.publish(event);

  assert.deepEqual(calls, ["first", "second"]);
  assert.equal(result.listenerCount, 2);
  assert.deepEqual(result.failures, []);
});

test("publish awaits asynchronous listeners while preserving order", async () => {
  const bus = createInProcessEventBus();
  const calls = [];
  const event = createDomainEvent("RetryScheduled", {
    requestId: "request-1",
    attempt: 2,
    delayMs: 25,
    reason: "rate-limit"
  });

  bus.subscribe("RetryScheduled", async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
    calls.push("first");
  });
  bus.subscribe("RetryScheduled", () => {
    calls.push("second");
  });

  await bus.publish(event);

  assert.deepEqual(calls, ["first", "second"]);
});

test("one failing listener does not prevent later listeners from running", async () => {
  const bus = createInProcessEventBus();
  const calls = [];
  const event = createDomainEvent("ProviderFailed", {
    providerId: "openai",
    error: new Error("provider failed")
  });

  bus.subscribe("ProviderFailed", () => {
    calls.push("first");
  });
  bus.subscribe("ProviderFailed", () => {
    throw new Error("listener failed");
  });
  bus.subscribe("ProviderFailed", () => {
    calls.push("third");
  });

  const result = await bus.publish(event);

  assert.deepEqual(calls, ["first", "third"]);
  assert.equal(result.listenerCount, 3);
  assert.equal(result.failures.length, 1);
  assert.equal(result.failures[0].listenerIndex, 1);
  assert.equal(result.failures[0].error.message, "listener failed");
});

test("once listener runs only once", async () => {
  const bus = createInProcessEventBus();
  const event = createDomainEvent("CircuitOpened", {
    subjectId: "account-1",
    reason: "threshold"
  });
  let calls = 0;

  bus.once("CircuitOpened", () => {
    calls += 1;
  });

  await bus.publish(event);
  await bus.publish(event);

  assert.equal(calls, 1);
});

test("subscription unsubscribe removes the listener", async () => {
  const bus = createInProcessEventBus();
  const event = createDomainEvent("CircuitClosed", {
    subjectId: "account-1",
    reason: "probe-success"
  });
  let calls = 0;

  const subscription = bus.subscribe("CircuitClosed", () => {
    calls += 1;
  });

  await bus.publish(event);
  subscription.unsubscribe();
  await bus.publish(event);

  assert.equal(calls, 1);
});

test("bus unsubscribe removes a specific listener", async () => {
  const bus = createInProcessEventBus();
  const event = createDomainEvent("AccountCooldownStarted", {
    accountId: "account-1",
    reason: "quota"
  });
  let calls = 0;
  const listener = () => {
    calls += 1;
  };

  bus.subscribe("AccountCooldownStarted", listener);
  assert.equal(bus.unsubscribe("AccountCooldownStarted", listener), true);

  const result = await bus.publish(event);

  assert.equal(calls, 0);
  assert.equal(result.listenerCount, 0);
});

test("listeners are isolated by event type", async () => {
  const bus = createInProcessEventBus();
  let requestCalls = 0;
  let configCalls = 0;

  bus.subscribe("RequestCompleted", () => {
    requestCalls += 1;
  });
  bus.subscribe("ConfigReloadSucceeded", () => {
    configCalls += 1;
  });

  await bus.publish(
    createDomainEvent("ConfigReloadSucceeded", {
      reason: "manual-reload"
    })
  );

  assert.equal(requestCalls, 0);
  assert.equal(configCalls, 1);
});

test("clear removes listeners", async () => {
  const bus = createInProcessEventBus();
  let calls = 0;

  bus.subscribe("ConfigReloadStarted", () => {
    calls += 1;
  });
  bus.clear("ConfigReloadStarted");

  await bus.publish(
    createDomainEvent("ConfigReloadStarted", {
      reason: "manual-reload"
    })
  );

  assert.equal(calls, 0);
});
