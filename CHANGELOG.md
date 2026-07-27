# Changelog

All notable changes to AIGateway will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [1.0.0] - 2026-07-25

### Added

**Release Hardening (PR-029 through PR-032)**
- GitHub repository production validation: CI/CD, security, documentation, community health
- Added MIT LICENSE, SECURITY.md, CONTRIBUTING.md, CODE_OF_CONDUCT.md
- Added Dependabot for 6 ecosystems (npm, GitHub Actions, Docker, pip, Maven, NuGet)
- Added CodeQL analysis and security scanning workflows
- Added bug report and feature request issue templates, PR template
- Added secret scanning with push protection and custom patterns
- Competitive analysis against Helicone, Portkey, Envoy AI Gateway, LiteLLM, Kong AI Gateway
- Production deployment hardening: multi-platform Docker (amd64 + arm64), workflow timeouts, concurrency groups
- Cross-platform test runner (`scripts/run-tests.mjs`) for Windows + Unix compatibility
- Helm chart version corrected to 1.0.0
- Prettier + EditorConfig for consistent code formatting
- `.env.example` with all environment variables documented
- ROADMAP.md with v1.1-v2.0 planned features
- FAQ.md with common questions and troubleshooting
- CLI `config set` bug fix: now uses `resolveGatewayUrl()` instead of hardcoded URL
- CLI `version` command: now reads from package.json dynamically

**Release Blocker Resolution (PR-027)**
- Fixed TypeScript build: resolved all 92 compilation errors (`exactOptionalPropertyTypes`, `noUncheckedIndexedAccess`, async/sync interface mismatches)
- Removed Docker build quality gate bypass — build now compiles cleanly without fallbacks
- Added Java SDK (`sdks/java/`) — Maven project with Jackson serialization, JUnit 5 testing
- Added .NET SDK (`sdks/dotnet/`) — .NET 8 project with System.Text.Json, nullable enabled
- Secured PostgreSQL backup module: replaced `child_process.exec` with `spawn`, added input validation to prevent command injection
- Fixed version consistency across all package.json files (root, gateway, core, provider, shared) — all aligned at 1.0.0
- Updated documentation: README lists all 5 SDKs, CHANGELOG corrected

**Production Storage Abstractions (PR-021)**
- Pluggable storage interfaces in `@aigateway/core`: `ApiKeyStore`, `MetricsStore`, `ProviderStateStore`, `ConfigurationStore`
- In-memory implementations for zero-config development
- SQLite backend: single-file persistence, auto-migrations, backup/restore
- PostgreSQL backend: production-grade persistence, connection pooling, transaction support, pg_dump/restore
- Redis backend: high-throughput persistence, sorted sets for ordering, pipeline batch operations
- Storage factory with lazy connection initialization and shared backend instances
- Environment-variable configuration: `AIGATEWAY_STORAGE_BACKEND` (memory/sqlite/postgres/redis)
- Per-store backend override: `AIGATEWAY_STORAGE_API_KEY`, `AIGATEWAY_STORAGE_METRICS`, etc.
- Mixed backend support: use different storage for different stores
- Write-through metrics: ring buffer in memory for fast reads, persistent store for durability
- Dashboard compatibility: zero breaking changes, optional injection pattern
- Backup/restore utilities for all backends (SQLite backup API, pg_dump, Redis BGSAVE)

**Kubernetes Support (PR-020)**
- Complete Helm chart with all Kubernetes resource types:
  - Ingress with TLS, path routing, cert-manager annotations
  - Secret for API keys and Redis credentials
  - PersistentVolumeClaim for data persistence
  - NetworkPolicy with deny-all default and explicit allows
  - Post-install NOTES.txt with connection and troubleshooting info
- Helm chart updates:
  - K8s-native health probes (`/health/live`, `/health/ready`, `/health/startup`)
  - Configurable deployment strategy (RollingUpdate with maxSurge/maxUnavailable)
  - Redis environment variables injection from Secret
  - tmpfs mount for read-only root filesystem
  - terminationGracePeriodSeconds (35s, exceeds drain timeout)
  - Optional Bitnami Redis subchart dependency
- Kustomize base and overlays:
  - Base: deployment, service, configmap, HPA, PDB, namespace
  - Dev overlay: 1 replica, debug logging, NodePort, no HPA/PDB
  - Staging overlay: 2 replicas, HPA 2-5, ingress, NetworkPolicy
  - Production overlay: 3 replicas, HPA 3-20, cert-manager TLS, PDB minAvailable 2, ServiceMonitor
- Deployment strategies:
  - Rolling update (default, configurable maxSurge/maxUnavailable)
  - Blue/Green: two deployments with service selector swap
    - promote.sh — verifies green health, swaps selector
    - rollback.sh — verifies blue health, swaps back
  - Canary: traffic splitting with optional Istio VirtualService
    - promote.sh — scales canary to full, removes stable
    - rollback.sh — deletes canary, cleans up Istio resources
- Redis integration:
  - Helm values for Redis host/port/password/existingSecret
  - Automatic REDIS_URL and REDIS_PASSWORD injection
  - Bitnami Redis subchart (optional)
  - RedisRateLimiter for distributed rate limiting (atomic INCR + EXPIRE)
- Comprehensive deployment documentation:
  - Helm installation and upgrade instructions
  - Kustomize usage per environment
  - Deployment strategy guides with scripts
  - Redis configuration and troubleshooting
  - Autoscaling, monitoring, production checklist

**Production Infrastructure (PR-019)**
- Startup validation module with 4 pre-boot checks:
  - Config file existence (fatal)
  - Node.js ≥ 22 version check (fatal)
  - Port availability scan (warning)
  - Provider API key presence (warning)
- Kubernetes-native health probe endpoints:
  - `GET /health/live` — Liveness probe (always 200)
  - `GET /health/ready` — Readiness probe (200 when started + providers registered)
  - `GET /health/startup` — Startup probe (200 when server started)
- Structured JSON logging with Pino:
  - Service name and version base fields
  - Secret redaction (API keys, key hashes, authorization headers, tokens)
  - Request context: requestId, correlationId, traceId, clientIp
  - Correlation ID from `X-Correlation-Id` header or auto-generated
  - OTel trace context extraction for trace ID propagation
- Graceful shutdown orchestrator:
  - Ordered teardown: fastify.close → eventBus.clear → dashboardState.cleanup → metricsCleanup → configService.close
  - Configurable drain timeout via `AIGATEWAY_DRAIN_TIMEOUT_MS` (default 30s)
  - Error isolation: each cleanup step independently try/caught
  - SIGTERM/SIGINT signal handling in main.ts
- Production Docker improvements:
  - OCI image labels (title, description, vendor, source, license)
  - `dumb-init` for proper PID 1 signal forwarding
  - `HEALTHCHECK` instruction using `/health/live`
  - Non-root container (uid 1001)
- Production nginx reverse proxy (`deploy/nginx/gateway.conf`):
  - Rate limiting zones: API (100r/s), auth (10r/s)
  - TLS termination with HSTS, secure ciphers
  - Security headers (CSP, X-Frame-Options, X-Content-Type-Options)
  - SSE/streaming support (proxy_buffering off, 300s timeouts)
  - Metrics restricted to internal networks
  - Upstream keepalive (32 connections)
  - Gzip compression
- Production Docker Compose (`docker-compose.prod.yml`):
  - Gateway service (internal only, not exposed to host)
  - Nginx service (public entry point with TLS)
  - Redis service (session/cache store)
  - Resource limits, restart policies, healthchecks
  - Separate frontend/backend networks
  - Read-only filesystem hints

**Core Infrastructure**
- Fastify HTTP server with OpenAI-compatible `/v1` API surface
- Provider plugin contract (`ProviderPlugin` interface)
- Provider registry with dynamic provider registration
- Request middleware pipeline
- Event bus for typed in-process pub/sub (30+ domain events)
- Runtime state management with immutable snapshots
- Configuration service with Zod validation and hot reload
- Environment variable interpolation in config (`${VAR_NAME}`)

**Routing & Scheduling**
- Account scheduler with pluggable strategies:
  - Priority strategy (lowest priority number wins)
  - Round-robin strategy (even distribution)
  - Weighted strategy (proportional to weight)
  - Least-used strategy (fewest active requests)
  - Random strategy (uniform random selection)
  - Sticky-project strategy (consistent hashing)
- Model aliases with multi-route fallback
- Project affinity rules (workspace pattern matching)
- Adaptive routing with latency/success-rate/health scoring
- Fallback chains for provider failover
- Load balancing (weighted, round-robin, least-used)

**Provider Adapters (7 total)**
- OpenAI adapter (native API, bearer auth, model discovery)
- Anthropic adapter (Messages API, x-api-key auth, static fallback models)
- Google Gemini adapter (generateContent, API key auth, model filtering)
- OpenRouter adapter (OpenAI-compatible, custom headers)
- DeepSeek adapter (generic OpenAI-compatible)
- Mistral AI adapter (generic OpenAI-compatible)
- Generic OpenAI-compatible adapter (any OpenAI-compatible endpoint)
- Base provider with shared HTTP client (undici)
- Error classification per provider

**Resilience Patterns**
- Circuit breaker (CLOSED / OPEN / HALF_OPEN state machine, per-account)
- Retry engine with 4 backoff strategies:
  - Fixed delay
  - Linear backoff
  - Exponential backoff
  - Exponential with jitter
- Max attempts and max elapsed time limits
- AbortSignal support for cancellation
- Circuit breaker + retry engine integration

**Security**
- Authentication pipeline (API Key, JWT, OAuth2, SSO extension)
- API key authentication with SHA-256 hashing and timing-safe comparison
- JWT validation (sub, exp, nbf, iss, aud)
- OAuth2 authenticator (extension point)
- SSO authenticator (abstract base for SAML/OIDC)
- RBAC authorization with 5 roles:
  - admin (full access)
  - workspace_admin (workspace-scoped)
  - project_admin (project-scoped)
  - developer (chat + embeddings)
  - viewer (read-only)
- 13 granular permissions
- Workspace and project isolation enforcement
- Rate limiting:
  - Sliding window counter algorithm
  - Token bucket algorithm
  - Concurrent request limiter
  - Per-key, per-workspace, per-endpoint rules
  - Redis-backed distributed rate limiting
- Quota management:
  - Scopes: global, key, workspace, project, provider, model
  - Windows: daily, monthly
  - Automatic window reset
- Audit logging:
  - InMemoryAuditStore with configurable max entries
  - Query support with filters (eventType, identityId, outcome, time range)
  - Security event capture

**Server & API**
- POST `/v1/chat/completions` (streaming + non-streaming)
- POST `/v1/embeddings`
- POST `/v1/responses` (OpenAI Responses API)
- GET `/v1/models` (model listing)
- GET `/openapi.json` (OpenAPI 3.1 spec)
- GET `/health` (liveness check)
- GET `/ready` (readiness check)
- GET `/version` (version info)
- GET `/status` (server status with uptime)
- GET `/metrics` (Prometheus metrics)
- GET `/accounts` (account listing)
- GET `/providers` (provider listing)
- GET `/routes` (routing config)
- GET `/config` (current config dump)
- POST `/reload` (manual config reload)
- SSE streaming with proper chunk serialization
- Request ID generation (UUID v4)
- Request logging plugin
- Auth hook plugin
- Rate limit hook plugin

**CLI Commands**
- `start` - Start the gateway server
- `stop` - Stop the gateway
- `status` - Show gateway status
- `logs` - View gateway logs
- `doctor` - Diagnose configuration issues
- `account:add` / `account:list` / `account:remove` / `account:enable` / `account:disable` / `account:test`
- `provider:list` / `provider:test`
- `models:list`
- `config:validate` / `config:reload`

**Observability**
- OpenTelemetry metrics with Prometheus export
- Structured JSON logging (Pino)
- Request lifecycle event tracking
- Provider health monitoring (healthy / degraded / unhealthy)
- Health check strategies (ping, model_list, http_head)

**Storage**
- SQLite audit store (persistent)
- SQLite quota store (persistent)
- Redis audit store (distributed)
- Redis rate limiter (distributed)
- Redis client wrapper

**Caching**
- Response cache (in-memory)
- Redis cache
- Semantic cache

**Multi-Tenancy**
- Tenant manager (create, update, delete)
- Workspace manager (create, update, delete)
- Tenant resolution (header, JWT, subdomain)
- Tenant-scoped quotas and rate limits

**Infrastructure**
- Docker support
- docker-compose with Redis
- Config hot reload with file watching
- Graceful shutdown (SIGINT/SIGTERM)
- Health check endpoints for orchestrators

**Testing**
- Unit tests for all core modules
- Integration tests for server routes
- Provider adapter tests
- Circuit breaker tests
- Retry engine tests
- Scheduler tests
- Security module tests
- CLI command tests

**Documentation**
- Architecture freeze document
- PR completion reports (PR-008 through PR-019)

### Changed

- N/A (initial release)

### Fixed

- CLI `config set` command hardcoded `http://localhost:8787` — now uses `resolveGatewayUrl()` like all other CLI commands
- CLI `version` command hardcoded "1.0.0" — now reads version from package.json dynamically
- Test script used fragile hardcoded file paths — replaced with cross-platform glob runner
- Helm chart version was 0.1.0/0.0.0 — corrected to 1.0.0/1.0.0

### Known Issues

- 13 pre-existing test failures in plugin integration tests (error code rename: `VERSION_MISMATCH` → `INCOMPATIBLE_SDK_VERSION`)
- Azure OpenAI and AWS Bedrock providers not yet supported (planned for v1.1)
- No automated SDK publishing (manual per release, planned for v1.1)
