# PR-019: Production Infrastructure

## Summary

Prepares AIGateway for production deployment with zero new user-facing features. Adds Kubernetes-native health probes, graceful shutdown with drain timeout, structured logging with correlation IDs, startup validation, production Docker/nginx, and comprehensive documentation.

## Modules Created

### `apps/gateway/src/startup/validate.ts` — Startup Validation (~80 LOC)

Pre-boot validation with 4 checks:

| Check | Severity | Behavior |
|-------|----------|----------|
| Config file exists | Fatal | Exits with code 1 if missing |
| Node.js ≥ 22 | Fatal | Exits with code 1 if old |
| Port availability | Warning | Logs warning if occupied (2s timeout) |
| Provider API keys | Warning | Maps provider IDs → env var names |

**Key type:** `StartupValidationResult` — discriminated union:
```typescript
{ ok: true; warnings: string[] } | { ok: false; fatal: string; warnings: string[] }
```

### `apps/gateway/src/server/routes/health.ts` — Kubernetes Health Routes (~90 LOC)

Three Kubernetes-native health probe endpoints:

| Route | Status | Behavior |
|-------|--------|----------|
| `GET /health/live` | Always 200 | Liveness: process is running |
| `GET /health/ready` | 200 or 503 | Readiness: `isStarted() && providersRegistered > 0` |
| `GET /health/startup` | 200 or 503 | Startup: `isStarted()` — protects K8s from killing slow pods |

**Key type:** `KubernetesHealthOptions` — dependency-injected:
```typescript
{ isStarted(): boolean; isReady(): boolean; registeredProviderCount(): number; configLoaded(): boolean }
```

Existing `/health` and `/ready` endpoints remain untouched. No route conflicts (Fastify specificity rules).

### `apps/gateway/src/server/logger.ts` — Structured Logger (~120 LOC)

Pino-based structured JSON logging with:

- **Service metadata:** name, version base fields
- **Secret redaction:** API keys, key hashes, authorization headers, tokens (6 redaction paths)
- **Request context:** requestId, correlationId (from `X-Correlation-Id` header), traceId (from OTel), clientIp
- **Level formatting:** String labels for readability

**Exports:**
- `createGatewayLogger(options?)` → `pino.LoggerOptions`
- `createRequestContextLogger(request, fastify)` → `pino.Logger` (child with context)
- `resolveCorrelationId(request)` → string
- `resolveTraceId()` → string | undefined

### `apps/gateway/src/server/graceful-shutdown.ts` — Graceful Shutdown (~100 LOC)

Ordered component teardown with configurable drain timeout:

```
1. fastify.close() — stop accepting, drain in-flight (raced against timeout)
2. eventBus.clear() — unsubscribe all listeners
3. dashboardState.cleanup() — unsubscribe dashboard listeners
4. metricsCleanup() — flush OTel metrics
5. configService.close() — stop file watcher
```

**Key type:** `GracefulShutdownHandle` — returned by factory:
```typescript
{ shutdown(): Promise<void> }
```

Each step is independently try/caught for error isolation. Drain timeout configurable via `AIGATEWAY_DRAIN_TIMEOUT_MS` (default 30s).

### `deploy/nginx/gateway.conf` — Production Nginx (~150 LOC)

Full reverse proxy configuration:

- **Rate limiting:** API (100r/s, burst 20), auth (10r/s, burst 5)
- **TLS:** TLSv1.2/1.3, secure ciphers, session cache
- **Security headers:** HSTS, CSP, X-Frame-Options, X-Content-Type-Options
- **SSE/Streaming:** `proxy_buffering off`, 300s read/send timeouts
- **Metrics restriction:** Internal networks only (127.0.0.1, 10/8, 172.16/12, 192.168/16)
- **Upstream keepalive:** 32 connections
- **Gzip:** JSON, JS, CSS, XML, SVG

### `docker-compose.prod.yml` — Production Docker Compose (~120 LOC)

Three services with production hardening:

| Service | Role | Resources | Networks |
|---------|------|-----------|----------|
| nginx | Public entry (TLS) | 1 CPU / 256MB | frontend + backend |
| gateway | Internal API | 2 CPU / 512MB | backend only |
| redis | Cache/session | 0.5 CPU / 192MB | backend only |

**Features:** Read-only filesystem, restart policies, JSON logging (rotated), healthchecks, named volumes, separate frontend/backend networks.

## Files Modified

### `apps/gateway/src/main.ts`

- Added startup validation before bootstrap (fatal → exit, warnings → console.warn)
- Created `GracefulShutdownHandle` with drain timeout from env
- Replaced direct shutdown calls with `gracefulShutdown.shutdown()`

### `apps/gateway/src/server/index.ts`

- Added `registerKubernetesHealthRoutes()` after enterprise routes
- Added `getDashboardState()` public getter
- Added `getMetricsCleanup()` public getter

### `apps/gateway/src/server/plugins.ts`

- `registerRequestIdPlugin`: Now generates/extracts correlation ID, attaches both requestId + correlationId to request
- `registerRequestLogging`: Now logs correlationId and traceId in structured output

### `Dockerfile`

- Added OCI image labels (title, description, vendor, source, license)
- Added `dumb-init` for proper PID 1 signal forwarding
- Added `HEALTHCHECK` instruction using `/health/live`
- Updated ENTRYPOINT to use `dumb-init --`

### `docker-compose.yml`

- Updated healthcheck to use `/health/live` endpoint
- Added `AIGATEWAY_DRAIN_TIMEOUT_MS=30000` environment variable

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `AIGATEWAY_DRAIN_TIMEOUT_MS` | `30000` | Graceful shutdown drain timeout |
| `AIGATEWAY_LOG_LEVEL` | `info` | Log level (trace/debug/info/warn/error/fatal) |
| `AIGATEWAY_METRICS_ENABLED` | `true` | Enable OTel + Prometheus metrics |

## Shutdown Sequence

```
SIGTERM/SIGINT received
  → gracefulShutdown.shutdown()
    → Step 1: fastify.close() (raced against drain timeout)
    → Step 2: eventBus.clear()
    → Step 3: dashboardState.cleanup()
    → Step 4: metricsCleanup()
    → Step 5: configService.close()
  → process.exit(0)
```

## Health Probe Behavior

```
GET /health/live  → 200 (always)
GET /health/ready → 200 (started + providers > 0) or 503
GET /health/startup → 200 (started) or 503
```

## Files Summary

### New (5 files)

| File | LOC | Purpose |
|------|-----|---------|
| `apps/gateway/src/startup/validate.ts` | ~80 | Startup validation |
| `apps/gateway/src/startup/index.ts` | ~5 | Barrel export |
| `apps/gateway/src/server/routes/health.ts` | ~90 | K8s health probes |
| `apps/gateway/src/server/logger.ts` | ~120 | Structured logger |
| `apps/gateway/src/server/graceful-shutdown.ts` | ~100 | Graceful shutdown |
| `deploy/nginx/gateway.conf` | ~150 | Production nginx |
| `docker-compose.prod.yml` | ~120 | Production compose |

### Modified (5 files)

| File | Changes |
|------|---------|
| `apps/gateway/src/main.ts` | Startup validation + graceful shutdown wiring |
| `apps/gateway/src/server/index.ts` | K8s routes, public getters |
| `apps/gateway/src/server/plugins.ts` | Correlation ID + trace ID in logs |
| `Dockerfile` | OCI labels, dumb-init, HEALTHCHECK |
| `docker-compose.yml` | Healthcheck endpoint, drain timeout env |

### Documentation (4 files)

| File | Changes |
|------|---------|
| `README.md` | Added production deployment section, K8s health endpoints, env vars |
| `AGENT.md` | Added 4 production infrastructure modules to table + responsibilities |
| `CHANGELOG.md` | Added PR-019 production infrastructure entries |
| `docs/reports/PR-019-PRODUCTION-INFRASTRUCTURE.md` | This file |

**Total new LOC:** ~665 (code) + ~150 (nginx) + ~120 (compose) = ~935
**Breaking changes:** None
**New user-facing features:** None (deployment/operations only)
