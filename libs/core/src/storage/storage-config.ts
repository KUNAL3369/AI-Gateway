/**
 * Storage configuration types.
 *
 * Defines the backend selection and connection parameters for each store.
 * Read from environment variables by the gateway's StorageConfig loader.
 */

// ---------------------------------------------------------------------------
// Backend type
// ---------------------------------------------------------------------------

export type StorageBackend = "memory" | "sqlite" | "postgres" | "redis";

// ---------------------------------------------------------------------------
// Storage configuration
// ---------------------------------------------------------------------------

export interface StorageConfig {
  /** Which backend to use for each store. Defaults to "memory". */
  readonly backend?: StorageBackend | undefined;
  readonly apiKey?: StorageBackend | undefined;
  readonly metrics?: StorageBackend | undefined;
  readonly providerState?: StorageBackend | undefined;
  readonly configuration?: StorageBackend | undefined;
  readonly audit?: StorageBackend | undefined;

  /** SQLite-specific config. */
  readonly sqlite?: {
    /** Path to the SQLite database file. Default: "./data/aigateway.db" */
    readonly dbPath?: string | undefined;
  } | undefined;

  /** PostgreSQL-specific config. */
  readonly postgres?: {
    readonly host?: string | undefined;
    readonly port?: number | undefined;
    readonly database?: string | undefined;
    readonly user?: string | undefined;
    readonly password?: string | undefined;
    readonly ssl?: boolean | undefined;
    /** Maximum number of connections in the pool. Default: 10 */
    readonly maxConnections?: number | undefined;
  } | undefined;

  /** Redis-specific config. */
  readonly redis?: {
    readonly host?: string | undefined;
    readonly port?: number | undefined;
    readonly password?: string | undefined;
    readonly tls?: boolean | undefined;
    /** Key prefix for namespace isolation. Default: "aigateway:" */
    readonly keyPrefix?: string | undefined;
  } | undefined;
}

// ---------------------------------------------------------------------------
// Defaults
// ---------------------------------------------------------------------------

export const DEFAULT_STORAGE_CONFIG: Readonly<Required<Pick<StorageConfig, "apiKey" | "metrics" | "providerState" | "configuration">>> = {
  apiKey: "memory",
  metrics: "memory",
  providerState: "memory",
  configuration: "memory"
};
