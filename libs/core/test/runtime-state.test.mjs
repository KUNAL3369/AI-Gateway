import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createInProcessEventBus,
  createRuntimeState
} from "../dist/index.js";

function createConfig() {
  return {
    server: {
      host: "127.0.0.1",
      port: 8787
    },
    providers: {
      openai: {
        type: "openai",
        enabled: true
      }
    },
    accounts: [
      {
        id: "account-1",
        providerId: "openai",
        label: "Primary",
        apiKeyRef: "env:OPENAI_API_KEY",
        priority: 1,
        weight: 1,
        enabled: true,
        status: "ACTIVE"
      }
    ],
    aliases: {},
    affinity: {}
  };
}

function createState() {
  const eventBus = createInProcessEventBus();
  const state = createRuntimeState({ eventBus });
  return { eventBus, state };
}

test("RuntimeState stores configuration and exposes immutable snapshots", async () => {
  const { state } = createState();
  await state.setConfiguration(createConfig());

  const snapshot = state.getSnapshot();

  assert.equal(snapshot.configuration.server.port, 8787);
  assert.equal(Object.isFrozen(snapshot), true);
  assert.equal(Object.isFrozen(snapshot.configuration), true);
  assert.throws(() => {
    snapshot.configuration.server.port = 9999;
  }, TypeError);
  assert.equal(state.getConfiguration().server.port, 8787);
});

test("RuntimeState stores account runtime state through controlled mutation", async () => {
  const { state } = createState();

  await state.setAccountState("account-1", {
    providerId: "openai",
    status: "ACTIVE",
    enabled: true,
    successCount: 3,
    failureCount: 1
  });

  const account = state.getAccountState("account-1");

  assert.equal(account.accountId, "account-1");
  assert.equal(account.providerId, "openai");
  assert.equal(account.successCount, 3);
  assert.equal(Object.isFrozen(account), true);
});

test("RuntimeState stores health, circuit breaker, metrics, and active request state", async () => {
  const { state } = createState();

  await state.setHealthState("openai", {
    status: "HEALTHY",
    successCount: 5,
    failureCount: 0,
    latencyMs: 42
  });
  await state.setCircuitBreakerState("account-1", {
    state: "OPEN",
    failureCount: 4,
    openedAt: "2026-07-11T00:00:00.000Z"
  });
  await state.incrementMetric("requests_total");
  await state.incrementMetric("requests_total", 2);
  await state.startRequest({
    requestId: "request-1",
    startedAt: "2026-07-11T00:00:01.000Z",
    client: "Cursor",
    model: "coding"
  });

  const snapshot = state.getSnapshot();

  assert.equal(snapshot.health.openai.status, "HEALTHY");
  assert.equal(snapshot.circuits["account-1"].state, "OPEN");
  assert.equal(snapshot.metrics.counters.requests_total, 3);
  assert.equal(snapshot.activeRequests["request-1"].client, "Cursor");
});

test("RuntimeState emits specific and generic events for state changes", async () => {
  const { eventBus, state } = createState();
  const events = [];

  eventBus.subscribe("RuntimeAccountStateChanged", (event) => {
    events.push(`${event.name}:${event.payload.accountId}`);
  });
  eventBus.subscribe("RuntimeStateChanged", (event) => {
    events.push(`${event.name}:${event.payload.area}:${event.payload.subjectId}`);
  });

  await state.setAccountState("account-1", {
    providerId: "openai",
    status: "ACTIVE"
  });

  assert.deepEqual(events, [
    "RuntimeAccountStateChanged:account-1",
    "RuntimeStateChanged:account:account-1"
  ]);
});

test("RuntimeState removes state through controlled mutation and emits removal events", async () => {
  const { eventBus, state } = createState();
  const removals = [];

  eventBus.subscribe("RuntimeHealthStateChanged", (event) => {
    removals.push(event.payload.removed);
  });

  await state.setHealthState("openai", {
    status: "DEGRADED",
    failureCount: 2
  });

  assert.equal(await state.removeHealthState("missing"), false);
  assert.equal(await state.removeHealthState("openai"), true);
  assert.equal(state.getHealthState("openai"), undefined);
  assert.deepEqual(removals, [false, true]);
});

test("RuntimeState completes active requests", async () => {
  const { eventBus, state } = createState();
  const completed = [];

  eventBus.subscribe("RuntimeActiveRequestCompleted", (event) => {
    completed.push(event.payload.requestId);
  });

  await state.startRequest({
    requestId: "request-1",
    startedAt: "2026-07-11T00:00:01.000Z"
  });

  assert.equal(state.listActiveRequests().length, 1);
  assert.equal(await state.completeRequest("missing"), false);
  assert.equal(await state.completeRequest("request-1"), true);
  assert.equal(state.listActiveRequests().length, 0);
  assert.deepEqual(completed, ["request-1"]);
});

test("RuntimeState clear resets all state and emits clear event", async () => {
  const { eventBus, state } = createState();
  let previousSnapshot;
  let changedArea;

  eventBus.subscribe("RuntimeStateCleared", (event) => {
    previousSnapshot = event.payload.previousSnapshot;
  });
  eventBus.subscribe("RuntimeStateChanged", (event) => {
    changedArea = event.payload.area;
  });

  await state.setConfiguration(createConfig());
  await state.setMetric("requests_total", 9);
  await state.clear();

  const snapshot = state.getSnapshot();

  assert.equal(previousSnapshot.configuration.server.port, 8787);
  assert.equal(previousSnapshot.metrics.counters.requests_total, 9);
  assert.equal(snapshot.configuration, undefined);
  assert.deepEqual(snapshot.metrics.counters, {});
  assert.equal(changedArea, "all");
});

test("RuntimeState seeds initial state without emitting events", () => {
  const eventBus = createInProcessEventBus();
  const events = [];

  eventBus.subscribe("RuntimeStateChanged", (event) => {
    events.push(event);
  });

  const state = createRuntimeState({
    eventBus,
    initialState: {
      metrics: {
        counters: {
          requests_total: 2
        }
      },
      activeRequests: [
        {
          requestId: "request-1",
          startedAt: "2026-07-11T00:00:01.000Z"
        }
      ]
    }
  });

  assert.equal(state.getMetricsState().counters.requests_total, 2);
  assert.equal(state.getActiveRequest("request-1").requestId, "request-1");
  assert.deepEqual(events, []);
});
