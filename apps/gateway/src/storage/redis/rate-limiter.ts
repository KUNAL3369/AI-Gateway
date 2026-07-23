/**
 * Redis-backed rate limiter.
 *
 * Implements the RateLimiter interface from @aigateway/core
 * using Redis for distributed rate limiting across gateway instances.
 *
 * Uses INCR + EXPIRE for atomic sliding window counters.
 */

import type { RateLimiter, RateLimitResult, RateLimitRule } from "@aigateway/core";
import { RedisClient } from "./client.js";

export interface RedisRateLimiterOptions {
  readonly keyPrefix?: string;
  readonly closeClient?: boolean;
}

export class RedisRateLimiterImpl implements RateLimiter {
  public readonly name = "redis";
  private readonly client: RedisClient;
  private readonly prefix: string;
  private readonly shouldClose: boolean;

  public constructor(
    client: RedisClient,
    options: RedisRateLimiterOptions = {}
  ) {
    this.client = client;
    this.prefix = options.keyPrefix ?? "ratelimit:";
    this.shouldClose = options.closeClient ?? false;
  }

  public async check(key: string, rule: RateLimitRule): Promise<RateLimitResult> {
    const redisKey = `${this.prefix}${key}`;
    const windowSeconds = Math.ceil(rule.windowMs / 1000);

    // Atomic INCR + EXPIRE
    const current = await this.client.incr(redisKey);
    if (current === 1) {
      await this.client.expire(redisKey, windowSeconds);
    }

    const ttl = await this.client.pttl(redisKey);
    const resetAt = Date.now() + Math.max(0, ttl);
    const remaining = Math.max(0, rule.maxRequests - current);
    const allowed = current <= rule.maxRequests;

    // Check burst limit if configured
    if (allowed && rule.burstMax !== undefined && rule.burstMax > 0) {
      const burstKey = `${redisKey}:burst`;
      const burstCount = await this.client.incr(burstKey);
      if (burstCount === 1) {
        await this.client.expire(burstKey, 1);
      }
      if (burstCount > rule.burstMax) {
        return {
          allowed: false,
          remaining: 0,
          resetAt,
          retryAfterMs: 1000,
          current: burstCount,
          limit: rule.maxRequests
        };
      }
    }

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
    const pattern = key !== undefined
      ? `${this.prefix}${key}*`
      : `${this.prefix}*`;

    const keys = await this.client.keys(pattern);
    if (keys.length > 0) {
      await this.client.del(...keys);
    }
  }

  public async close(): Promise<void> {
    if (this.shouldClose) {
      await this.client.quit();
    }
  }
}
