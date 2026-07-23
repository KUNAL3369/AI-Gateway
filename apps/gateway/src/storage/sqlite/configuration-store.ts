/**
 * SQLite-backed ConfigurationStore implementation.
 *
 * Implements the ConfigurationStore interface from @aigateway/core
 * using better-sqlite3 for persistent configuration versioning.
 */

import { createHash } from "node:crypto";
import type { GatewayConfig } from "@aigateway/core";
import type { ConfigurationStore, ConfigurationVersion } from "@aigateway/core";
import { SqliteDatabase } from "./database.js";

export class SqliteConfigurationStore implements ConfigurationStore {
  private readonly db: SqliteDatabase;

  public constructor(db: SqliteDatabase) {
    this.db = db;
  }

  public async save(
    config: GatewayConfig,
    description: string,
    appliedBy: string
  ): Promise<number> {
    const snapshot = JSON.stringify(config);
    const hash = createHash("sha256").update(snapshot).digest("hex");

    const result = this.db.prepare(
      "INSERT INTO config_versions (snapshot, description, applied_by, hash) VALUES (@snapshot, @description, @appliedBy, @hash)"
    ).run({ snapshot, description, appliedBy, hash });

    return Number(result.lastInsertRowid);
  }

  public async getVersion(version: number): Promise<ConfigurationVersion | null> {
    const row = this.db.prepare(
      "SELECT version, snapshot, description, applied_by, applied_at, hash FROM config_versions WHERE version = @version"
    ).get({ version }) as Record<string, unknown> | undefined;

    return row !== undefined ? this.mapVersion(row) : null;
  }

  public async getLatest(): Promise<ConfigurationVersion | null> {
    const row = this.db.prepare(
      "SELECT version, snapshot, description, applied_by, applied_at, hash FROM config_versions ORDER BY version DESC LIMIT 1"
    ).get({}) as Record<string, unknown> | undefined;

    return row !== undefined ? this.mapVersion(row) : null;
  }

  public async listVersions(limit?: number): Promise<readonly ConfigurationVersion[]> {
    const maxResults = limit ?? 100;
    const rows = this.db.prepare(
      "SELECT version, snapshot, description, applied_by, applied_at, hash FROM config_versions ORDER BY version DESC LIMIT @limit"
    ).all({ limit: maxResults }) as Array<Record<string, unknown>>;

    return rows.map((row) => this.mapVersion(row));
  }

  public async existsByHash(hash: string): Promise<boolean> {
    const row = this.db.prepare(
      "SELECT 1 FROM config_versions WHERE hash = @hash LIMIT 1"
    ).get({ hash }) as Record<string, unknown> | undefined;

    return row !== undefined;
  }

  public async pruneRetention(keepLast: number): Promise<number> {
    const result = this.db.prepare(
      `DELETE FROM config_versions WHERE version NOT IN (
        SELECT version FROM config_versions ORDER BY version DESC LIMIT @keepLast
      )`
    ).run({ keepLast });

    return result.changes;
  }

  public async close(): Promise<void> {
    // Database connection is managed externally
  }

  // ---------------------------------------------------------------------------
  // Private
  // ---------------------------------------------------------------------------

  private mapVersion(row: Record<string, unknown>): ConfigurationVersion {
    return {
      version: row.version as number,
      snapshot: JSON.parse(row.snapshot as string) as GatewayConfig,
      description: row.description as string,
      appliedBy: row.applied_by as string,
      appliedAt: row.applied_at as string,
      hash: row.hash as string
    };
  }
}
