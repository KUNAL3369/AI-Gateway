import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { SqliteDatabase, createSqliteDatabase } from "./database.js";
import { SqliteAuditStore } from "./audit-store.js";
import { SqliteQuotaStore } from "./quota-store.js";
import type { AuditEntry, AuditFilter, QuotaLimit } from "@aigateway/core";

describe("SqliteDatabase", () => {
  let db: SqliteDatabase;

  after(() => {
    db?.close();
  });

  it("creates an in-memory database", () => {
    db = createSqliteDatabase({ dbPath: ":memory:" });
    assert.ok(db);
    assert.ok(db.isOpen);
  });

  it("runs migrations successfully", () => {
    const migrations = db.listAppliedMigrations();
    assert.ok(migrations.length >= 1);
    assert.equal(migrations[0]!.name, "initial_schema");
  });

  it("executes statements", () => {
    const result = db.prepare("SELECT 1 as val").get({}) as { val: number };
    assert.equal(result.val, 1);
  });

  it("supports transactions", () => {
    const result = db.transaction(() => {
      return db.prepare("SELECT 2 as val").get({}) as { val: number };
    });
    assert.equal(result.val, 2);
  });

  it("closes and reports isOpen correctly", () => {
    const testDb = new SqliteDatabase({ dbPath: ":memory:", runMigrations: false });
    assert.ok(testDb.isOpen);
    testDb.close();
    assert.ok(!testDb.isOpen);
  });
});

describe("SqliteAuditStore", () => {
  let db: SqliteDatabase;
  let store: SqliteAuditStore;

  before(() => {
    db = createSqliteDatabase({ dbPath: ":memory:" });
    store = new SqliteAuditStore(db);
  });

  after(() => {
    db?.close();
  });

  it("appends an audit entry", async () => {
    await store.append({
      id: "test-1",
      eventType: "AUTH_SUCCESS",
      identityId: "user-1",
      action: "login",
      resource: "api",
      outcome: "success",
      details: "Login successful",
      timestamp: new Date().toISOString()
    });

    const results = await store.query({ limit: 10 });
    assert.equal(results.length, 1);
    assert.equal(results[0]!.eventType, "AUTH_SUCCESS");
  });

  it("queries with filters", async () => {
    await store.append({
      id: "test-2",
      eventType: "AUTH_FAILURE",
      identityId: "user-2",
      action: "login",
      resource: "api",
      outcome: "failure",
      details: "Invalid key",
      timestamp: new Date().toISOString()
    });

    const failures = await store.query({ outcome: "failure", limit: 10 });
    assert.equal(failures.length, 1);
    assert.equal(failures[0]!.id, "test-2");

    const success = await store.query({ outcome: "success", limit: 10 });
    assert.equal(success.length, 1);
    assert.equal(success[0]!.id, "test-1");
  });

  it("counts filtered entries", async () => {
    const count = await store.count({ eventType: "AUTH_SUCCESS" });
    assert.equal(count, 1);
  });
});

describe("SqliteQuotaStore", () => {
  let db: SqliteDatabase;
  let quotaStore: SqliteQuotaStore;

  before(() => {
    db = createSqliteDatabase({ dbPath: ":memory:" });
    quotaStore = new SqliteQuotaStore(db);
  });

  after(() => {
    db?.close();
  });

  it("creates usage record on first increment", async () => {
    const limit: QuotaLimit = {
      id: "limit-1",
      scope: "key",
      scopeId: "key-1",
      window: "daily",
      maxValue: 100
    };

    const record = await quotaStore.incrementUsage("key", "key-1", limit);
    assert.ok(record);
    assert.equal(record.currentValue, 1);
    assert.equal(record.scope, "key");
    assert.equal(record.scopeId, "key-1");
  });

  it("increments existing usage", async () => {
    const limit: QuotaLimit = {
      id: "limit-1",
      scope: "key",
      scopeId: "key-1",
      window: "daily",
      maxValue: 100
    };

    await quotaStore.incrementUsage("key", "key-1", limit);
    const record = await quotaStore.incrementUsage("key", "key-1", limit);
    assert.equal(record.currentValue, 3);
  });

  it("returns usage for a scope", async () => {
    const usage = await quotaStore.getUsage("key", "key-1", "daily");
    assert.ok(usage);
    assert.equal(usage!.currentValue, 3);
  });

  it("lists active usage records", async () => {
    const records = await quotaStore.listUsage({ scope: "key", scopeId: "key-1" });
    assert.ok(records.length >= 1);
  });

  it("resets usage", async () => {
    await quotaStore.resetUsage("key", "key-1", "daily");
    const usage = await quotaStore.getUsage("key", "key-1", "daily");
    assert.equal(usage, undefined);
  });
});
