/**
 * PostgreSQL-backed ConfigurationStore implementation.
 *
 * Implements the ConfigurationStore interface from @aigateway/core
 * using node-postgres for persistent gateway configuration versioning.
 */

import type { ConfigurationStore, ConfigurationVersion, GatewayConfig } from "@aigateway/core";
import { PostgresClient } from "./client.js";
import { createHash } from "crypto";

export class PostgresConfigurationStore implements ConfigurationStore {
  private readonly client: PostgresClient;

  public constructor(client: PostgresClient) {
    this.client = client;
  }

  public async save(
    config: GatewayConfig,
    description: string,
    appliedBy: string
  ): Promise<number> {
    const hash = this.computeHash(config);
    const snapshot = JSON.stringify(config);
    const now = new Date().toISOString();

    const row = await this.client.queryOne<{ version: number }>(
      `INSERT INTO config_versions (snapshot, description, applied_by, applied_at, hash)
       VALUES ($1, $2, $3, $4, $5) RETURNING version`,
      [snapshot, description, appliedBy, now, hash]
    );

    return row?.version ?? 0;
  }

  public async getVersion(version: number): Promise<ConfigurationVersion | null> {
    const row = await this.client.queryOne<{
      version: number;
      snapshot: string;
      description: string;
      applied_by: string;
      applied_at: string;
      hash: string;
    }>(
      "SELECT version, snapshot::text, description, applied_by, applied_at::text, hash FROM config_versions WHERE version = $1",
      [version]
    );

    return row !== null ? this.mapVersion(row) : null;
  }

  public async getLatest(): Promise<ConfigurationVersion | null> {
    const row = await this.client.queryOne<{
      version: number;
      snapshot: string;
      description: string;
      applied_by: string;
      applied_at: string;
      hash: string;
    }>(
      "SELECT version, snapshot::text, description, applied_by, applied_at::text, hash FROM config_versions ORDER BY version DESC LIMIT 1"
    );

    return row !== null ? this.mapVersion(row) : null;
  }

  public async listVersions(limit?: number): Promise<readonly ConfigurationVersion[]> {
    const query = limit !== undefined
      ? "SELECT version, snapshot::text, description, applied_by, applied_at::text, hash FROM config_versions ORDER BY version DESC LIMIT $1"
      : "SELECT version, snapshot::text, description, applied_by, applied_at::text, hash FROM config_versions ORDER BY version DESC";

    const params = limit !== undefined ? [limit] : undefined;

    const rows = await this.client.query<{
      version: number;
      snapshot: string;
      description: string;
      applied_by: string;
      applied_at: string;
      hash: string;
    }>(query, params);

    return rows.map((row) => this.mapVersion(row));
  }

  public async existsByHash(hash: string): Promise<boolean> {
    const row = await this.client.queryOne<{ count: number }>(
      "SELECT COUNT(*)::int as count FROM config_versions WHERE hash = $1",
      [hash]
    );
    return (row?.count ?? 0) > 0;
  }

  public async pruneRetention(keepLast: number): Promise<number> {
    const result = await this.client.getPool().query(
      `DELETE FROM config_versions WHERE version NOT IN (
        SELECT version FROM config_versions ORDER BY version DESC LIMIT $1
      )`,
      [keepLast]
    );
    return result.rowCount ?? 0;
  }

  public async clear(): Promise<void> {
    await this.client.execute("TRUNCATE config_versions");
  }

  public async close(): Promise<void> {
    // Connection is managed externally
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private mapVersion(row: {
    version: number;
    snapshot: string;
    description: string;
    applied_by: string;
    applied_at: string;
    hash: string;
  }): ConfigurationVersion {
    return {
      version: row.version,
      snapshot: JSON.parse(row.snapshot) as GatewayConfig,
      description: row.description,
      appliedBy: row.applied_by,
      appliedAt: row.applied_at,
      hash: row.hash
    };
  }

  private computeHash(config: GatewayConfig): string {
    return createHash("sha256")
      .update(JSON.stringify(config))
      .digest("hex");
  }
}
