/**
 * PostgreSQL-backed ApiKeyStore implementation.
 *
 * Implements the ApiKeyStore interface from @aigateway/core
 * using node-postgres for persistent API key storage.
 */

import type { ApiKeyStore, StoredApiKey } from "@aigateway/core";
import { PostgresClient } from "./client.js";

export class PostgresApiKeyStore implements ApiKeyStore {
  private readonly client: PostgresClient;

  public constructor(client: PostgresClient) {
    this.client = client;
  }

  public async list(): Promise<readonly StoredApiKey[]> {
    const rows = await this.client.query<{
      id: string;
      name: string;
      key_hash: string;
      preview: string;
      roles: string;
      enabled: boolean;
      created_at: string;
      last_used_at: string | null;
      expires_at: string | null;
    }>(
      "SELECT id, name, key_hash, preview, roles::text, enabled, created_at::text, last_used_at::text, expires_at::text FROM api_keys ORDER BY created_at DESC"
    );

    return rows.map((row) => ({
      id: row.id,
      name: row.name,
      keyHash: row.key_hash,
      preview: row.preview,
      roles: JSON.parse(row.roles ?? "[]") as readonly string[],
      enabled: row.enabled,
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at ?? undefined,
      expiresAt: row.expires_at ?? undefined
    }));
  }

  public async get(id: string): Promise<StoredApiKey | undefined> {
    const row = await this.client.queryOne<{
      id: string;
      name: string;
      key_hash: string;
      preview: string;
      roles: string;
      enabled: boolean;
      created_at: string;
      last_used_at: string | null;
      expires_at: string | null;
    }>(
      "SELECT id, name, key_hash, preview, roles::text, enabled, created_at::text, last_used_at::text, expires_at::text FROM api_keys WHERE id = $1",
      [id]
    );

    if (row === null) return undefined;

    return {
      id: row.id,
      name: row.name,
      keyHash: row.key_hash,
      preview: row.preview,
      roles: JSON.parse(row.roles ?? "[]") as readonly string[],
      enabled: row.enabled,
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at ?? undefined,
      expiresAt: row.expires_at ?? undefined
    };
  }

  public async create(entry: StoredApiKey): Promise<void> {
    await this.client.execute(
      `INSERT INTO api_keys (id, name, key_hash, preview, roles, enabled, created_at, last_used_at, expires_at)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8, $9)`,
      [
        entry.id,
        entry.name,
        entry.keyHash,
        entry.preview,
        JSON.stringify(entry.roles),
        entry.enabled,
        entry.createdAt,
        entry.lastUsedAt ?? null,
        entry.expiresAt ?? null
      ]
    );
  }

  public async delete(id: string): Promise<boolean> {
    const result = await this.client.getPool().query(
      "DELETE FROM api_keys WHERE id = $1",
      [id]
    );
    return (result.rowCount ?? 0) > 0;
  }

  public async update(id: string, updates: Partial<StoredApiKey>): Promise<boolean> {
    const existing = await this.get(id);
    if (existing === undefined) return false;

    const merged = { ...existing, ...updates };
    await this.client.execute(
      `UPDATE api_keys SET name = $1, key_hash = $2, preview = $3, roles = $4::jsonb, enabled = $5, last_used_at = $6, expires_at = $7 WHERE id = $8`,
      [
        merged.name,
        merged.keyHash,
        merged.preview,
        JSON.stringify(merged.roles),
        merged.enabled,
        merged.lastUsedAt ?? null,
        merged.expiresAt ?? null,
        id
      ]
    );
    return true;
  }

  public async size(): Promise<number> {
    const row = await this.client.queryOne<{ count: number }>(
      "SELECT COUNT(*)::int as count FROM api_keys"
    );
    return row?.count ?? 0;
  }
}
