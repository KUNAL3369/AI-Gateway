/**
 * Redis-backed MetricsStore implementation.
 *
 * Implements the MetricsStore interface from @aigateway/core
 * using Redis hashes and sorted sets for distributed dashboard metrics.
 */

import type { MetricsStore, MetricsMinuteRecord } from "@aigateway/core";
import { RedisClient } from "./client.js";

const MINUTES_INDEX = "metrics:minutes";

export class RedisMetricsStore implements MetricsStore {
  private readonly client: RedisClient;

  public constructor(client: RedisClient) {
    this.client = client;
  }

  public async upsertMinute(record: MetricsMinuteRecord): Promise<void> {
    const pipeline = this.client.pipeline();
    pipeline.zadd(MINUTES_INDEX, record.minuteKey, record.minuteKey);
    pipeline.hset(`metrics:minute:${record.minuteKey}`, {
      totalRequests: String(record.totalRequests),
      successfulRequests: String(record.successfulRequests),
      failedRequests: String(record.failedRequests),
      totalLatencyMs: String(record.totalLatencyMs),
      errorsByProvider: JSON.stringify(record.errorsByProvider),
      latencyByProvider: JSON.stringify(record.latencyByProvider)
    });
    await pipeline.exec();
  }

  public async getMinutes(): Promise<readonly MetricsMinuteRecord[]> {
    const keys = await this.client.raw.zrange(MINUTES_INDEX, 0, -1);
    if (keys.length === 0) return [];

    const pipeline = this.client.pipeline();
    for (const key of keys) {
      pipeline.hgetall(`metrics:minute:${key}`);
    }
    const results = await pipeline.exec();

    const records: MetricsMinuteRecord[] = [];
    if (results === null) return records;

    for (let i = 0; i < results.length; i++) {
      const result = results[i];
      if (result === undefined) continue;
      const [err, data] = result;
      if (err !== null) continue;
      const hash = data as Record<string, string>;
      if (hash === null || Object.keys(hash).length === 0) continue;

      records.push({
        minuteKey: keys[i] ?? "",
        totalRequests: Number(hash.totalRequests ?? 0),
        successfulRequests: Number(hash.successfulRequests ?? 0),
        failedRequests: Number(hash.failedRequests ?? 0),
        totalLatencyMs: Number(hash.totalLatencyMs ?? 0),
        errorsByProvider: JSON.parse(hash.errorsByProvider ?? "{}") as Readonly<Record<string, number>>,
        latencyByProvider: JSON.parse(hash.latencyByProvider ?? "{}") as Readonly<
          Record<string, { readonly totalMs: number; readonly count: number }>
        >
      });
    }

    return records.sort((a, b) => a.minuteKey.localeCompare(b.minuteKey));
  }

  public async trimTo(maxMinutes: number): Promise<void> {
    const count = await this.client.raw.zcard(MINUTES_INDEX);
    if (count <= maxMinutes) return;

    // Get oldest keys to remove
    const toRemove = await this.client.raw.zrange(MINUTES_INDEX, 0, count - maxMinutes - 1);
    if (toRemove.length === 0) return;

    const pipeline = this.client.pipeline();
    pipeline.zrem(MINUTES_INDEX, ...toRemove);
    for (const key of toRemove) {
      pipeline.del(`metrics:minute:${key}`);
    }
    await pipeline.exec();
  }

  public async clear(): Promise<void> {
    const keys = await this.client.raw.zrange(MINUTES_INDEX, 0, -1);
    const pipeline = this.client.pipeline();
    pipeline.del(MINUTES_INDEX);
    for (const key of keys) {
      pipeline.del(`metrics:minute:${key}`);
    }
    await pipeline.exec();
  }

  public async close(): Promise<void> {
    // Redis connection is managed externally
  }
}
