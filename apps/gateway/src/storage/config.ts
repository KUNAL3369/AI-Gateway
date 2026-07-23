/**
 * Storage configuration — reads environment variables to produce a StorageConfig.
 *
 * Environment variables:
 *   AIGATEWAY_STORAGE_BACKEND   - Global default backend ("memory" | "sqlite" | "postgres" | "redis")
 *   AIGATEWAY_STORAGE_API_KEY   - Per-store override for API key storage
 *   AIGATEWAY_STORAGE_METRICS   - Per-store override for metrics storage
 *   AIGATEWAY_STORAGE_PROVIDER  - Per-store override for provider state storage
 *   AIGATEWAY_STORAGE_CONFIG    - Per-store override for configuration storage
 *   AIGATEWAY_STORAGE_AUDIT     - Per-store override for audit log storage
 *
 * SQLite:
 *   AIGATEWAY_SQLITE_DB_PATH    - Database file path (default: "./data/aigateway.db")
 *
 * PostgreSQL:
 *   AIGATEWAY_POSTGRES_HOST     - Database host (default: "localhost")
 *   AIGATEWAY_POSTGRES_PORT     - Database port (default: 5432)
 *   AIGATEWAY_POSTGRES_DB       - Database name (default: "aigateway")
 *   AIGATEWAY_POSTGRES_USER     - Database user (default: "postgres")
 *   AIGATEWAY_POSTGRES_PASSWORD - Database password
 *   AIGATEWAY_POSTGRES_SSL      - Enable SSL (default: false)
 *
 * Redis:
 *   AIGATEWAY_REDIS_HOST        - Redis host (default: "localhost")
 *   AIGATEWAY_REDIS_PORT        - Redis port (default: 6379)
 *   AIGATEWAY_REDIS_PASSWORD    - Redis password
 *   AIGATEWAY_REDIS_TLS         - Enable TLS (default: false)
 *   AIGATEWAY_REDIS_KEY_PREFIX  - Key prefix (default: "aigateway:")
 */

import type { StorageConfig, StorageBackend } from "@aigateway/core";

/**
 * Load storage configuration from environment variables.
 */
export function loadStorageConfig(): StorageConfig {
  const backend = parseBackend(process.env.AIGATEWAY_STORAGE_BACKEND) ?? "memory";

  return {
    backend,
    apiKey: parseBackend(process.env.AIGATEWAY_STORAGE_API_KEY) ?? backend,
    metrics: parseBackend(process.env.AIGATEWAY_STORAGE_METRICS) ?? backend,
    providerState: parseBackend(process.env.AIGATEWAY_STORAGE_PROVIDER) ?? backend,
    configuration: parseBackend(process.env.AIGATEWAY_STORAGE_CONFIG) ?? backend,
    audit: parseBackend(process.env.AIGATEWAY_STORAGE_AUDIT),
    sqlite: {
      dbPath: process.env.AIGATEWAY_SQLITE_DB_PATH ?? "./data/aigateway.db"
    },
    postgres: {
      host: process.env.AIGATEWAY_POSTGRES_HOST ?? "localhost",
      port: parsePort(process.env.AIGATEWAY_POSTGRES_PORT, 5432),
      database: process.env.AIGATEWAY_POSTGRES_DB ?? "aigateway",
      user: process.env.AIGATEWAY_POSTGRES_USER ?? "postgres",
      password: process.env.AIGATEWAY_POSTGRES_PASSWORD,
      ssl: process.env.AIGATEWAY_POSTGRES_SSL === "true",
      maxConnections: parsePort(process.env.AIGATEWAY_POSTGRES_MAX_CONN, 10)
    },
    redis: {
      host: process.env.AIGATEWAY_REDIS_HOST ?? "localhost",
      port: parsePort(process.env.AIGATEWAY_REDIS_PORT, 6379),
      password: process.env.AIGATEWAY_REDIS_PASSWORD,
      tls: process.env.AIGATEWAY_REDIS_TLS === "true",
      keyPrefix: process.env.AIGATEWAY_REDIS_KEY_PREFIX ?? "aigateway:"
    }
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function parseBackend(value: string | undefined): StorageBackend | undefined {
  if (value === undefined || value === "") return undefined;
  const normalized = value.toLowerCase().trim();
  if (normalized === "memory" || normalized === "sqlite" || normalized === "postgres" || normalized === "redis") {
    return normalized;
  }
  return undefined;
}

function parsePort(value: string | undefined, fallback: number): number {
  if (value === undefined || value === "") return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}
