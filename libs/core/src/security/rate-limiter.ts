/**
 * Pluggable rate limiting with in-memory and Redis implementations.
 *
 * Supports:
 * - Sliding window counter
 * - Token bucket algorithm
 * - Burst handling
 * - Concurrent request limits
 */

import { randomUUID } from "node:crypto";
import type { EventBus } from "../application/ports/event-bus.js";
import type { RateLimitRule, RateLimitingConfig, RedisConfig } from "./types.js";
import type { SecurityEventMap } from "./events.js";

// ---------------------------------------------------------------------------
// Result types
// ---------------------------------------------------------------------------

export interface RateLimitResult {
  readonly allowed: boolean;
  readonly remaining: number;
  readonly resetAt: number;
  readonly retryAfterMs: number;
  readonly current: number;
  readonly limit: number;
}

// ---------------------------------------------------------------------------
// Rate limiter interface
// ---------------------------------------------------------------------------

export interface RateLimiter {
  readonly name: string;
  check(key: string, rule: RateLimitRule): Promise<RateLimitResult>;
  reset(key?: string): Promise<void>;
  close(): Promise<void>;
}

// ---------------------------------------------------------------------------
// Rate limiter middleware
// ---------------------------------------------------------------------------

export class RateLimiterMiddleware {
  private readonly limiter: RateLimiter;
  private readonly config: RateLimitingConfig;
  private readonly eventBus: EventBus<SecurityEventMap> | undefined;

  public constructor(
    limiter: RateLimiter,
    config: RateLimitingConfig,
    eventBus: EventBus<SecurityEventMap> | undefined = undefined
  ) {
    this.limiter = limiter;
    this.config = config;
    this.eventBus = eventBus;
  }

  public async check(key: string, ruleName: string, rule: RateLimitRule): Promise<RateLimitResult> {
    if (!this.config.enabled) {
      return {
        allowed: true,
        remaining: rule.maxRequests,
        resetAt: Date.now() + rule.windowMs,
        retryAfterMs: 0,
        current: 0,
        limit: rule.maxRequests
      };
    }

    const result = await this.limiter.check(key, rule);

    if (!result.allowed) {
      await this.publishLimitExceeded(key, ruleName, rule);
    }

    return result;
  }

  public getLimiter(): RateLimiter {
    return this.limiter;
  }

  public isEnabled(): boolean {
    return this.config.enabled;
  }

  private async publishLimitExceeded(key: string, ruleName: string, rule: RateLimitRule): Promise<void> {
    if (this.eventBus === undefined) return;
    await this.eventBus.publish({
      id: randomUUID(),
      name: "RateLimitExceeded",
      occurredAt: new Date(),
      payload: {
        clientKey: key,
        rule: ruleName,
        maxRequests: rule.maxRequests,
        windowMs: rule.windowMs,
        timestamp: new Date().toISOString()
      }
    } as SecurityEventMap["RateLimitExceeded"]);
  }
}

// ---------------------------------------------------------------------------
// In-memory sliding window rate limiter
// ---------------------------------------------------------------------------

interface SlidingWindowEntry {
  timestamps: number[];
  readonly resetAt: number;
}

export class InMemoryRateLimiter implements RateLimiter {
  public readonly name = "in_memory";
  private readonly windows = new Map<string, SlidingWindowEntry>();
  private readonly cleanupInterval: ReturnType<typeof setInterval> | undefined;

  public constructor(cleanupMs: number = 60_000) {
    if (typeof setInterval !== "undefined") {
      this.cleanupInterval = setInterval(() => {
        this.cleanupStaleEntries();
      }, cleanupMs);
      if (typeof this.cleanupInterval?.unref === "function") {
        this.cleanupInterval.unref();
      }
    }
  }

  public async check(key: string, rule: RateLimitRule): Promise<RateLimitResult> {
    const now = Date.now();
    let entry = this.windows.get(key);
    const windowStart = now - rule.windowMs;

    if (entry === undefined || now >= entry.resetAt) {
      entry = { timestamps: [], resetAt: now + rule.windowMs };
      this.windows.set(key, entry);
    }

    // Remove timestamps outside the current window
    entry.timestamps = entry.timestamps.filter((t) => t > windowStart);

    // Check burst limit first
    if (rule.burstMax !== undefined && rule.burstMax > 0) {
      const burstWindow = now - 1000; // 1 second burst window
      const burstCount = entry.timestamps.filter((t) => t > burstWindow).length;
      if (burstCount >= rule.burstMax) {
        return {
          allowed: false,
          remaining: 0,
          resetAt: entry.resetAt,
          retryAfterMs: 1000,
          current: burstCount,
          limit: rule.maxRequests
        };
      }
    }

    if (entry.timestamps.length >= rule.maxRequests) {
      const oldestTimestamp = entry.timestamps[0] ?? now;
      const retryAfterMs = Math.max(0, oldestTimestamp + rule.windowMs - now);

      return {
        allowed: false,
        remaining: 0,
        resetAt: entry.resetAt,
        retryAfterMs,
        current: entry.timestamps.length,
        limit: rule.maxRequests
      };
    }

    entry.timestamps.push(now);

    return {
      allowed: true,
      remaining: Math.max(0, rule.maxRequests - entry.timestamps.length),
      resetAt: entry.resetAt,
      retryAfterMs: 0,
      current: entry.timestamps.length,
      limit: rule.maxRequests
    };
  }

  public async reset(key?: string): Promise<void> {
    if (key === undefined) {
      this.windows.clear();
    } else {
      this.windows.delete(key);
    }
  }

  public async close(): Promise<void> {
    if (this.cleanupInterval !== undefined) {
      clearInterval(this.cleanupInterval);
    }
    this.windows.clear();
  }

  private cleanupStaleEntries(): void {
    const now = Date.now();
    for (const [key, entry] of this.windows) {
      if (now >= entry.resetAt) {
        this.windows.delete(key);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Token bucket rate limiter
// ---------------------------------------------------------------------------

interface TokenBucketEntry {
  tokens: number;
  lastRefill: number;
  readonly maxTokens: number;
  readonly refillRate: number; // tokens per ms
}

export class TokenBucketRateLimiter implements RateLimiter {
  public readonly name = "token_bucket";
  private readonly buckets = new Map<string, TokenBucketEntry>();
  private readonly cleanupInterval: ReturnType<typeof setInterval> | undefined;

  public constructor(cleanupMs: number = 60_000) {
    if (typeof setInterval !== "undefined") {
      this.cleanupInterval = setInterval(() => {
        this.cleanupStaleEntries();
      }, cleanupMs);
      if (typeof this.cleanupInterval?.unref === "function") {
        this.cleanupInterval.unref();
      }
    }
  }

  public async check(key: string, rule: RateLimitRule): Promise<RateLimitResult> {
    const now = Date.now();
    let entry = this.buckets.get(key);

    if (entry === undefined) {
      entry = {
        tokens: rule.maxRequests + (rule.burstMax ?? 0),
        lastRefill: now,
        maxTokens: rule.maxRequests + (rule.burstMax ?? 0),
        refillRate: rule.maxRequests / rule.windowMs
      };
      this.buckets.set(key, entry);
    }

    // Refill tokens based on elapsed time
    const elapsed = now - entry.lastRefill;
    const refillTokens = elapsed * entry.refillRate;
    entry.tokens = Math.min(entry.maxTokens, entry.tokens + refillTokens);
    entry.lastRefill = now;

    if (entry.tokens < 1) {
      const timeToNextToken = Math.ceil((1 - entry.tokens) / entry.refillRate);
      return {
        allowed: false,
        remaining: 0,
        resetAt: now + timeToNextToken,
        retryAfterMs: timeToNextToken,
        current: 0,
        limit: rule.maxRequests
      };
    }

    entry.tokens -= 1;

    return {
      allowed: true,
      remaining: Math.floor(entry.tokens),
      resetAt: now + rule.windowMs,
      retryAfterMs: 0,
      current: Math.floor(entry.maxTokens - entry.tokens),
      limit: rule.maxRequests
    };
  }

  public async reset(key?: string): Promise<void> {
    if (key === undefined) {
      this.buckets.clear();
    } else {
      this.buckets.delete(key);
    }
  }

  public async close(): Promise<void> {
    if (this.cleanupInterval !== undefined) {
      clearInterval(this.cleanupInterval);
    }
    this.buckets.clear();
  }

  private cleanupStaleEntries(): void {
    const now = Date.now();
    for (const [key, entry] of this.buckets) {
      if (now >= entry.lastRefill + 60000) {
        this.buckets.delete(key);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Redis rate limiter (requires ioredis at runtime)
// ---------------------------------------------------------------------------

export interface RedisClient {
  incr(key: string): Promise<number>;
  expire(key: string, seconds: number): Promise<number | boolean>;
  pttl(key: string): Promise<number>;
  eval(script: string, keys: string[], args: (string | number)[]): Promise<unknown>;
  quit(): Promise<void>;
}

export class RedisRateLimiter implements RateLimiter {
  public readonly name = "redis";
  private readonly client: RedisClient;
  private readonly prefix: string;
  private readonly closeClient: boolean;

  public constructor(client: RedisClient, config?: RedisConfig) {
    this.client = client;
    this.prefix = config?.keyPrefix ?? "ratelimit:";
    this.closeClient = false;
  }

  public async check(key: string, rule: RateLimitRule): Promise<RateLimitResult> {
    const redisKey = `${this.prefix}${key}`;
    const windowSeconds = Math.ceil(rule.windowMs / 1000);

    // Use Redis INCR + EXPIRE for atomic sliding window
    const current = await this.client.incr(redisKey);
    if (current === 1) {
      await this.client.expire(redisKey, windowSeconds);
    }

    const ttl = await this.client.pttl(redisKey);
    const resetAt = Date.now() + Math.max(0, ttl);
    const remaining = Math.max(0, rule.maxRequests - current);
    const allowed = current <= rule.maxRequests;

    return {
      allowed,
      remaining,
      resetAt,
      retryAfterMs: allowed ? 0 : Math.max(0, ttl),
      current,
      limit: rule.maxRequests
    };
  }

  public async reset(key?: string): Promise<void> {
    if (key === undefined) {
      // Can't flush all keys without a Redis pattern delete
      return;
    }
    await this.client.eval(
      "local keys = redis.call('KEYS', ARGV[1]); for _, k in ipairs(keys) do redis.call('DEL', k) end",
      [],
      [`${this.prefix}${key}*`]
    );
  }

  public async close(): Promise<void> {
    if (this.closeClient) {
      await this.client.quit();
    }
  }
}

// ---------------------------------------------------------------------------
// Concurrent request limiter
// ---------------------------------------------------------------------------

export class ConcurrentRequestLimiter {
  private readonly active = new Map<string, Set<string>>();

  public tryAcquire(key: string, requestId: string, maxConcurrent: number): boolean {
    let requests = this.active.get(key);
    if (requests === undefined) {
      requests = new Set();
      this.active.set(key, requests);
    }

    if (requests.size >= maxConcurrent) {
      return false;
    }

    requests.add(requestId);
    return true;
  }

  public release(key: string, requestId: string): void {
    const requests = this.active.get(key);
    if (requests !== undefined) {
      requests.delete(requestId);
      if (requests.size === 0) {
        this.active.delete(key);
      }
    }
  }

  public getActiveCount(key: string): number {
    return this.active.get(key)?.size ?? 0;
  }

  public getAllActiveCounts(): Readonly<Map<string, number>> {
    const result = new Map<string, number>();
    for (const [key, requests] of this.active) {
      result.set(key, requests.size);
    }
    return result;
  }

  public async close(): Promise<void> {
    this.active.clear();
  }
}

// Note: Both InMemoryRateLimiter and TokenBucketRateLimiter have their own
// private cleanupStaleEntries() methods called via setInterval in the constructor.
// No shared cleanup abstraction is needed.
