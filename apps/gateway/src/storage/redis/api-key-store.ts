/**
 * Redis-backed ApiKeyStore implementation.
 *
 * Implements the ApiKeyStore interface from @aigateway/core
 * using Redis hashes and sets for distributed API key storage.
 */

import type { ApiKeyStore, StoredApiKey } from "@aigateway/core";
import { RedisClient } from "./client.js";

const INDEX_KEY = "apikey:index";

export class RedisApiKeyStore implements ApiKeyStore {
  private readonly client: RedisClient;

  public constructor(client: RedisClient) {
    this.client = client;
  }

  public async list(): Promise<readonly StoredApiKey[]> {
    const ids = await this.client.raw.smembers(INDEX_KEY);
    if (ids.length === 0) return [];

    const pipeline = this.client.pipeline();
    for (const id of ids) {
      pipeline.hgetall(`apikey:${id}`);
    }
    const results = await pipeline.exec();

    const entries: StoredApiKey[] = [];
    if (results === null) return entries;

    for (const [err, data] of results) {
      if (err !== null) continue;
      const hash = data as Record<string, string>;
      if (hash === null || Object.keys(hash).length === 0) continue;
      entries.push(this.hashToEntry(hash));
    }

    return entries;
  }

  public async get(id: string): Promise<StoredApiKey | undefined> {
    const hash = await this.client.raw.hgetall(`apikey:${id}`);
    if (Object.keys(hash).length === 0) return undefined;
    return this.hashToEntry(hash);
  }

  public async create(entry: StoredApiKey): Promise<void> {
    const pipeline = this.client.pipeline();
    pipeline.sadd(INDEX_KEY, entry.id);
    pipeline.hset(`apikey:${entry.id}`, {
      name: entry.name,
      keyHash: entry.keyHash,
      preview: entry.preview,
      roles: JSON.stringify(entry.roles),
      enabled: String(entry.enabled ? 1 : 0),
      createdAt: entry.createdAt,
      lastUsedAt: entry.lastUsedAt ?? "",
      expiresAt: entry.expiresAt ?? ""
    });
    await pipeline.exec();
  }

  public async delete(id: string): Promise<boolean> {
    const pipeline = this.client.pipeline();
    pipeline.srem(INDEX_KEY, id);
    pipeline.del(`apikey:${id}`);
    const results = await pipeline.exec();
    // srem returns number of removed elements
    const sremResult = results?.[0]?.[1] as number | undefined;
    return (sremResult ?? 0) > 0;
  }

  public async update(id: string, updates: Partial<StoredApiKey>): Promise<boolean> {
    const exists = await this.client.raw.sismember(INDEX_KEY, id);
    if (!exists) return false;

    const fields: Record<string, string> = {};
    if (updates.name !== undefined) fields.name = updates.name;
    if (updates.keyHash !== undefined) fields.keyHash = updates.keyHash;
    if (updates.preview !== undefined) fields.preview = updates.preview;
    if (updates.roles !== undefined) fields.roles = JSON.stringify(updates.roles);
    if (updates.enabled !== undefined) fields.enabled = String(updates.enabled ? 1 : 0);
    if (updates.lastUsedAt !== undefined) fields.lastUsedAt = updates.lastUsedAt ?? "";
    if (updates.expiresAt !== undefined) fields.expiresAt = updates.expiresAt ?? "";

    if (Object.keys(fields).length > 0) {
      await this.client.raw.hset(`apikey:${id}`, fields);
    }
    return true;
  }

  public async size(): Promise<number> {
    return this.client.raw.scard(INDEX_KEY);
  }

  // ---------------------------------------------------------------------------
  // Private
  // ---------------------------------------------------------------------------

  private hashToEntry(hash: Record<string, string>): StoredApiKey {
    return {
      id: hash.id ?? "",
      name: hash.name ?? "",
      keyHash: hash.keyHash ?? "",
      preview: hash.preview ?? "",
      roles: JSON.parse(hash.roles ?? "[]") as readonly string[],
      enabled: hash.enabled === "1",
      createdAt: hash.createdAt ?? "",
      lastUsedAt: hash.lastUsedAt !== "" ? hash.lastUsedAt : undefined,
      expiresAt: hash.expiresAt !== "" ? hash.expiresAt : undefined
    };
  }
}
