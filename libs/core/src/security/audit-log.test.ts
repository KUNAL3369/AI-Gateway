import { describe, it } from "node:test";
import assert from "node:assert/strict";

import type { EventBus } from "../application/ports/event-bus.js";
import type { SecurityEventMap } from "./events.js";
import {
  AuditLogger,
  AuditEntry,
  AuditFilter,
  InMemoryAuditStore
} from "./audit-log.js";
import { createInProcessEventBus } from "../application/ports/event-bus.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeEventBus(): EventBus<SecurityEventMap> {
  return createInProcessEventBus<SecurityEventMap>();
}

// ---------------------------------------------------------------------------
// InMemoryAuditStore
// ---------------------------------------------------------------------------

describe("InMemoryAuditStore", () => {
  it("appends entries", async () => {
    const store = new InMemoryAuditStore();
    const entry: AuditEntry = {
      id: "1",
      eventType: "auth",
      action: "login",
      resource: "api",
      outcome: "success",
      timestamp: new Date().toISOString()
    };

    await store.append(entry);
    const results = await store.query({});
    assert.equal(results.length, 1);
    assert.equal(results[0]!.id, "1");
  });

  it("trims oldest entries when exceeding max", async () => {
    const store = new InMemoryAuditStore(3);

    for (let i = 0; i < 5; i++) {
      await store.append({
        id: `e-${i}`,
        eventType: "test",
        action: "op",
        resource: "r",
        outcome: "success",
        timestamp: new Date(Date.now() + i).toISOString()
      });
    }

    const results = await store.query({});
    assert.equal(results.length, 3);
    // Oldest entries (e-0, e-1) should be trimmed
    assert.equal(results[2]!.id, "e-2");
    assert.equal(results[0]!.id, "e-4");
  });

  it("filters by eventType", async () => {
    const store = new InMemoryAuditStore();
    const base = { action: "op", resource: "r", outcome: "success" as const, timestamp: new Date().toISOString() };

    await store.append({ id: "1", eventType: "auth", ...base });
    await store.append({ id: "2", eventType: "quota", ...base });
    await store.append({ id: "3", eventType: "auth", ...base });

    const results = await store.query({ eventType: "auth" });
    assert.equal(results.length, 2);
    assert.ok(results.every((e) => e.eventType === "auth"));
  });

  it("filters by identityId", async () => {
    const store = new InMemoryAuditStore();
    const base = { eventType: "t", action: "op", resource: "r", outcome: "success" as const, timestamp: new Date().toISOString() };

    await store.append({ id: "1", identityId: "user-a", ...base });
    await store.append({ id: "2", identityId: "user-b", ...base });
    await store.append({ id: "3", identityId: "user-a", ...base });

    const results = await store.query({ identityId: "user-a" });
    assert.equal(results.length, 2);
  });

  it("filters by outcome", async () => {
    const store = new InMemoryAuditStore();
    const base = { eventType: "t", action: "op", resource: "r", timestamp: new Date().toISOString() };

    await store.append({ id: "1", outcome: "success", ...base });
    await store.append({ id: "2", outcome: "failure", ...base });

    const results = await store.query({ outcome: "failure" });
    assert.equal(results.length, 1);
    assert.equal(results[0]!.id, "2");
  });

  it("filters by since and until", async () => {
    const store = new InMemoryAuditStore();
    const base = { eventType: "t", action: "op", resource: "r", outcome: "success" as const };

    const t1 = new Date("2024-01-01T00:00:00Z").toISOString();
    const t2 = new Date("2024-06-01T00:00:00Z").toISOString();
    const t3 = new Date("2024-12-01T00:00:00Z").toISOString();

    await store.append({ id: "1", timestamp: t1, ...base });
    await store.append({ id: "2", timestamp: t2, ...base });
    await store.append({ id: "3", timestamp: t3, ...base });

    // Between t1 and t3
    const results = await store.query({ since: t1, until: t3 });
    assert.equal(results.length, 3);

    // After t2
    const sinceResults = await store.query({ since: t2 });
    assert.equal(sinceResults.length, 2);
  });

  it("sorts results by timestamp descending", async () => {
    const store = new InMemoryAuditStore();
    const base = { eventType: "t", action: "op", resource: "r", outcome: "success" as const };

    await store.append({ id: "old", timestamp: "2024-01-01T00:00:00Z", ...base });
    await store.append({ id: "mid", timestamp: "2024-06-01T00:00:00Z", ...base });
    await store.append({ id: "new", timestamp: "2024-12-01T00:00:00Z", ...base });

    const results = await store.query({});
    assert.equal(results.length, 3);
    assert.equal(results[0]!.id, "new");
    assert.equal(results[1]!.id, "mid");
    assert.equal(results[2]!.id, "old");
  });

  it("supports pagination with limit and offset", async () => {
    const store = new InMemoryAuditStore();
    const base = { eventType: "t", action: "op", resource: "r", outcome: "success" as const };

    for (let i = 0; i < 10; i++) {
      await store.append({
        id: `e-${i}`,
        timestamp: new Date(Date.now() + i).toISOString(),
        ...base
      });
    }

    const page1 = await store.query({ limit: 3, offset: 0 });
    assert.equal(page1.length, 3);

    const page2 = await store.query({ limit: 3, offset: 3 });
    assert.equal(page2.length, 3);
    assert.ok(page2[0]!.id !== page1[0]!.id);
  });

  it("count returns matching count without pagination", async () => {
    const store = new InMemoryAuditStore();
    const base = { eventType: "t", action: "op", resource: "r", outcome: "success" as const, timestamp: new Date().toISOString() };

    await store.append({ id: "1", ...base });
    await store.append({ id: "2", ...base });
    await store.append({ id: "3", ...base });

    const count = await store.count({});
    assert.equal(count, 3);
  });

  it("close clears all entries", async () => {
    const store = new InMemoryAuditStore();
    await store.append({
      id: "1", eventType: "t", action: "op", resource: "r",
      outcome: "success", timestamp: new Date().toISOString()
    });
    await store.close();

    const results = await store.query({});
    assert.equal(results.length, 0);
  });
});

// ---------------------------------------------------------------------------
// AuditLogger
// ---------------------------------------------------------------------------

describe("AuditLogger", () => {
  it("logs an audit entry", async () => {
    const store = new InMemoryAuditStore();
    const logger = new AuditLogger(store);

    await logger.log({
      eventType: "auth.login",
      identityId: "user-1",
      action: "login",
      resource: "api/v1/login",
      outcome: "success"
    });

    const results = await logger.query({});
    assert.equal(results.length, 1);
    assert.equal(results[0]!.eventType, "auth.login");
    assert.equal(results[0]!.identityId, "user-1");
    assert.equal(results[0]!.outcome, "success");
    assert.ok(results[0]!.id !== undefined);
    assert.ok(results[0]!.timestamp !== undefined);
  });

  it("logs multiple entries", async () => {
    const store = new InMemoryAuditStore();
    const logger = new AuditLogger(store);

    await logger.log({ eventType: "a", action: "op1", resource: "r", outcome: "success" });
    await logger.log({ eventType: "b", action: "op2", resource: "r", outcome: "failure" });

    const results = await logger.query({});
    assert.equal(results.length, 2);
  });

  it("publishes SecurityAuditEvent when event bus is provided", async () => {
    const bus = makeEventBus();
    const store = new InMemoryAuditStore();
    const logger = new AuditLogger(store, bus);

    const events: SecurityEventMap["SecurityAuditEvent"][] = [];
    bus.subscribe("SecurityAuditEvent", (e) => { events.push(e); });

    await logger.log({
      eventType: "test.event",
      action: "test",
      resource: "r",
      outcome: "success"
    });

    assert.equal(events.length, 1);
    assert.equal(events[0]!.payload.eventType, "test.event");
    assert.equal(events[0]!.payload.outcome, "success");
  });

  it("does not publish when event bus is undefined", async () => {
    const store = new InMemoryAuditStore();
    const logger = new AuditLogger(store);

    // Should not throw
    await logger.log({
      eventType: "test.event",
      action: "test",
      resource: "r",
      outcome: "success"
    });

    const results = await logger.query({});
    assert.equal(results.length, 1);
  });

  it("getStore returns the underlying store", () => {
    const store = new InMemoryAuditStore();
    const logger = new AuditLogger(store);
    assert.equal(logger.getStore(), store);
  });

  it("close closes the underlying store", async () => {
    const store = new InMemoryAuditStore();
    const logger = new AuditLogger(store);

    await logger.log({
      eventType: "t", action: "op", resource: "r", outcome: "success"
    });
    await logger.close();

    const results = await logger.query({});
    assert.equal(results.length, 0);
  });
});
