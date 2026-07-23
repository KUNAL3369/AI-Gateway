import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { NoopCacheBackend, NoopResponseCache } from "./types.js";

describe("NoopCacheBackend", () => {
  it("returns undefined on get", async () => {
    const cache = new NoopCacheBackend();
    assert.equal(await cache.get("key"), undefined);
  });

  it("set does not throw", async () => {
    const cache = new NoopCacheBackend();
    await assert.doesNotReject(async () => cache.set("key", "value"));
  });

  it("keys returns empty array", async () => {
    const cache = new NoopCacheBackend();
    assert.deepEqual(await cache.keys(), []);
    assert.deepEqual(await cache.keys("*"), []);
  });

  it("delete returns 0", async () => {
    const cache = new NoopCacheBackend();
    assert.equal(await cache.delete("*"), 0);
  });

  it("has returns false", async () => {
    const cache = new NoopCacheBackend();
    assert.equal(await cache.has("key"), false);
  });

  it("stats returns zeros", async () => {
    const cache = new NoopCacheBackend();
    const stats = await cache.stats();
    assert.equal(stats.size, 0);
    assert.equal(stats.hits, 0);
    assert.equal(stats.misses, 0);
    assert.equal(stats.evictions, 0);
    assert.equal(stats.hitRate, 0);
  });
});

describe("NoopResponseCache", () => {
  it("generates a key without error", () => {
    const cache = new NoopResponseCache();
    const key = cache.generateKey("gpt-4", [{ role: "user", content: "hi" }]);
    assert.ok(typeof key === "string");
    assert.ok(key.length > 0);
  });

  it("get returns undefined", async () => {
    const cache = new NoopResponseCache();
    assert.equal(await cache.get("key"), undefined);
  });

  it("set does not throw", async () => {
    const cache = new NoopResponseCache();
    await assert.doesNotReject(async () => {
      await cache.set("key", { body: "hello", contentType: "text/plain", statusCode: 200, model: "gpt-4" });
    });
  });
});
