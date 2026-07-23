import { describe, it } from "node:test";
import assert from "node:assert/strict";

import type { EventBus } from "../application/ports/event-bus.js";
import type { SecurityEventMap } from "./events.js";
import type { RateLimitRule, RateLimitingConfig } from "./types.js";
import {
  InMemoryRateLimiter,
  TokenBucketRateLimiter,
  ConcurrentRequestLimiter,
  RateLimiterMiddleware
} from "./rate-limiter.js";
import type { RateLimiter } from "./rate-limiter.js";
import { createInProcessEventBus } from "../application/ports/event-bus.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeRule(overrides: Partial<RateLimitRule> = {}): RateLimitRule {
  return {
    maxRequests: 10,
    windowMs: 1000,
    ...overrides
  };
}

function makeEventBus(): EventBus<SecurityEventMap> {
  return createInProcessEventBus<SecurityEventMap>();
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// ---------------------------------------------------------------------------
// InMemoryRateLimiter
// ---------------------------------------------------------------------------

describe("InMemoryRateLimiter", () => {
  it("allows requests within the limit", async () => {
    const limiter = new InMemoryRateLimiter();
    const rule = makeRule({ maxRequests: 5, windowMs: 5000 });
    const result = await limiter.check("test-key", rule);
    assert.ok(result.allowed);
    assert.equal(result.remaining, 4);
  });

  it("denies requests exceeding the limit", async () => {
    const limiter = new InMemoryRateLimiter();
    const rule = makeRule({ maxRequests: 3, windowMs: 5000 });

    // Consume 3 requests
    assert.ok((await limiter.check("key", rule)).allowed);
    assert.ok((await limiter.check("key", rule)).allowed);
    assert.ok((await limiter.check("key", rule)).allowed);

    // 4th should be denied
    const result = await limiter.check("key", rule);
    assert.ok(!result.allowed);
    assert.equal(result.remaining, 0);
  });

  it("tracks remaining count correctly", async () => {
    const limiter = new InMemoryRateLimiter();
    const rule = makeRule({ maxRequests: 5, windowMs: 5000 });

    assert.equal((await limiter.check("k", rule)).remaining, 4);
    assert.equal((await limiter.check("k", rule)).remaining, 3);
    assert.equal((await limiter.check("k", rule)).remaining, 2);
  });

  it("resets when window expires", async () => {
    const limiter = new InMemoryRateLimiter();
    const rule = makeRule({ maxRequests: 2, windowMs: 100 });

    assert.ok((await limiter.check("key", rule)).allowed);
    assert.ok((await limiter.check("key", rule)).allowed);
    assert.ok(!(await limiter.check("key", rule)).allowed);

    await sleep(150);

    // Window expired — should be allowed again
    const result = await limiter.check("key", rule);
    assert.ok(result.allowed);
  });

  it("enforces burst limits", async () => {
    const limiter = new InMemoryRateLimiter();
    const rule = makeRule({ maxRequests: 100, windowMs: 10000, burstMax: 2 });

    assert.ok((await limiter.check("b", rule)).allowed);
    assert.ok((await limiter.check("b", rule)).allowed);
    // Burst exceeded
    const result = await limiter.check("b", rule);
    assert.ok(!result.allowed);
  });

  it("uses separate windows per key", async () => {
    const limiter = new InMemoryRateLimiter();
    const rule = makeRule({ maxRequests: 2, windowMs: 5000 });

    assert.ok((await limiter.check("a", rule)).allowed);
    assert.ok((await limiter.check("a", rule)).allowed);
    assert.ok(!(await limiter.check("a", rule)).allowed);

    // Different key should still be allowed
    assert.ok((await limiter.check("b", rule)).allowed);
  });

  it("reset(key) clears specific key state", async () => {
    const limiter = new InMemoryRateLimiter();
    const rule = makeRule({ maxRequests: 1, windowMs: 5000 });

    assert.ok((await limiter.check("k", rule)).allowed);
    assert.ok(!(await limiter.check("k", rule)).allowed);

    await limiter.reset("k");
    assert.ok((await limiter.check("k", rule)).allowed);
  });

  it("reset() with no key clears all state", async () => {
    const limiter = new InMemoryRateLimiter();
    const rule = makeRule({ maxRequests: 1, windowMs: 5000 });

    await limiter.check("a", rule);
    await limiter.check("b", rule);
    await limiter.check("c", rule);

    await limiter.reset();

    assert.ok((await limiter.check("a", rule)).allowed);
    assert.ok((await limiter.check("b", rule)).allowed);
  });

  it("close clears all state", async () => {
    const limiter = new InMemoryRateLimiter();
    const rule = makeRule({ maxRequests: 1, windowMs: 5000 });
    await limiter.check("k", rule);
    await limiter.close();
    assert.ok((await limiter.check("k", rule)).allowed);
  });
});

// ---------------------------------------------------------------------------
// TokenBucketRateLimiter
// ---------------------------------------------------------------------------

describe("TokenBucketRateLimiter", () => {
  it("allows requests while tokens remain", async () => {
    const limiter = new TokenBucketRateLimiter();
    const rule = makeRule({ maxRequests: 5, windowMs: 10000 });

    for (let i = 0; i < 5; i++) {
      const result = await limiter.check("k", rule);
      assert.ok(result.allowed, `Request ${i + 1} should be allowed`);
    }
  });

  it("denies when tokens are exhausted", async () => {
    const limiter = new TokenBucketRateLimiter();
    const rule = makeRule({ maxRequests: 3, windowMs: 5000 });

    await limiter.check("k", rule);
    await limiter.check("k", rule);
    await limiter.check("k", rule);

    const result = await limiter.check("k", rule);
    assert.ok(!result.allowed);
  });

  it("refills tokens over time", async () => {
    const limiter = new TokenBucketRateLimiter();
    // 1 token per second
    const rule = makeRule({ maxRequests: 1, windowMs: 1000 });

    assert.ok((await limiter.check("k", rule)).allowed);
    assert.ok(!(await limiter.check("k", rule)).allowed);

    // Wait for refill
    await sleep(1100);

    const result = await limiter.check("k", rule);
    assert.ok(result.allowed);
  });

  it("supports burst tokens via burstMax", async () => {
    const limiter = new TokenBucketRateLimiter();
    const rule = makeRule({ maxRequests: 2, windowMs: 5000, burstMax: 2 });

    assert.ok((await limiter.check("k", rule)).allowed);
    assert.ok((await limiter.check("k", rule)).allowed);
    // Bucket was 2 (burst) — should still work to normal max
    assert.ok((await limiter.check("k", rule)).allowed);
    assert.ok((await limiter.check("k", rule)).allowed);
    // 5th should be denied (2 normal + 2 burst)
    assert.ok(!(await limiter.check("k", rule)).allowed);
  });

  it("uses separate buckets per key", async () => {
    const limiter = new TokenBucketRateLimiter();
    const rule = makeRule({ maxRequests: 1, windowMs: 5000 });

    assert.ok((await limiter.check("a", rule)).allowed);
    assert.ok(!(await limiter.check("a", rule)).allowed);

    // Different key still has tokens
    assert.ok((await limiter.check("b", rule)).allowed);
  });

  it("reset(key) clears specific key state", async () => {
    const limiter = new TokenBucketRateLimiter();
    const rule = makeRule({ maxRequests: 1, windowMs: 5000 });

    await limiter.check("k", rule);
    assert.ok(!(await limiter.check("k", rule)).allowed);

    await limiter.reset("k");
    assert.ok((await limiter.check("k", rule)).allowed);
  });

  it("close clears all state", async () => {
    const limiter = new TokenBucketRateLimiter();
    const rule = makeRule({ maxRequests: 100, windowMs: 5000 });

    await limiter.check("k", rule);
    await limiter.close();
    assert.ok((await limiter.check("k", rule)).allowed);
  });
});

// ---------------------------------------------------------------------------
// ConcurrentRequestLimiter
// ---------------------------------------------------------------------------

describe("ConcurrentRequestLimiter", () => {
  it("allows acquire when under limit", () => {
    const limiter = new ConcurrentRequestLimiter();
    assert.ok(limiter.tryAcquire("key", "req-1", 5));
  });

  it("denies acquire when at limit", () => {
    const limiter = new ConcurrentRequestLimiter();
    assert.ok(limiter.tryAcquire("key", "req-1", 2));
    assert.ok(limiter.tryAcquire("key", "req-2", 2));
    assert.ok(!limiter.tryAcquire("key", "req-3", 2));
  });

  it("release frees a slot", () => {
    const limiter = new ConcurrentRequestLimiter();
    assert.ok(limiter.tryAcquire("key", "req-1", 1));
    assert.ok(!limiter.tryAcquire("key", "req-2", 1));

    limiter.release("key", "req-1");
    assert.ok(limiter.tryAcquire("key", "req-3", 1));
  });

  it("getActiveCount returns correct count", () => {
    const limiter = new ConcurrentRequestLimiter();
    assert.equal(limiter.getActiveCount("key"), 0);

    limiter.tryAcquire("key", "r1", 10);
    limiter.tryAcquire("key", "r2", 10);
    assert.equal(limiter.getActiveCount("key"), 2);
  });

  it("getAllActiveCounts returns all keys", () => {
    const limiter = new ConcurrentRequestLimiter();
    limiter.tryAcquire("a", "r1", 10);
    limiter.tryAcquire("b", "r1", 10);

    const counts = limiter.getAllActiveCounts();
    assert.equal(counts.get("a"), 1);
    assert.equal(counts.get("b"), 1);
  });

  it("close clears all state", () => {
    const limiter = new ConcurrentRequestLimiter();
    limiter.tryAcquire("key", "r1", 10);
    limiter.close();
    assert.equal(limiter.getActiveCount("key"), 0);
  });
});

// ---------------------------------------------------------------------------
// RateLimiterMiddleware
// ---------------------------------------------------------------------------

describe("RateLimiterMiddleware", () => {
  it("allows requests when rate limiting is disabled", async () => {
    const limiter = new InMemoryRateLimiter();
    const rule = makeRule({ maxRequests: 1, windowMs: 1000 });
    const config: RateLimitingConfig = {
      enabled: false,
      strategy: "sliding_window",
      global: rule
    };
    const middleware = new RateLimiterMiddleware(limiter, config);

    // Even if we exceed the rule, middleware should allow since disabled
    const result = await middleware.check("key", "global", rule);
    assert.ok(result.allowed);
  });

  it("blocks when limit exceeded", async () => {
    const limiter = new InMemoryRateLimiter();
    const rule = makeRule({ maxRequests: 2, windowMs: 5000 });
    const config: RateLimitingConfig = {
      enabled: true,
      strategy: "sliding_window",
      global: rule
    };
    const middleware = new RateLimiterMiddleware(limiter, config);

    assert.ok((await middleware.check("key", "global", rule)).allowed);
    assert.ok((await middleware.check("key", "global", rule)).allowed);
    const result = await middleware.check("key", "global", rule);
    assert.ok(!result.allowed);
  });

  it("publishes RateLimitExceeded event when blocked", async () => {
    const bus = makeEventBus();
    const limiter = new InMemoryRateLimiter();
    const rule = makeRule({ maxRequests: 1, windowMs: 5000 });
    const config: RateLimitingConfig = {
      enabled: true,
      strategy: "sliding_window",
      global: rule
    };
    const middleware = new RateLimiterMiddleware(limiter, config, bus);

    const events: SecurityEventMap["RateLimitExceeded"][] = [];
    bus.subscribe("RateLimitExceeded", (e) => { events.push(e); });

    await middleware.check("k", "global", rule); // allowed
    await middleware.check("k", "global", rule); // blocked

    assert.equal(events.length, 1);
    assert.equal(events[0]!.payload.clientKey, "k");
  });

  it("respects separate rules per key", async () => {
    const limiter = new InMemoryRateLimiter();
    const globalRule = makeRule({ maxRequests: 100, windowMs: 100000 });
    const perKeyRule = makeRule({ maxRequests: 2, windowMs: 5000 });
    const config: RateLimitingConfig = {
      enabled: true,
      strategy: "sliding_window",
      global: globalRule,
      perKey: perKeyRule
    };
    const middleware = new RateLimiterMiddleware(limiter, config);

    // Should be under per-IP limit
    assert.ok((await middleware.check("ip-1", "perKey", perKeyRule)).allowed);
    assert.ok((await middleware.check("ip-1", "perKey", perKeyRule)).allowed);
    assert.ok(!(await middleware.check("ip-1", "perKey", perKeyRule)).allowed);

    // Different IP still allowed
    assert.ok((await middleware.check("ip-2", "perKey", perKeyRule)).allowed);
  });
});
