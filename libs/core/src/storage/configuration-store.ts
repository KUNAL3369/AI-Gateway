/**
 * ConfigurationStore — pluggable interface for persisting gateway configuration versions.
 *
 * Stores configuration snapshots with versioning and history support.
 * Enables rollback, audit trails, and configuration deduplication.
 *
 * Implementations:
 * - InMemoryConfigurationStore: in-memory, lost on restart (default)
 * - SqliteConfigurationStore: persistent, local (apps/gateway)
 * - PostgresConfigurationStore: persistent, shared (apps/gateway)
 * - RedisConfigurationStore: distributed, shared across instances (apps/gateway)
 */

import type { GatewayConfig } from "../domain/config/index.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface ConfigurationVersion {
  readonly version: number;
  readonly snapshot: GatewayConfig;
  readonly description: string;
  readonly appliedBy: string;
  readonly appliedAt: string;
  /** SHA-256 hash of serialized config for deduplication. */
  readonly hash: string;
}

// ---------------------------------------------------------------------------
// Interface
// ---------------------------------------------------------------------------

export interface ConfigurationStore {
  /** Save a new config version. Returns the version number. */
  save(
    config: GatewayConfig,
    description: string,
    appliedBy: string
  ): Promise<number>;

  /** Get a specific version (null if not found). */
  getVersion(version: number): Promise<ConfigurationVersion | null>;

  /** Get the latest version (null if empty). */
  getLatest(): Promise<ConfigurationVersion | null>;

  /** List versions newest-first, with optional limit. */
  listVersions(limit?: number): Promise<readonly ConfigurationVersion[]>;

  /** Check if config hash already exists (deduplication). */
  existsByHash(hash: string): Promise<boolean>;

  /** Delete old versions beyond the retention limit. Returns count deleted. */
  pruneRetention(keepLast: number): Promise<number>;

  /** Close the backing connection. */
  close(): Promise<void>;
}

// ---------------------------------------------------------------------------
// In-memory implementation
// ---------------------------------------------------------------------------

export class InMemoryConfigurationStore implements ConfigurationStore {
  private readonly versions: ConfigurationVersion[] = [];
  private nextVersion = 1;

  public async save(
    config: GatewayConfig,
    description: string,
    appliedBy: string
  ): Promise<number> {
    const version = this.nextVersion++;
    const record: ConfigurationVersion = {
      version,
      snapshot: config,
      description,
      appliedBy,
      appliedAt: new Date().toISOString(),
      hash: ""
    };
    this.versions.push(record);
    return version;
  }

  public async getVersion(version: number): Promise<ConfigurationVersion | null> {
    const found = this.versions.find((v) => v.version === version);
    return found !== undefined ? found : null;
  }

  public async getLatest(): Promise<ConfigurationVersion | null> {
    if (this.versions.length === 0) return null;
    return this.versions[this.versions.length - 1] ?? null;
  }

  public async listVersions(
    limit?: number
  ): Promise<readonly ConfigurationVersion[]> {
    const sorted = [...this.versions].sort((a, b) => b.version - a.version);
    return limit !== undefined ? sorted.slice(0, limit) : sorted;
  }

  public async existsByHash(hash: string): Promise<boolean> {
    return this.versions.some((v) => v.hash === hash);
  }

  public async pruneRetention(keepLast: number): Promise<number> {
    if (this.versions.length <= keepLast) return 0;
    const count = this.versions.length - keepLast;
    this.versions.splice(0, count);
    return count;
  }

  public async close(): Promise<void> {
    // No resources to release
  }
}
