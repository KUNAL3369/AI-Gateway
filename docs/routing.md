# Routing Guide

AIGateway's routing system determines how incoming requests are mapped to provider accounts. This covers scheduling strategies, fallback chains, load balancing, adaptive routing, model aliases, and project affinity.

## Request Routing Overview

```
Client Request
     │
     ▼
┌─────────────────────┐
│  Resolve Alias      │  "gpt-4" → provider: openai, model: gpt-4-turbo
└─────────┬───────────┘
          │
          ▼
┌─────────────────────┐
│  Apply Affinity     │  Workspace "my-project" → force anthropic
└─────────┬───────────┘
          │
          ▼
┌─────────────────────┐
│  Select Account     │  Scheduler picks best account from candidates
└─────────┬───────────┘
          │
          ▼
┌─────────────────────┐
│  Check Circuit      │  Is this account available?
└─────────┬───────────┘
          │
     ┌────┴────┐
     │ allowed?│
     └────┬────┘
    yes   │   no → try next account / fallback chain
     │    │
     ▼    │
┌─────────┴─────────┐
│  Retry Engine      │  Execute with automatic retries
└─────────┬─────────┘
          │
          ▼
┌─────────────────────┐
│  Call Provider      │  provider.chat() or provider.embeddings()
└─────────┬───────────┘
          │
          ▼
┌─────────────────────┐
│  Record Result      │  Circuit breaker tracks success/failure
└─────────────────────┘
```

---

## Scheduling Strategies

The scheduler selects which account handles a request. Configure via the account's `priority` and `weight` fields.

### Priority Strategy

Selects the account with the lowest `priority` number among healthy accounts.

```json
{
  "accounts": [
    { "id": "a1", "priority": 1, "weight": 1, ... },
    { "id": "a2", "priority": 2, "weight": 1, ... },
    { "id": "a3", "priority": 3, "weight": 1, ... }
  ]
}
```

**Selection**: `a1` (priority 1) > `a2` (priority 2) > `a3` (priority 3)

Use case: Primary + failover accounts.

---

### Round-Robin Strategy

Cycles through accounts in order, distributing requests evenly.

```json
{
  "accounts": [
    { "id": "a1", "priority": 1, "weight": 1, ... },
    { "id": "a2", "priority": 1, "weight": 1, ... },
    { "id": "a3", "priority": 1, "weight": 1, ... }
  ]
}
```

**Selection**: `a1` -> `a2` -> `a3` -> `a1` -> ...

Use case: Even distribution across equal-tier accounts.

---

### Weighted Strategy

Accounts are selected proportionally to their `weight`.

```json
{
  "accounts": [
    { "id": "a1", "priority": 1, "weight": 3, ... },
    { "id": "a2", "priority": 1, "weight": 1, ... }
  ]
}
```

**Selection**: `a1` gets ~75% of traffic, `a2` gets ~25%.

Use case: Gradual migration, capacity-based routing.

---

### Least-Used Strategy

Routes to the account with the fewest active requests.

```json
{
  "accounts": [
    { "id": "a1", "priority": 1, "weight": 1, ... },
    { "id": "a2", "priority": 1, "weight": 1, ... }
  ]
}
```

**Selection**: Always picks the account with the lowest concurrent request count.

Use case: Preventing overload on any single account.

---

### Random Strategy

Selects a random healthy account.

```json
{
  "accounts": [
    { "id": "a1", "priority": 1, "weight": 1, ... },
    { "id": "a2", "priority": 1, "weight": 1, ... }
  ]
}
```

Use case: Load testing, simple even distribution.

---

### Sticky-Project Strategy

Routes requests from the same project/workspace to the same account. Falls back to round-robin for unrecognized projects.

```json
{
  "accounts": [
    { "id": "a1", "priority": 1, "weight": 1, ... },
    { "id": "a2", "priority": 1, "weight": 1, ... }
  ]
}
```

**Selection**: Project hash determines account assignment. Same project always goes to the same account.

Use case: Billing isolation, per-project rate limits.

---

## Model Aliases

Aliases map friendly model names to specific provider + model combinations.

### Basic Alias

```json
{
  "aliases": {
    "gpt-4": {
      "name": "gpt-4",
      "routes": [
        { "providerId": "openai", "model": "gpt-4-turbo" }
      ]
    }
  }
}
```

Request for `"gpt-4"` -> resolved to `openai/gpt-4-turbo`.

### Multi-Route Alias (Fallback)

When an alias has multiple routes, the gateway can failover between them:

```json
{
  "aliases": {
    "fast": {
      "name": "fast",
      "routes": [
        { "providerId": "openai", "model": "gpt-4o-mini" },
        { "providerId": "anthropic", "model": "claude-haiku-4-5-20251001" }
      ]
    }
  }
}
```

### Pinned Account Alias

Pin an alias to a specific account:

```json
{
  "aliases": {
    "gpt-4": {
      "name": "gpt-4",
      "routes": [
        { "providerId": "openai", "model": "gpt-4-turbo", "accountId": "openai-1" }
      ]
    }
  }
}
```

---

## Fallback Chains

Fallback chains define the order of provider + model pairs to try when the primary route fails.

```json
{
  "routing": {
    "fallbackChains": [
      {
        "id": "main-chain",
        "name": "Primary → Anthropic → Google",
        "entries": [
          { "providerId": "openai", "model": "gpt-4-turbo", "weight": 1 },
          { "providerId": "anthropic", "model": "claude-sonnet-5-20250601", "weight": 1 },
          { "providerId": "google", "model": "gemini-2.0-flash", "weight": 1 }
        ]
      }
    ]
  }
}
```

### How Fallback Works

1. Request arrives for `gpt-4` (alias resolves to `openai/gpt-4-turbo`)
2. Gateway tries `openai/gpt-4-turbo`
3. If it fails (rate limit, circuit open, etc.), try `anthropic/claude-sonnet-5`
4. If that fails too, try `google/gemini-2.0-flash`
5. If all fail, return the last error to the client

### Error Classes That Trigger Fallback

| Error Class | Triggers Fallback? |
|---|---|
| `RATE_LIMIT` | Yes |
| `TEMPORARY_PROVIDER_ERROR` | Yes |
| `TIMEOUT` | Yes |
| `NETWORK_ERROR` | Yes |
| `CIRCUIT_OPEN` | Yes |
| `AUTH_ERROR` | No (account-specific, not transient) |
| `CLIENT_ERROR` | No (request is invalid) |

---

## Load Balancing

When multiple accounts are eligible for a request, load balancing determines which one to use.

### Weighted Load Balancing (Default)

Accounts receive traffic proportional to their weight.

```json
{
  "accounts": [
    { "id": "a1", "weight": 3, ... },
    { "id": "a2", "weight": 1, ... }
  ]
}
```

### Round-Robin Load Balancing

Distributes requests evenly in sequence.

### Least-Used Load Balancing

Routes to the account with the fewest active in-flight requests.

### Load Balancer Result

Each selection produces a score and reasons:

```typescript
interface LoadBalancerResult {
  accountId: string;  // Selected account
  score: number;      // Computed score (higher = better)
  reasons: string[];  // Why this account was selected
}
```

---

## Adaptive Routing

Adaptive routing scores providers based on real-time performance data. The composite score weighs:

| Factor | Default Weight | Description |
|---|---|---|
| Latency | 30% | Lower latency = higher score |
| Success Rate | 40% | Higher success rate = higher score |
| Health | 30% | Healthy = 1.0, degraded = 0.5, unhealthy = 0 |

### Configuration

```json
{
  "routing": {
    "adaptive": {
      "enabled": true,
      "latencyWeight": 0.3,
      "successRateWeight": 0.4,
      "healthWeight": 0.3,
      "windowMs": 300000
    }
  }
}
```

| Field | Type | Default | Description |
|---|---|---|---|
| `enabled` | `boolean` | `true` | Enable adaptive scoring |
| `latencyWeight` | `number` | `0.3` | Weight for latency in composite score (0-1) |
| `successRateWeight` | `number` | `0.4` | Weight for success rate (0-1) |
| `healthWeight` | `number` | `0.3` | Weight for health status (0-1) |
| `windowMs` | `number` | `300000` | Rolling window for metrics (5 minutes) |

### Adaptive Score

```typescript
interface AdaptiveScore {
  providerId: string;
  latencyScore: number;      // 0-1, higher is better
  successRateScore: number;  // 0-1, higher is better
  healthScore: number;       // 0-1, 1 = healthy
  compositeScore: number;    // Weighted sum
}
```

---

## Project Affinity

Pin specific projects or workspaces to accounts, providers, or model aliases.

```json
{
  "affinity": {
    "enterprise-project": {
      "workspacePattern": "enterprise/**",
      "providerId": "anthropic",
      "accountId": "anthropic-enterprise-1",
      "modelAlias": "claude-opus"
    },
    "cost-optimized": {
      "workspacePattern": "cost-opt/**",
      "providerId": "deepseek"
    }
  }
}
```

### Resolution

1. Extract the workspace/project path from the request context
2. Match against affinity rules by `workspacePattern` (glob matching)
3. First match wins
4. Apply the matched rule's `accountId`, `providerId`, or `modelAlias`

### Affinity Rule Fields

| Field | Type | Description |
|---|---|---|
| `workspacePattern` | `string` | Glob pattern to match workspace paths |
| `accountId` | `string?` | Force a specific account |
| `providerId` | `string?` | Prefer a specific provider |
| `modelAlias` | `string?` | Force a model alias |

---

## API Endpoints for Routing Visibility

| Endpoint | Description |
|---|---|
| `GET /routes` | View current routing configuration |
| `GET /accounts` | List all accounts with their status |
| `GET /providers` | List all providers |
| `GET /metrics` | Request routing metrics |

```bash
# View routes
curl http://localhost:8787/routes

# View accounts
curl http://localhost:8787/accounts

# View provider health
curl http://localhost:8787/providers
```

---

## Next Steps

- [Configuration Reference](./configuration.md) -- All config options
- [Providers](./providers.md) -- Per-provider setup
- [Security Guide](./security.md) -- Auth and rate limiting
- [Observability](./observability.md) -- Monitoring routing decisions
