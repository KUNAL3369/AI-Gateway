# Architecture

AIGateway is a local AI traffic control plane — a proxy that sits between coding assistants and AI providers. It provides an OpenAI-compatible API surface, intelligent routing, and enterprise-grade reliability.

## System Overview

```
                          ┌─────────────────────────────────────┐
                          │           AI PROVIDERS               │
                          │                                     │
                          │  ┌─────────┐ ┌──────────┐ ┌──────┐ │
                          │  │ OpenAI  │ │Anthropic │ │Google│ │
                          │  └────┬────┘ └────┬─────┘ └──┬───┘ │
                          │       │           │          │      │
                          │  ┌────┴────┐ ┌────┴─────┐ ┌─┴────┐│
                          │  │OpenRouter│ │ DeepSeek │ │Mistral││
                          │  └────┬────┘ └────┬─────┘ └──┬───┘ │
                          │       │           │          │      │
                          └───────┼───────────┼──────────┼──────┘
                                  │           │          │
                    ┌─────────────┴───────────┴──────────┴─────────────┐
                    │                                                 │
                    │              AIGATEWAY PROXY                     │
                    │                                                 │
                    │  ┌──────────────────────────────────────────┐   │
                    │  │           HTTP SERVER (Fastify)           │   │
                    │  │  /v1/chat/completions  /v1/embeddings    │   │
                    │  │  /v1/models  /v1/responses  /metrics     │   │
                    │  └──────────────────┬───────────────────────┘   │
                    │                     │                           │
                    │  ┌──────────────────┴───────────────────────┐   │
                    │  │         MIDDLEWARE PIPELINE               │   │
                    │  │  Auth → RBAC → Rate Limit → Quota → ...  │   │
                    │  └──────────────────┬───────────────────────┘   │
                    │                     │                           │
                    │  ┌──────────────────┴───────────────────────┐   │
                    │  │           ORCHESTRATOR                    │   │
                    │  │  Alias → Affinity → Schedule → Execute   │   │
                    │  └──────────────────┬───────────────────────┘   │
                    │                     │                           │
                    │  ┌─────────┐ ┌──────┴─────┐ ┌───────────────┐  │
                    │  │Scheduler│ │Circuit     │ │Retry Engine   │  │
                    │  │         │ │Breaker     │ │               │  │
                    │  └─────────┘ └────────────┘ └───────────────┘  │
                    │                                                 │
                    │  ┌─────────┐ ┌────────────┐ ┌───────────────┐  │
                    │  │Provider │ │Event Bus   │ │Account Mgr   │  │
                    │  │Registry │ │            │ │               │  │
                    │  └─────────┘ └────────────┘ └───────────────┘  │
                    │                                                 │
                    └─────────────────────────────────────────────────┘
                                  │
                    ┌─────────────┴───────────────┐
                    │        CONFIGURATION          │
                    │  gateway.config.json          │
                    │  (hot-reloaded via watcher)   │
                    └─────────────────────────────┘
```

---

## Module Architecture

AIGateway follows a layered architecture with strict dependency rules:

```
┌──────────────────────────────────────────────────┐
│                 apps/gateway                      │
│  (HTTP server, CLI, bootstrap, orchestrator)      │
├──────────────────────────────────────────────────┤
│                 libs/provider                     │
│  (Provider adapters, registry, discovery)         │
├──────────────────────────────────────────────────┤
│                 libs/core                         │
│  (Domain logic: scheduling, circuit breaker,      │
│   retry, security, routing, health, events)       │
├──────────────────────────────────────────────────┤
│                 libs/shared                       │
│  (Result<T,E>, Brand<T>, zero dependencies)       │
└──────────────────────────────────────────────────┘
```

**Dependency rules:**
- `shared` depends on nothing
- `core` depends only on `shared`
- `provider` depends on `core` and `shared`
- `gateway` depends on all three

---

## Request Lifecycle

A complete request flows through these stages:

```
1. RECEIVE
   Client sends POST /v1/chat/completions
   │
2. VALIDATE
   Zod schema validates the request body
   │
3. AUTHENTICATE
   Extract and validate credentials (API key, JWT)
   │
4. AUTHORIZE
   Check RBAC permissions
   │
5. RATE LIMIT
   Check rate limit rules (global, per-key, per-workspace)
   │
6. QUOTA CHECK
   Verify quota limits (daily, monthly)
   │
7. CREATE CONTEXT
   Generate requestId, timestamp, trace info
   │
8. RESOLVE ALIAS
   "gpt-4" → provider: openai, model: gpt-4-turbo
   │
9. APPLY AFFINITY
   Workspace "my-project" → force anthropic
   │
10. SCHEDULE ACCOUNT
    Scheduler selects best account from candidates
    │
11. CHECK CIRCUIT BREAKER
    Is the selected account available?
    │
    ├─ YES → proceed
    └─ NO  → try next account or fallback
        │
12. RETRY ENGINE
    Execute with automatic retries on failure
    │
13. CALL PROVIDER
    provider.chat() → HTTP request to provider API
    │
14. CLASSIFY RESPONSE
    Map HTTP status to GatewayError class
    │
15. RECORD RESULT
    Circuit breaker tracks success/failure
    │
16. EMIT EVENTS
    Publish domain events (RequestCompleted, etc.)
    │
17. RECORD METRICS
    Update counters, histograms, gauges
    │
18. RESPOND
    Return OpenAI-compatible response to client
```

---

## Core Modules

### EventBus

In-process typed pub/sub for domain events.

```
EventBus
  ├── publish(event)         → fan-out to all subscribers
  ├── subscribe(name, fn)    → register a handler
  └── unsubscribe(name, fn)  → remove a handler
```

30+ event types covering:
- Config lifecycle (reload started/succeeded/failed)
- Request lifecycle (started/completed/provider-failed)
- Retry lifecycle (scheduled/started/succeeded/failed/exhausted/cancelled)
- Circuit breaker (opened/closed/half-opened/failure-recorded/success-recorded)
- Account lifecycle (cooldown started/ended/enabled/disabled/status-changed)
- Scheduler lifecycle (started/completed/no-candidate/strategy-selected)
- Provider health (health-changed)
- Routing (fallback-triggered/route-selected)
- Tenancy (tenant/workspace created/updated/deleted)
- Security (authentication succeeded/failed, permission denied, rate limit exceeded, quota exceeded)

### AccountManager

Manages provider accounts (API keys) with status tracking.

```
AccountManager
  ├── loadAccounts(config)      → initialize from config
  ├── getAll()                  → all account read models
  ├── getById(id)               → specific account
  ├── setStatus(id, status)     → update account status
  ├── enable(id) / disable(id)  → toggle account
  └── getByProvider(providerId) → filter by provider
```

### Scheduler

Selects the best account for a request using pluggable strategies.

```
Scheduler
  ├── select(context, capabilities?) → SelectionResult
  └── filterByCapabilities(accounts, required) → candidates
```

Strategies: Priority, RoundRobin, LeastUsed, Weighted, Random, StickyProject

### CircuitBreaker

Per-account state machine: CLOSED → OPEN → HALF_OPEN → CLOSED

```
CircuitBreaker
  ├── shouldAllowRequest(accountId) → boolean
  ├── recordSuccess(accountId)
  ├── recordFailure(accountId)
  ├── getState(accountId) → snapshot
  └── reset(accountId)
```

### RetryEngine

Automatic retries with configurable backoff.

```
RetryEngine
  └── execute<T>(requestId, operation, options) → Result<T, RetryError>
```

### ProviderRegistry

Map of provider ID → ProviderPlugin.

```
Registry
  ├── register(plugin)
  ├── get(id) → plugin
  └── list() → plugins[]
```

### GatewayOrchestrator

Coordinates the full request lifecycle.

```
GatewayOrchestrator
  ├── handleChat(request, context)      → Result<ChatResponse>
  ├── handleEmbeddings(request, context) → Result<EmbeddingResponse>
  └── resolveModelAndAccount(model, ctx) → { resolvedModel, account }
```

---

## Error Handling

### Error Classification

All provider errors are classified into error classes:

| Class | Retryable | Opens Circuit | Safe for Client |
|---|---|---|---|
| `CLIENT_ERROR` | No | No | Yes |
| `AUTH_ERROR` | No | Yes | No |
| `RATE_LIMIT` | Yes | Yes | No |
| `QUOTA_EXHAUSTED` | Yes | Yes | No |
| `TEMPORARY_PROVIDER_ERROR` | Yes | Yes | No |
| `TIMEOUT` | Yes | Yes | No |
| `NETWORK_ERROR` | Yes | Yes | No |
| `CIRCUIT_OPEN` | No | No | Yes |
| `NO_ROUTE_AVAILABLE` | No | No | Yes |
| `INTERNAL_ERROR` | Yes | No | No |

### Error Flow

```
Provider returns error
    │
    ▼
classify(error) → GatewayError
    │
    ├─ retryable? → RetryEngine retries with backoff
    ├─ opensCircuit? → CircuitBreaker.recordFailure()
    └─ safeForClient? → Error message sent to client
```

### Result Pattern

All fallible operations return discriminated unions, never throw exceptions for business logic errors:

```typescript
// Success
{ ok: true, value: ChatResponse }

// Failure
{ ok: false, error: GatewayError }
```

---

## Data Flow Diagrams

### Chat Completion (Happy Path)

```
Client                    AIGateway              OpenAI
  │                          │                     │
  │  POST /v1/chat/          │                     │
  │  completions             │                     │
  │─────────────────────────>│                     │
  │                          │  resolve "gpt-4"    │
  │                          │  → openai/gpt-4-turbo│
  │                          │                     │
  │                          │  schedule account    │
  │                          │  → openai-1         │
  │                          │                     │
  │                          │  POST /v1/chat/     │
  │                          │  completions        │
  │                          │────────────────────>│
  │                          │                     │
  │                          │  200 OK             │
  │                          │<────────────────────│
  │                          │                     │
  │  200 OK                  │                     │
  │<─────────────────────────│                     │
```

### Retry + Failover

```
Client                    AIGateway              OpenAI     Anthropic
  │                          │                     │           │
  │  POST /v1/chat/          │                     │           │
  │  completions             │                     │           │
  │─────────────────────────>│                     │           │
  │                          │  POST ...           │           │
  │                          │────────────────────>│           │
  │                          │                     │           │
  │                          │  429 Rate Limited   │           │
  │                          │<────────────────────│           │
  │                          │                     │           │
  │                          │  circuit: record     │           │
  │                          │  failure            │           │
  │                          │                     │           │
  │                          │  RETRY (exponential)│           │
  │                          │  POST ...           │           │
  │                          │────────────────────>│           │
  │                          │                     │           │
  │                          │  429 again          │           │
  │                          │<────────────────────│           │
  │                          │                     │           │
  │                          │  FAIL OVER          │           │
  │                          │  POST /v1/messages  │           │
  │                          │────────────────────────────────>│
  │                          │                     │           │
  │                          │  200 OK             │           │
  │                          │<────────────────────────────────│
  │                          │                     │           │
  │  200 OK                  │                     │           │
  │<─────────────────────────│                     │           │
```

### Event Flow

```
RequestStarted
    → SchedulerStarted
        → SchedulerStrategySelected
        → SchedulerCompleted
            → RouteSelected
                → [provider call succeeds]
                    → RetrySucceeded (if retry)
                    → CircuitSuccessRecorded
                    → RequestCompleted
                → [provider call fails]
                    → ProviderFailed
                    → RetryFailed
                        → [retryable?]
                            → RetryScheduled
                            → RetryStarted
                            → [succeeds] RetrySucceeded → CircuitSuccessRecorded
                            → [fails] RetryFailed → RetryExhausted
                        → CircuitFailureRecorded
                            → [threshold reached] CircuitOpened
                        → FallbackTriggered
                            → RouteSelected (next provider)
```

---

## State Management

### RuntimeState

In-memory state store for mutable runtime data:

```
RuntimeState
  ├── accounts: Map<string, AccountState>
  ├── circuits: Map<string, CircuitState>
  └── snapshots: Map<string, Snapshot>
```

All mutations go through AccountManager public APIs. No module mutates state directly.

### Account Read Models

All query results are immutable (frozen). No module can corrupt another's state.

---

## Configuration Flow

```
config.json
    │
    ▼
Zod Schema Validation
    │
    ▼
GatewayConfig object
    │
    ├── providers → ProviderRegistry.register()
    ├── accounts → AccountManager.load()
    ├── aliases → Orchestrator (model resolution)
    ├── affinity → Orchestrator (workspace routing)
    ├── circuitBreaker → CircuitBreaker policy
    ├── retry → RetryEngine policy
    └── server → Fastify options
```

All configurable values flow through the configuration system. No hardcoded values in business logic.

---

## CLI Commands

| Command | Description |
|---|---|
| `start [config-path]` | Start the gateway server |
| `stop` | Stop the running gateway |
| `status` | Show gateway status (uptime, version) |
| `logs` | Stream gateway logs |
| `doctor` | Diagnose configuration and environment |
| `account:add` | Add a new provider account |
| `account:list` | List all configured accounts |
| `account:remove` | Remove an account |
| `account:enable` | Enable a disabled account |
| `account:disable` | Disable an account |
| `account:test` | Test an account's API key |
| `provider:list` | List configured providers |
| `provider:test` | Test provider connectivity |
| `models:list` | List available models |
| `config:validate` | Validate the config file |
| `config:reload` | Reload configuration |

---

## Key Design Principles

1. **Immutable Read Models** — All query results use `Object.freeze()`. No module can corrupt another's state.
2. **Event-Driven** — Modules communicate via typed events, not direct calls.
3. **Strategy Pattern** — Scheduling, retry backoff, health checks, load balancing all use pluggable strategies.
4. **Result<T, E>** — All fallible operations return discriminated unions. No thrown exceptions for expected failures.
5. **Transport Agnostic** — Domain modules have zero knowledge of HTTP, Fastify, CLI, or filesystem.

---

## Technology Stack

| Component | Technology |
|---|---|
| HTTP Server | Fastify 5.x |
| Validation | Zod 3.x |
| Logging | Pino 9.x |
| HTTP Client | undici 6.x |
| Database (optional) | better-sqlite3 11.x |
| Cache (optional) | ioredis 5.x |
| Metrics | OpenTelemetry |
| Language | TypeScript 5.5+ (strict) |
| Runtime | Node.js 22+ (ESM) |

---

## Next Steps

- [Observability](./observability.md) -- Metrics, logging, tracing
- [Configuration Reference](./configuration.md) -- Full config options
- [Security Guide](./security.md) -- Security architecture
- [Deployment Guide](./deployment.md) -- Production setup
