/**
 * Redis-backed AuditStore for distributed audit logging.
 *
 * Stores audit entries in a Redis sorted set (by timestamp)
 * for efficient time-range queries across gateway instances.
 */

import { randomUUID } from "node:crypto";
import type { AuditEntry, AuditFilter, AuditStore } from "@aigateway/core";
import { RedisClient } from "./client.js";

const AUDIT_KEY = "audit:entries";
const MAX_AUDIT_ENTRIES = 100_000;

export class RedisAuditStore implements AuditStore {
  private readonly client: RedisClient;

  public constructor(client: RedisClient) {
    this.client = client;
  }

  public async append(entry: AuditEntry): Promise<void> {
    const id = entry.id ?? randomUUID();
    const score = new Date(entry.timestamp).getTime();
    const value = JSON.stringify({
      id,
      eventType: entry.eventType,
      identityId: entry.identityId,
      action: entry.action,
      resource: entry.resource,
      outcome: entry.outcome,
      details: entry.details,
      timestamp: entry.timestamp
    });

    // Add to sorted set (score = timestamp)
    await this.client.raw.zadd(AUDIT_KEY, score, `${id}:${value}`);

    // Trim oldest entries
    const count = await this.client.raw.zcard(AUDIT_KEY);
    if (count > MAX_AUDIT_ENTRIES) {
      await this.client.raw.zremrangebyrank(AUDIT_KEY, 0, count - MAX_AUDIT_ENTRIES - 1);
    }
  }

  public async query(filter: AuditFilter): Promise<readonly AuditEntry[]> {
    const minScore = filter.since !== undefined
      ? new Date(filter.since).getTime()
      : "-inf";
    const maxScore = filter.until !== undefined
      ? new Date(filter.until).getTime()
      : "+inf";

    const limit = filter.limit ?? 100;
    const offset = filter.offset ?? 0;

    // Get entries in time range, most recent first
    const results = await this.client.raw.zrevrangebyscore(
      AUDIT_KEY,
      maxScore,
      minScore,
      "LIMIT",
      offset,
      limit
    );

    const entries: AuditEntry[] = [];

    for (const result of results) {
      // Format: "id:{json}"
      const colonIndex = result.indexOf(":");
      if (colonIndex === -1) continue;

      try {
        const entry = JSON.parse(result.slice(colonIndex + 1)) as AuditEntry;

        // Apply filters
        if (filter.eventType !== undefined && entry.eventType !== filter.eventType) continue;
        if (filter.identityId !== undefined && entry.identityId !== filter.identityId) continue;
        if (filter.outcome !== undefined && entry.outcome !== filter.outcome) continue;

        entries.push(entry);
      } catch {
        // Skip malformed entries
      }
    }

    return entries;
  }

  public async count(filter: AuditFilter): Promise<number> {
    const { limit: _limit, offset: _offset, ...rest } = filter;
    const entries = await this.query(rest);
    return entries.length;
  }

  public async close(): Promise<void> {
    // Redis connection is managed by RedisClient — do not close here
  }
}
