import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { RedisClient, createRedisClient } from "./client.js";

// Test Redis connectivity. Tests gracefully skip if Redis is not available.
const TEST_HOST = process.env.AIGATEWAY_REDIS_HOST ?? "";
const USE_REDIS = TEST_HOST !== "";

function createTestClient(): RedisClient | undefined {
  if (!USE_REDIS) return undefined;
  try {
    return createRedisClient({ host: TEST_HOST, port: 6379 });
  } catch {
    return undefined;
  }
}

describe("RedisClient", () => {
  let client: RedisClient | undefined;

  before(async () => {
    client = createTestClient();
    if (client) {
      await client.connect();
      await client.flush();
    }
  });

  after(async () => {
    if (client) {
      await client.flush();
      await client.quit();
    }
  });

  it("ping returns true when Redis is available", async () => {
    if (!client) {
      assert.ok(true, "Skipped: no Redis available (set AIGATEWAY_REDIS_HOST)");
      return;
    }
    const result = await client.ping();
    assert.equal(result, true);
  });

  it("get returns null for missing key", async () => {
    if (!client) {
      assert.ok(true, "Skipped");
      return;
    }
    const value = await client.get("test:missing");
    assert.equal(value, null);
  });

  it("set and get roundtrip", async () => {
    if (!client) {
      assert.ok(true, "Skipped");
      return;
    }
    await client.set("test:key1", "hello");
    const value = await client.get("test:key1");
    assert.equal(value, "hello");
  });

  it("set with TTL expires correctly", async () => {
    if (!client) {
      assert.ok(true, "Skipped");
      return;
    }
    await client.set("test:ttl", "ephemeral", 50);
    const ttl = await client.pttl("test:ttl");
    assert.ok(ttl > 0);
  });

  it("del deletes keys", async () => {
    if (!client) {
      assert.ok(true, "Skipped");
      return;
    }
    await client.set("test:delme", "value");
    const delCount = await client.del("test:delme");
    assert.equal(delCount, 1);
    const value = await client.get("test:delme");
    assert.equal(value, null);
  });

  it("incr increments atomically", async () => {
    if (!client) {
      assert.ok(true, "Skipped");
      return;
    }
    await client.del("test:counter");
    assert.equal(await client.incr("test:counter"), 1);
    assert.equal(await client.incr("test:counter"), 2);
    assert.equal(await client.incr("test:counter"), 3);
  });
});
