/**
 * Storage factory — creates production storage backends from configuration.
 *
 * Provides a single `createStorage()` function that instantiates the correct
 * backend for each store type, sharing underlying connections where possible.
 */

import type {
  ApiKeyStore,
  MetricsStore,
  ProviderStateStore,
  ConfigurationStore,
  StorageConfig,
  AuditStore
} from "@aigateway/core";
import { InMemoryApiKeyStore, InMemoryMetricsStore, InMemoryProviderStateStore, InMemoryConfigurationStore } from "@aigateway/core";

// ---------------------------------------------------------------------------
// Container
// ---------------------------------------------------------------------------

export interface StorageContainer {
  readonly apiKeyStore: ApiKeyStore;
  readonly metricsStore: MetricsStore;
  readonly providerStateStore: ProviderStateStore;
  readonly configurationStore: ConfigurationStore;
  readonly auditStore?: AuditStore | undefined;
  readonly cleanup: () => Promise<void>;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * Create all production storage backends from a StorageConfig.
 *
 * Falls back to in-memory implementations when no backend is configured.
 * Connections are shared: one SQLite database, one Postgres pool, one Redis client.
 */
export async function createStorage(config: StorageConfig): Promise<StorageContainer> {
  const cleanupFns: Array<() => Promise<void>> = [];

  // Shared connections per backend
  let sqliteDb: import("./sqlite/database.js").SqliteDatabase | undefined;
  let postgresClient: import("./postgres/client.js").PostgresClient | undefined;
  let redisClient: import("./redis/client.js").RedisClient | undefined;

  async function getSqliteDb(): Promise<import("./sqlite/database.js").SqliteDatabase> {
    if (sqliteDb === undefined) {
      const { SqliteDatabase } = await import("./sqlite/database.js");
      const dbPath = config.sqlite?.dbPath ?? "./data/aigateway.db";
      sqliteDb = new SqliteDatabase({ dbPath });
      cleanupFns.push(async () => sqliteDb!.close());
    }
    return sqliteDb;
  }

  async function getPostgresClient(): Promise<import("./postgres/client.js").PostgresClient> {
    if (postgresClient === undefined) {
      const { PostgresClient } = await import("./postgres/client.js");
      postgresClient = new PostgresClient({
        host: config.postgres?.host,
        port: config.postgres?.port,
        database: config.postgres?.database,
        user: config.postgres?.user,
        password: config.postgres?.password,
        ssl: config.postgres?.ssl,
        maxConnections: config.postgres?.maxConnections
      });
      await postgresClient.connect();
      cleanupFns.push(async () => postgresClient!.close());
    }
    return postgresClient;
  }

  async function getRedisClient(): Promise<import("./redis/client.js").RedisClient> {
    if (redisClient === undefined) {
      const { RedisClient, createRedisClient } = await import("./redis/client.js");
      redisClient = createRedisClient({
        host: config.redis?.host,
        port: config.redis?.port,
        password: config.redis?.password,
        tls: config.redis?.tls,
        keyPrefix: config.redis?.keyPrefix
      });
      cleanupFns.push(async () => redisClient!.quit());
    }
    return redisClient;
  }

  // --- ApiKeyStore ---
  const apiKeyStore = await createApiKeyStore(config.apiKey ?? config.backend, getSqliteDb, getPostgresClient, getRedisClient);

  // --- MetricsStore ---
  const metricsStore = await createMetricsStore(config.metrics ?? config.backend, getSqliteDb, getPostgresClient, getRedisClient);

  // --- ProviderStateStore ---
  const providerStateStore = await createProviderStateStore(config.providerState ?? config.backend, getSqliteDb, getPostgresClient, getRedisClient);

  // --- ConfigurationStore ---
  const configurationStore = await createConfigurationStore(config.configuration ?? config.backend, getSqliteDb, getPostgresClient, getRedisClient);

  // --- AuditStore (optional, from core) ---
  let auditStore: AuditStore | undefined;
  if (config.audit === "sqlite" || config.audit === "redis") {
    auditStore = await createAuditStore(config.audit, getSqliteDb, getRedisClient);
  }

  return {
    apiKeyStore,
    metricsStore,
    providerStateStore,
    configurationStore,
    auditStore,
    cleanup: async () => {
      for (const fn of cleanupFns) {
        await fn();
      }
    }
  };
}

// ---------------------------------------------------------------------------
// Individual store factories
// ---------------------------------------------------------------------------

type Backend = "memory" | "sqlite" | "postgres" | "redis" | undefined;

async function createApiKeyStore(
  backend: Backend,
  getSqliteDb: () => Promise<import("./sqlite/database.js").SqliteDatabase>,
  getPostgresClient: () => Promise<import("./postgres/client.js").PostgresClient>,
  getRedisClient: () => Promise<import("./redis/client.js").RedisClient>
): Promise<ApiKeyStore> {
  switch (backend) {
    case "sqlite": {
      const { SqliteApiKeyStore } = await import("./sqlite/api-key-store.js");
      return new SqliteApiKeyStore(await getSqliteDb());
    }
    case "postgres": {
      const { PostgresApiKeyStore } = await import("./postgres/api-key-store.js");
      return new PostgresApiKeyStore(await getPostgresClient());
    }
    case "redis": {
      const { RedisApiKeyStore } = await import("./redis/api-key-store.js");
      return new RedisApiKeyStore(await getRedisClient());
    }
    default:
      return new InMemoryApiKeyStore();
  }
}

async function createMetricsStore(
  backend: Backend,
  getSqliteDb: () => Promise<import("./sqlite/database.js").SqliteDatabase>,
  getPostgresClient: () => Promise<import("./postgres/client.js").PostgresClient>,
  getRedisClient: () => Promise<import("./redis/client.js").RedisClient>
): Promise<MetricsStore> {
  switch (backend) {
    case "sqlite": {
      const { SqliteMetricsStore } = await import("./sqlite/metrics-store.js");
      return new SqliteMetricsStore(await getSqliteDb());
    }
    case "postgres": {
      const { PostgresMetricsStore } = await import("./postgres/metrics-store.js");
      return new PostgresMetricsStore(await getPostgresClient());
    }
    case "redis": {
      const { RedisMetricsStore } = await import("./redis/metrics-store.js");
      return new RedisMetricsStore(await getRedisClient());
    }
    default:
      return new InMemoryMetricsStore();
  }
}

async function createProviderStateStore(
  backend: Backend,
  getSqliteDb: () => Promise<import("./sqlite/database.js").SqliteDatabase>,
  getPostgresClient: () => Promise<import("./postgres/client.js").PostgresClient>,
  getRedisClient: () => Promise<import("./redis/client.js").RedisClient>
): Promise<ProviderStateStore> {
  switch (backend) {
    case "sqlite": {
      const { SqliteProviderStateStore } = await import("./sqlite/provider-state-store.js");
      return new SqliteProviderStateStore(await getSqliteDb());
    }
    case "postgres": {
      const { PostgresProviderStateStore } = await import("./postgres/provider-state-store.js");
      return new PostgresProviderStateStore(await getPostgresClient());
    }
    case "redis": {
      const { RedisProviderStateStore } = await import("./redis/provider-state-store.js");
      return new RedisProviderStateStore(await getRedisClient());
    }
    default:
      return new InMemoryProviderStateStore();
  }
}

async function createConfigurationStore(
  backend: Backend,
  getSqliteDb: () => Promise<import("./sqlite/database.js").SqliteDatabase>,
  getPostgresClient: () => Promise<import("./postgres/client.js").PostgresClient>,
  getRedisClient: () => Promise<import("./redis/client.js").RedisClient>
): Promise<ConfigurationStore> {
  switch (backend) {
    case "sqlite": {
      const { SqliteConfigurationStore } = await import("./sqlite/configuration-store.js");
      return new SqliteConfigurationStore(await getSqliteDb());
    }
    case "postgres": {
      const { PostgresConfigurationStore } = await import("./postgres/configuration-store.js");
      return new PostgresConfigurationStore(await getPostgresClient());
    }
    case "redis": {
      const { RedisConfigurationStore } = await import("./redis/configuration-store.js");
      return new RedisConfigurationStore(await getRedisClient());
    }
    default:
      return new InMemoryConfigurationStore();
  }
}

async function createAuditStore(
  backend: "sqlite" | "redis",
  getSqliteDb: () => Promise<import("./sqlite/database.js").SqliteDatabase>,
  getRedisClient: () => Promise<import("./redis/client.js").RedisClient>
): Promise<AuditStore> {
  if (backend === "sqlite") {
    const { SqliteAuditStore } = await import("./sqlite/audit-store.js");
    return new SqliteAuditStore(await getSqliteDb());
  }
  // Redis audit store
  const { RedisAuditStore } = await import("./redis/audit-store.js");
  return new RedisAuditStore(await getRedisClient());
}
