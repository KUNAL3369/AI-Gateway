/**
 * Redis-backed ConfigurationStore implementation.
 *
 * Implements the ConfigurationStore interface from @aigateway/core
 * using Redis sorted sets and hashes for distributed config versioning.
 */

import { createHash } from "node:crypto";
import type { GatewayConfig } from "@aigateway/core";
import type { ConfigurationStore, ConfigurationVersion } from "@aigateway/core";
import { RedisClient } from "./client.js";

const VERSIONS_INDEX = "config:versions";
const HASHES_SET = "config:hashes";
const NEXT_VERSION_KEY = "config:next_version";

export class RedisConfigurationStore implements ConfigurationStore {
  private readonly client: RedisClient;

  public constructor(client: RedisClient) {
    this.client = client;
  }

  public async save(
    config: GatewayConfig,
    description: string,
    appliedBy: string
  ): Promise<number> {
    const version = await this.client.raw.incr(NEXT_VERSION_KEY);
    const snapshot = JSON.stringify(config);
    const hash = createHash("sha256").update(snapshot).digest("hex");
    const appliedAt = new Date().toISOString();

    const pipeline = this.client.pipeline();
    pipeline.zadd(VERSIONS_INDEX, version, String(version));
    pipeline.hset(`config:version:${version}`, {
      snapshot,
      description,
      appliedBy,
      appliedAt,
      hash
    });
    pipeline.sadd(HASHES_SET, hash);
    await pipeline.exec();

    return version;
  }

  public async getVersion(version: number): Promise<ConfigurationVersion | null> {
    const hash = await this.client.raw.hgetall(`config:version:${version}`);
    if (Object.keys(hash).length === 0) return null;
    return this.mapVersion(version, hash);
  }

  public async getLatest(): Promise<ConfigurationVersion | null> {
    const latest = await this.client.raw.zrevrange(VERSIONS_INDEX, 0, 0);
    if (latest.length === 0) return null;

    const version = Number(latest[0]);
    return this.getVersion(version);
  }

  public async listVersions(limit?: number): Promise<readonly ConfigurationVersion[]> {
    const maxResults = limit ?? 100;
    const versions = await this.client.raw.zrevrange(VERSIONS_INDEX, 0, maxResults - 1);
    if (versions.length === 0) return [];

    const pipeline = this.client.pipeline();
    for (const v of versions) {
      pipeline.hgetall(`config:version:${v}`);
    }
    const results = await pipeline.exec();

    const entries: ConfigurationVersion[] = [];
    if (results === null) return entries;

    for (let i = 0; i < results.length; i++) {
      const result = results[i];
      if (result === undefined) continue;
      const [err, data] = result;
      if (err !== null) continue;
      const hash = data as Record<string, string>;
      if (hash !== null && Object.keys(hash).length > 0) {
        entries.push(this.mapVersion(Number(versions[i]), hash));
      }
    }

    return entries;
  }

  public async existsByHash(hash: string): Promise<boolean> {
    const result = await this.client.raw.sismember(HASHES_SET, hash);
    return result === 1;
  }

  public async pruneRetention(keepLast: number): Promise<number> {
    const count = await this.client.raw.zcard(VERSIONS_INDEX);
    if (count <= keepLast) return 0;

    const toRemove = await this.client.raw.zrange(VERSIONS_INDEX, 0, count - keepLast - 1);
    if (toRemove.length === 0) return 0;

    const pipeline = this.client.pipeline();
    for (const v of toRemove) {
      pipeline.zrem(VERSIONS_INDEX, v);
      pipeline.del(`config:version:${v}`);
    }
    await pipeline.exec();

    return toRemove.length;
  }

  public async close(): Promise<void> {
    // Redis connection is managed externally
  }

  // ---------------------------------------------------------------------------
  // Private
  // ---------------------------------------------------------------------------

  private mapVersion(version: number, hash: Record<string, string>): ConfigurationVersion {
    return {
      version,
      snapshot: JSON.parse(hash.snapshot ?? "{}") as GatewayConfig,
      description: hash.description ?? "",
      appliedBy: hash.appliedBy ?? "system",
      appliedAt: hash.appliedAt ?? "",
      hash: hash.hash ?? ""
    };
  }
}
