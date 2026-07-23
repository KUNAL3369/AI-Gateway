/**
 * SQLite-backed ApiKeyStore implementation.
 *
 * Implements the ApiKeyStore interface from @aigateway/core
 * using better-sqlite3 for persistent API key storage.
 */

import type { ApiKeyStore, StoredApiKey } from "@aigateway/core";
import { SqliteDatabase } from "./database.js";

export class SqliteApiKeyStore implements ApiKeyStore {
  private readonly db: SqliteDatabase;

  public constructor(db: SqliteDatabase) {
    this.db = db;
  }

  public list(): readonly StoredApiKey[] {
    const rows = this.db.prepare(
      "SELECT id, name, key_hash as keyHash, preview, roles, enabled, created_at as createdAt, last_used_at as lastUsedAt, expires_at as expiresAt FROM api_keys ORDER BY created_at DESC"
    ).all({}) as Array<Record<string, unknown>>;

    return rows.map((row) => ({
      id: row.id as string,
      name: row.name as string,
      keyHash: row.keyHash as string,
      preview: row.preview as string,
      roles: JSON.parse((row.roles as string) ?? "[]") as readonly string[],
      enabled: (row.enabled as number) === 1,
      createdAt: row.createdAt as string,
      lastUsedAt: (row.lastUsedAt as string | null) ?? undefined,
      expiresAt: (row.expiresAt as string | null) ?? undefined
    }));
  }

  public get(id: string): StoredApiKey | undefined {
    const row = this.db.prepare(
      "SELECT id, name, key_hash as keyHash, preview, roles, enabled, created_at as createdAt, last_used_at as lastUsedAt, expires_at as expiresAt FROM api_keys WHERE id = @id"
    ).get({ id }) as Record<string, unknown> | undefined;

    if (row === undefined) return undefined;

    return {
      id: row.id as string,
      name: row.name as string,
      keyHash: row.keyHash as string,
      preview: row.preview as string,
      roles: JSON.parse((row.roles as string) ?? "[]") as readonly string[],
      enabled: (row.enabled as number) === 1,
      createdAt: row.createdAt as string,
      lastUsedAt: (row.lastUsedAt as string | null) ?? undefined,
      expiresAt: (row.expiresAt as string | null) ?? undefined
    };
  }

  public create(entry: StoredApiKey): void {
    this.db.prepare(
      "INSERT INTO api_keys (id, name, key_hash, preview, roles, enabled, created_at, last_used_at, expires_at) VALUES (@id, @name, @keyHash, @preview, @roles, @enabled, @createdAt, @lastUsedAt, @expiresAt)"
    ).run({
      id: entry.id,
      name: entry.name,
      keyHash: entry.keyHash,
      preview: entry.preview,
      roles: JSON.stringify(entry.roles),
      enabled: entry.enabled ? 1 : 0,
      createdAt: entry.createdAt,
      lastUsedAt: entry.lastUsedAt ?? null,
      expiresAt: entry.expiresAt ?? null
    });
  }

  public delete(id: string): boolean {
    const result = this.db.prepare("DELETE FROM api_keys WHERE id = @id").run({ id });
    return result.changes > 0;
  }

  public update(id: string, updates: Partial<StoredApiKey>): boolean {
    const existing = this.get(id);
    if (existing === undefined) return false;

    const merged = { ...existing, ...updates };
    this.db.prepare(
      "UPDATE api_keys SET name = @name, key_hash = @keyHash, preview = @preview, roles = @roles, enabled = @enabled, last_used_at = @lastUsedAt, expires_at = @expiresAt WHERE id = @id"
    ).run({
      id,
      name: merged.name,
      keyHash: merged.keyHash,
      preview: merged.preview,
      roles: JSON.stringify(merged.roles),
      enabled: merged.enabled ? 1 : 0,
      lastUsedAt: merged.lastUsedAt ?? null,
      expiresAt: merged.expiresAt ?? null
    });
    return true;
  }

  public size(): number {
    const result = this.db.prepare("SELECT COUNT(*) as count FROM api_keys").get({}) as { count: number };
    return result.count;
  }
}
