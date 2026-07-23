/**
 * Redis-backed cache backend.
 *
 * Uses Redis strings with TTL for distributed caching.
 */

import type { CacheBackend, CacheSetOptions, CacheStats } from "@aigateway/core";
import { RedisClient } from "../storage/redis/client.js";

const DEFAULT_TTL_MS = 300_000; // 5 min

export class RedisCache<T = unknown> implements CacheBackend<T> {
  public readonly name = "redis";
  private readonly client: RedisClient;
  private readonly prefix: string;
  private hits = 0;
  private misses = 0;

  public constructor(client: RedisClient, prefix: string = "cache:") {
    this.client = client;
    this.prefix = prefix;
  }

  public async get(key: string): Promise<T | undefined> {
    const redisKey = `${this.prefix}${key}`;
    const raw = await this.client.get(redisKey);

    if (raw === null) {
      this.misses++;
      return undefined;
    }

    try {
      this.hits++;
      return JSON.parse(raw) as T;
    } catch {
      this.misses++;
      return undefined;
    }
  }

  public async set(key: string, value: T, options?: CacheSetOptions): Promise<void> {
    const redisKey = `${this.prefix}${key}`;
    const ttlMs = options?.ttlMs ?? DEFAULT_TTL_MS;
    const serialized = JSON.stringify(value);

    await this.client.set(redisKey, serialized, ttlMs);

    // Store tags if provided
    if (options?.tags !== undefined && options.tags.length > 0) {
      const tagKey = `${redisKey}:tags`;
      await this.client.del(tagKey);
      if (options.tags.length > 0) {
        await this.client.sadd(tagKey, ...options.tags);
        await this.client.expire(tagKey, Math.ceil(ttlMs / 1000));
      }
    }
  }

  public async delete(pattern: string): Promise<number> {
    const redisPattern = `${this.prefix}${pattern}`;
    const keys = await this.client.keys(redisPattern);

    if (keys.length === 0) return 0;

    // Strip prefix from returned keys for matching
    const fullKeys = keys.map((k) => k);
    await this.client.del(...fullKeys);
    return fullKeys.length;
  }

  public async keys(pattern?: string): Promise<string[]> {
    const redisPattern = pattern !== undefined
      ? `${this.prefix}${pattern}`
      : `${this.prefix}*`;
    const keys = await this.client.keys(redisPattern);
    // Strip prefix from returned keys
    return keys.map((k) => k.slice(this.prefix.length));
  }

  public async has(key: string): Promise<boolean> {
    const redisKey = `${this.prefix}${key}`;
    const count = await this.client.exists(redisKey);
    return count > 0;
  }

  public async clear(): Promise<void> {
    const keys = await this.client.keys(`${this.prefix}*`);
    if (keys.length > 0) {
      await this.client.del(...keys);
    }
    this.hits = 0;
    this.misses = 0;
  }

  public async stats(): Promise<CacheStats> {
    const keys = await this.client.keys(`${this.prefix}*`);
    const total = this.hits + this.misses;
    const size = keys.filter((k) => !k.endsWith(":tags")).length;

    return {
      size,
      hits: this.hits,
      misses: this.misses,
      evictions: 0,
      hitRate: total > 0 ? this.hits / total : 0
    };
  }

  public async close(): Promise<void> {
    // Redis connection is managed externally
  }
}
