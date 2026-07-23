# Storage Configuration

AIGateway supports pluggable storage backends for persistent state. By default, all state is held in memory (lost on restart). Configure a persistent backend for production use.

## Storage Architecture

```
┌─────────────────────────────────────────────────────────┐
│                    StorageConfig                          │
│  (environment variables → StorageConfig)                 │
└──────────────────────────┬──────────────────────────────┘
                           │
                    createStorage()
                           │
                           ▼
┌─────────────────────────────────────────────────────────┐
│                 StorageContainer                          │
│  ┌────────────┐ ┌────────────┐ ┌────────────────────┐  │
│  │ ApiKeyStore │ │MetricsStore│ │ ProviderStateStore │  │
│  └────────────┘ └────────────┘ └────────────────────┘  │
│  ┌──────────────────────┐  ┌────────────────────────┐  │
│  │ ConfigurationStore    │  │ AuditStore (optional)  │  │
│  └──────────────────────┘  └────────────────────────┘  │
└─────────────────────────────────────────────────────────┘
         │                │               │
         ▼                ▼               ▼
   ┌──────────┐    ┌──────────┐    ┌──────────┐
   │  SQLite  │    │PostgreSQL│    │  Redis   │
   └──────────┘    └──────────┘    └──────────┘
```

## Available Backends

| Backend | Use Case | Persistence | Performance |
|---------|----------|-------------|-------------|
| **memory** | Development, testing | None (lost on restart) | Fastest |
| **sqlite** | Single-server, small-medium traffic | File-based | Fast |
| **postgres** | Production, multi-server, high traffic | Database | Best for scale |
| **redis** | High-throughput, shared state | In-memory (optional RDB/AOF) | Fastest for reads |

## Quick Start

### SQLite (Recommended for single-server)

```bash
export AIGATEWAY_STORAGE_BACKEND=sqlite
export AIGATEWAY_SQLITE_DB_PATH=./data/aigateway.db

# Start the gateway
node apps/gateway/dist/main.js start --config gateway.config.json
```

### PostgreSQL (Recommended for production)

```bash
export AIGATEWAY_STORAGE_BACKEND=postgres
export AIGATEWAY_POSTGRES_HOST=localhost
export AIGATEWAY_POSTGRES_PORT=5432
export AIGATEWAY_POSTGRES_DB=aigateway
export AIGATEWAY_POSTGRES_USER=postgres
export AIGATEWAY_POSTGRES_PASSWORD=your_password

# Start the gateway
node apps/gateway/dist/main.js start --config gateway.config.json
```

### Redis (Recommended for high-throughput)

```bash
export AIGATEWAY_STORAGE_BACKEND=redis
export AIGATEWAY_REDIS_HOST=localhost
export AIGATEWAY_REDIS_PORT=6379
export AIGATEWAY_REDIS_PASSWORD=your_password

# Start the gateway
node apps/gateway/dist/main.js start --config gateway.config.json
```

## Environment Variables

### Global Backend

| Variable | Values | Default | Description |
|----------|--------|---------|-------------|
| `AIGATEWAY_STORAGE_BACKEND` | `memory`, `sqlite`, `postgres`, `redis` | `memory` | Default backend for all stores |

### Per-Store Backend Override

| Variable | Values | Default | Description |
|----------|--------|---------|-------------|
| `AIGATEWAY_STORAGE_API_KEY` | `memory`, `sqlite`, `postgres`, `redis` | (inherits global) | API key storage backend |
| `AIGATEWAY_STORAGE_METRICS` | `memory`, `sqlite`, `postgres`, `redis` | (inherits global) | Dashboard metrics backend |
| `AIGATEWAY_STORAGE_PROVIDER` | `memory`, `sqlite`, `postgres`, `redis` | (inherits global) | Provider runtime state backend |
| `AIGATEWAY_STORAGE_CONFIG` | `memory`, `sqlite`, `postgres`, `redis` | (inherits global) | Configuration versioning backend |
| `AIGATEWAY_STORAGE_AUDIT` | `memory`, `sqlite`, `redis` | (not set) | Audit log backend |

### SQLite Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `AIGATEWAY_SQLITE_DB_PATH` | `./data/aigateway.db` | Path to SQLite database file |

### PostgreSQL Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `AIGATEWAY_POSTGRES_HOST` | `localhost` | PostgreSQL host |
| `AIGATEWAY_POSTGRES_PORT` | `5432` | PostgreSQL port |
| `AIGATEWAY_POSTGRES_DB` | `aigateway` | Database name |
| `AIGATEWAY_POSTGRES_USER` | `postgres` | Database user |
| `AIGATEWAY_POSTGRES_PASSWORD` | — | Database password |
| `AIGATEWAY_POSTGRES_SSL` | `false` | Enable SSL connections |
| `AIGATEWAY_POSTGRES_MAX_CONN` | `10` | Maximum pool connections |

### Redis Configuration

| Variable | Default | Description |
|----------|---------|-------------|
| `AIGATEWAY_REDIS_HOST` | `localhost` | Redis host |
| `AIGATEWAY_REDIS_PORT` | `6379` | Redis port |
| `AIGATEWAY_REDIS_PASSWORD` | — | Redis password |
| `AIGATEWAY_REDIS_TLS` | `false` | Enable TLS connections |
| `AIGATEWAY_REDIS_KEY_PREFIX` | `aigateway:` | Key namespace prefix |

## Store Interfaces

### ApiKeyStore

Manages API key CRUD operations for gateway authentication.

```typescript
interface ApiKeyStore {
  list(): readonly StoredApiKey[];
  get(id: string): StoredApiKey | undefined;
  create(entry: StoredApiKey): void;
  delete(id: string): boolean;
  update(id: string, updates: Partial<StoredApiKey>): boolean;
  size(): number;
}
```

### MetricsStore

Persists per-minute dashboard metrics (request counts, latency, errors by provider).

```typescript
interface MetricsStore {
  upsertMinute(record: MetricsMinuteRecord): Promise<void>;
  getMinutes(): Promise<readonly MetricsMinuteRecord[]>;
  trimTo(maxMinutes: number): Promise<void>;
  clear(): Promise<void>;
  close(): Promise<void>;
}
```

The `InMemoryDashboardState` writes through to the `MetricsStore` on every request completion, while keeping a ring buffer in memory for fast SSE reads. On startup, the ring buffer is hydrated from the store.

### ProviderStateStore

Persists runtime state: account status, health scores, circuit breaker state, active requests, provider metrics.

```typescript
interface ProviderStateStore {
  upsertAccount(state: AccountRuntimeState): Promise<void>;
  getAccount(accountId: string): Promise<AccountRuntimeState | undefined>;
  listAccounts(): Promise<readonly AccountRuntimeState[]>;
  // ... health, circuit, metrics, active requests methods
  loadSnapshot(): Promise<ProviderStateSnapshot>;
  clear(): Promise<void>;
  close(): Promise<void>;
}
```

### ConfigurationStore

Versioned gateway configuration with audit trail.

```typescript
interface ConfigurationStore {
  save(config: GatewayConfig, description: string, appliedBy: string): Promise<number>;
  getVersion(version: number): Promise<ConfigurationVersion | null>;
  getLatest(): Promise<ConfigurationVersion | null>;
  listVersions(limit?: number): Promise<readonly ConfigurationVersion[]>;
  existsByHash(hash: string): Promise<boolean>;
  pruneRetention(keepLast: number): Promise<number>;
  close(): Promise<void>;
}
```

## Mixed Backends

You can use different backends for different stores:

```bash
# API keys in PostgreSQL, metrics in Redis, everything else in memory
export AIGATEWAY_STORAGE_API_KEY=postgres
export AIGATEWAY_STORAGE_METRICS=redis
```

## Backup and Restore

### SQLite

```typescript
import { SqliteBackupManager } from "./storage/sqlite/backup.js";

const backup = new SqliteBackupManager(db);
await backup.backup("./backups/aigateway.db");
```

### PostgreSQL

```typescript
import { PostgresBackupManager } from "./storage/postgres/backup.js";

const backup = new PostgresBackupManager({ host: "localhost", database: "aigateway" });
await backup.backup("./backups/aigateway.sql");
await backup.backupCompressed("./backups/aigateway.sql.gz");
```

### Redis

```typescript
import { RedisBackupManager } from "./storage/redis/backup.js";

const backup = new RedisBackupManager(redisClient);
await backup.backup();  // Triggers BGSAVE
const info = await backup.info();  // Persistence info
```

## Migrations

### SQLite

Migrations run automatically on startup. Each migration is idempotent (`CREATE TABLE IF NOT EXISTS`). The migration version is tracked in `_migrations` table.

### PostgreSQL

Migrations run automatically via `PostgresClient.connect()`. Each migration is wrapped in a transaction and tracked in `_migrations` table.

## Dashboard Compatibility

The dashboard continues to work without modification in all storage modes:

- **In-memory (default)**: Identical behavior to before PR-021
- **With MetricsStore**: Write-through persistence — ring buffer stays in memory for fast reads, store handles durability
- **With ApiKeyStore**: API keys are persisted — survive restarts

## Programmatic Usage

```typescript
import { createStorage } from "./storage/factory.js";
import { loadStorageConfig } from "./storage/config.js";

const config = loadStorageConfig();
const storage = await createStorage(config);

// Use stores
await storage.apiKeyStore.create({ id: "key-1", name: "Test", ... });
const keys = storage.apiKeyStore.list();

// Clean up on shutdown
await storage.cleanup();
```
