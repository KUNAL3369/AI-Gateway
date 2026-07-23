# PR-021: Production Storage Abstractions

## Summary

Replace temporary in-memory state with production-grade, pluggable storage backends. Define 5 core store interfaces, implement each for 3 backends (SQLite, PostgreSQL, Redis), add migrations/indexes/backup/restore/transactions, and wire into GatewayServer via optional injection — **without breaking the dashboard or any existing APIs**.

## What Changed

### Core Interfaces (6 new files)

| File | Description |
|------|-------------|
| `libs/core/src/storage/api-key-store.ts` | `ApiKeyStore` + `StoredApiKey` + `InMemoryApiKeyStore` (moved from dashboard-state.ts) |
| `libs/core/src/storage/metrics-store.ts` | `MetricsStore` + `MetricsMinuteRecord` + `InMemoryMetricsStore` |
| `libs/core/src/storage/provider-state-store.ts` | `ProviderStateStore` + `ProviderStateSnapshot` + `InMemoryProviderStateStore` |
| `libs/core/src/storage/configuration-store.ts` | `ConfigurationStore` + `ConfigurationVersion` + `InMemoryConfigurationStore` |
| `libs/core/src/storage/storage-config.ts` | `StorageConfig` + `StorageBackend` type + defaults |
| `libs/core/src/storage/index.ts` | Barrel export |

### SQLite Backend (5 new files)

| File | LOC | Description |
|------|-----|-------------|
| `apps/gateway/src/storage/sqlite/api-key-store.ts` | ~130 | CRUD with prepared statements |
| `apps/gateway/src/storage/sqlite/metrics-store.ts` | ~85 | INSERT OR REPLACE, JSON fields |
| `apps/gateway/src/storage/sqlite/provider-state-store.ts` | ~300 | 5 sub-tables, transaction-wrapped snapshot |
| `apps/gateway/src/storage/sqlite/configuration-store.ts` | ~100 | AUTOINCREMENT, SHA-256 dedup, pruneRetention |
| `apps/gateway/src/storage/sqlite/backup.ts` | ~55 | Wraps `db.backup()` method |

### PostgreSQL Backend (7 new files)

| File | LOC | Description |
|------|-----|-------------|
| `apps/gateway/src/storage/postgres/client.ts` | ~230 | Pool management, transactions, migration system |
| `apps/gateway/src/storage/postgres/api-key-store.ts` | ~130 | Parameterized queries, UPSERT |
| `apps/gateway/src/storage/postgres/metrics-store.ts` | ~90 | INSERT ON CONFLICT UPDATE, JSONB columns |
| `apps/gateway/src/storage/postgres/provider-state-store.ts` | ~320 | Same pattern as SQLite with $1, $2 syntax |
| `apps/gateway/src/storage/postgres/configuration-store.ts` | ~115 | RETURNING clause for version numbers |
| `apps/gateway/src/storage/postgres/backup.ts` | ~90 | pg_dump / pg_restore wrapper |
| `apps/gateway/src/storage/postgres/index.ts` | ~10 | Barrel export |

### Redis Backend (5 new files)

| File | LOC | Description |
|------|-----|-------------|
| `apps/gateway/src/storage/redis/api-key-store.ts` | ~135 | SET index + HASH per key |
| `apps/gateway/src/storage/redis/metrics-store.ts` | ~105 | Sorted set + HASH per minute |
| `apps/gateway/src/storage/redis/provider-state-store.ts` | ~330 | SET indices + HASH per entity |
| `apps/gateway/src/storage/redis/configuration-store.ts` | ~130 | Sorted set + SET for dedup + INCR for versioning |
| `apps/gateway/src/storage/redis/backup.ts` | ~45 | BGSAVE + persistence info |

### Factory + Wiring (4 files)

| File | LOC | Description |
|------|-----|-------------|
| `apps/gateway/src/storage/factory.ts` | ~200 | `createStorage()` factory — lazy connection init, shared backends |
| `apps/gateway/src/storage/config.ts` | ~80 | `loadStorageConfig()` — env var reader |
| `apps/gateway/src/storage/index.ts` | ~12 | Barrel export |

### Modified Files (5)

| File | Change |
|------|--------|
| `libs/core/src/index.ts` | +1 LOC: add storage export |
| `libs/core/src/storage/storage-config.ts` | +3 LOC: add `backend` and `audit` fields |
| `apps/gateway/src/storage/redis/client.ts` | +10 LOC: fix `RedisConfig` import, fix `exactOptionalPropertyTypes` |
| `apps/gateway/src/server/index.ts` | +15 LOC: optional store injection in GatewayServerOptions |
| `apps/gateway/src/server/dashboard-state.ts` | (existing) imports `ApiKeyStore`, `MetricsStore` from core, re-exports for compatibility |
| `apps/gateway/src/bootstrap/index.ts` | +20 LOC: create storage, pass stores to server |
| `apps/gateway/package.json` | +2 LOC: add `pg` + `@types/pg` |

## Totals

- **27 new files**, **7 modified files**
- ~2,400 LOC added
- **Zero breaking changes** — all new GatewayServerOptions fields are optional with in-memory fallbacks

## Backward Compatibility

| Scenario | Behavior |
|----------|----------|
| No env vars set (default) | Identical to pre-PR-021 — all in-memory |
| `AIGATEWAY_STORAGE_BACKEND=memory` | Explicit in-memory, same behavior |
| `AIGATEWAY_STORAGE_BACKEND=sqlite` | Persistent SQLite, auto-migrations |
| `AIGATEWAY_STORAGE_BACKEND=postgres` | Persistent PostgreSQL, auto-migrations |
| `AIGATEWAY_STORAGE_BACKEND=redis` | Persistent Redis, no migrations needed |
| Mixed backends | Each store uses its configured backend |

## Architecture Decisions

1. **Optional injection over mandatory injection**: GatewayServerOptions fields are all optional. When not provided, in-memory defaults are used. This ensures zero impact on existing code.

2. **Write-through for metrics**: InMemoryDashboardState keeps a ring buffer in memory for fast SSE reads, while write-through to MetricsStore provides durability. Ring buffer is hydrated from store on startup.

3. **Shared connections**: Factory lazily initializes one connection per backend type (one SQLite DB, one Postgres pool, one Redis client), shared across all stores.

4. **Repository pattern (no generic base)**: Each store class directly implements its interface, consistent with the existing SqliteAuditStore pattern.

5. **Migration safety**: All migrations are idempotent (`CREATE TABLE IF NOT EXISTS`, `ON CONFLICT DO UPDATE`).

## Verification

```bash
# Type-check passes
npx tsc --noEmit

# Default mode (in-memory) — backward compatible
node apps/gateway/dist/main.js start --config gateway.config.json

# SQLite mode
AIGATEWAY_STORAGE_BACKEND=sqlite AIGATEWAY_SQLITE_DB_PATH=./data/test.db \
  node apps/gateway/dist/main.js start --config gateway.config.json

# PostgreSQL mode
AIGATEWAY_STORAGE_BACKEND=postgres AIGATEWAY_POSTGRES_URL=postgresql://localhost:5432/aigateway \
  node apps/gateway/dist/main.js start --config gateway.config.json

# Redis mode
AIGATEWAY_STORAGE_BACKEND=redis \
  node apps/gateway/dist/main.js start --config gateway.config.json

# Dashboard works in all modes
curl http://localhost:8787/api/metrics/summary
curl http://localhost:8787/api/audit
curl http://localhost:8787/api/keys
```
