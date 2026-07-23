import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { InMemoryCache } from "./in-memory.js";
import { ResponseCacheManager } from "./response-cache.js";
import { cosineSimilarity } from "./semantic-cache.js";

describe("InMemoryCache", () => {
  let cache: InMemoryCache<string>;

  before(() => {
    cache = new InMemoryCache<string>(100, 60_000);
  });

  after(async () => {
    await cache.close();
  });

  it("returns undefined on miss", async () => {
    assert.equal(await cache.get("nonexistent"), undefined);
  });

  it("stores and retrieves values", async () => {
    await cache.set("key1", "value1");
    assert.equal(await cache.get("key1"), "value1");
  });

  it("overwrites existing keys", async () => {
    await cache.set("key1", "updated");
    assert.equal(await cache.get("key1"), "updated");
  });

  it("has returns true for existing keys", async () => {
    await cache.set("key2", "value2");
    assert.equal(await cache.has("key2"), true);
    assert.equal(await cache.has("nonexistent"), false);
  });

  it("returns matching keys", async () => {
    await cache.set("test:a", "1");
    await cache.set("test:b", "2");
    await cache.set("other:c", "3");

    const all = await cache.keys();
    assert.ok(all.length >= 3);

    const testKeys = await cache.keys("test:*");
    assert.equal(testKeys.length, 2);
    assert.ok(testKeys.includes("test:a"));
    assert.ok(testKeys.includes("test:b"));

    const noMatch = await cache.keys("nomatch:*");
    assert.equal(noMatch.length, 0);
  });

  it("deletes by exact key", async () => {
    await cache.set("delete-me", "value");
    const count = await cache.delete("delete-me");
    assert.equal(count, 1);
    assert.equal(await cache.get("delete-me"), undefined);
  });

  it("deletes by glob pattern", async () => {
    await cache.set("test:a", "1");
    await cache.set("test:b", "2");
    await cache.set("other:c", "3");

    const count = await cache.delete("test:*");
    assert.equal(count, 2);
    assert.equal(await cache.get("test:a"), undefined);
    assert.equal(await cache.get("other:c"), "3");
  });

  it("clears all entries", async () => {
    await cache.set("clear1", "a");
    await cache.set("clear2", "b");
    await cache.clear();
    assert.equal(await cache.get("clear1"), undefined);
    assert.equal(await cache.get("clear2"), undefined);
  });

  it("reports statistics", async () => {
    const fresh = new InMemoryCache<string>(100, 60_000);
    await fresh.set("stat1", "val");
    await fresh.get("stat1"); // hit
    await fresh.get("stat1"); // hit
    await fresh.get("missing"); // miss

    const stats = await fresh.stats();
    assert.equal(stats.hits, 2);
    assert.equal(stats.misses, 1);
    assert.equal(stats.hitRate, 2 / 3);
  });

  it("evicts when over capacity", async () => {
    const tiny = new InMemoryCache<string>(3, 60_000);
    await tiny.set("a", "1");
    await tiny.set("b", "2");
    await tiny.set("c", "3");
    await tiny.set("d", "4"); // Should evict one

    const stats = await tiny.stats();
    assert.ok(stats.size <= 3);
    assert.ok(stats.evictions >= 1);
  });
});

describe("ResponseCacheManager", () => {
  let inner: InMemoryCache<string>;
  let responseCache: ResponseCacheManager;

  before(() => {
    inner = new InMemoryCache<string>(100, 60_000);
    responseCache = new ResponseCacheManager({ backend: inner, defaultTtlMs: 60_000 });
  });

  it("generates a deterministic key", () => {
    const key1 = responseCache.generateKey("gpt-4", [{ role: "user", content: "hi" }]);
    const key2 = responseCache.generateKey("gpt-4", [{ role: "user", content: "hi" }]);
    assert.equal(key1, key2);
  });

  it("keys differ for different inputs", () => {
    const key1 = responseCache.generateKey("gpt-4", [{ role: "user", content: "hi" }]);
    const key2 = responseCache.generateKey("gpt-4", [{ role: "user", content: "bye" }]);
    assert.notEqual(key1, key2);
  });

  it("stores and retrieves cached responses", async () => {
    const key = responseCache.generateKey("gpt-4", [{ role: "user", content: "hello" }]);

    await responseCache.set(key, {
      body: "Hello there!",
      contentType: "text/plain",
      statusCode: 200,
      model: "gpt-4"
    });

    const cached = await responseCache.get(key);
    assert.ok(cached);
    assert.equal(cached!.body, "Hello there!");
    assert.equal(cached!.model, "gpt-4");
  });

  it("returns undefined for expired entries", async () => {
    const expiryCache = new ResponseCacheManager({
      backend: new InMemoryCache<string>(100, 1),
      defaultTtlMs: 1
    });

    const key = expiryCache.generateKey("gpt-4", [{ role: "user", content: "quick" }]);
    await expiryCache.set(key, {
      body: "quick reply",
      contentType: "text/plain",
      statusCode: 200,
      model: "gpt-4"
    }, 1);

    // Wait for expiry
    await new Promise((resolve) => setTimeout(resolve, 10));
    const cached = await expiryCache.get(key);
    assert.equal(cached, undefined);
  });

  it("invalidates by pattern", async () => {
    const key = responseCache.generateKey("gpt-4", [{ role: "user", content: "todo" }]);
    await responseCache.set(key, {
      body: "todo",
      contentType: "text/plain",
      statusCode: 200,
      model: "gpt-4"
    });

    await responseCache.invalidate(key);
    const cached = await responseCache.get(key);
    assert.equal(cached, undefined);
  });
});

describe("cosineSimilarity", () => {
  it("returns 1 for identical vectors", () => {
    assert.equal(cosineSimilarity([1, 2, 3], [1, 2, 3]), 1);
  });

  it("returns 0 for orthogonal vectors", () => {
    assert.equal(cosineSimilarity([1, 0, 0], [0, 1, 0]), 0);
  });

  it("returns ~0.707 for 45-degree vectors", () => {
    const sim = cosineSimilarity([1, 0], [1, 1]);
    assert.ok(Math.abs(sim - 0.707) < 0.01);
  });

  it("throws on dimension mismatch", () => {
    assert.throws(() => cosineSimilarity([1, 2], [1, 2, 3]));
  });

  it("returns 0 for empty vectors", () => {
    assert.equal(cosineSimilarity([], []), 0);
  });
});
