# Configuration Reference

AIGateway is configured via a single JSON file. The default path is `gateway.config.json` in the working directory.

## Top-Level Fields

```json
{
  "server": { },
  "providers": { },
  "accounts": [ ],
  "aliases": { },
  "affinity": { },
  "circuitBreaker": { },
  "retry": { }
}
```

| Field | Type | Required | Description |
|---|---|---|---|
| `server` | `ServerConfig` | Yes | HTTP server settings |
| `providers` | `Record<string, ProviderConfig>` | Yes | Provider definitions |
| `accounts` | `ProviderAccount[]` | Yes | API key accounts for each provider |
| `aliases` | `Record<string, ModelAlias>` | No | Model name aliases and route preferences |
| `affinity` | `Record<string, ProjectAffinityRule>` | No | Project-based routing affinity |
| `circuitBreaker` | `CircuitBreakerConfig` | No | Circuit breaker settings |
| `retry` | `RetryConfig` | No | Retry engine settings |

---

## Server Configuration

Controls the HTTP server that accepts incoming requests.

```json
{
  "server": {
    "host": "127.0.0.1",
    "port": 8787
  }
}
```

| Field | Type | Default | Description |
|---|---|---|---|
| `host` | `string` | `"127.0.0.1"` | Bind address. Use `"0.0.0.0"` for all interfaces. |
| `port` | `number` | `8787` | Port to listen on (1-65535). |

---

## Provider Configuration

Each key under `providers` is a provider ID (e.g., `"openai"`, `"anthropic"`). The ID is used in account definitions and routing.

```json
{
  "providers": {
    "openai": {
      "type": "openai",
      "enabled": true
    },
    "anthropic": {
      "type": "anthropic",
      "enabled": true
    },
    "local": {
      "type": "generic-openai",
      "baseUrl": "http://localhost:11434/v1",
      "enabled": true
    }
  }
}
```

| Field | Type | Required | Description |
|---|---|---|---|
| `type` | `string` | Yes | Provider adapter type (see [Providers](./providers.md)). |
| `baseUrl` | `string` | No | Override the provider's default base URL. |
| `enabled` | `boolean` | Yes | Whether this provider is active. |

### Supported Provider Types

| Type | Description |
|---|---|
| `openai` | OpenAI API |
| `anthropic` | Anthropic Messages API |
| `google` | Google Gemini API |
| `openrouter` | OpenRouter aggregation |
| `deepseek` | DeepSeek (generic OpenAI-compatible) |
| `mistral` | Mistral AI (generic OpenAI-compatible) |
| `generic-openai` | Any OpenAI-compatible endpoint |

See [Provider Setup](./providers.md) for detailed per-provider configuration.

---

## Account Configuration

Accounts represent individual API key holders. The scheduler selects accounts based on the configured strategy.

```json
{
  "accounts": [
    {
      "id": "openai-1",
      "providerId": "openai",
      "label": "Primary OpenAI",
      "apiKeyRef": "${OPENAI_API_KEY}",
      "priority": 1,
      "weight": 1,
      "enabled": true,
      "status": "ACTIVE"
    }
  ]
}
```

| Field | Type | Required | Description |
|---|---|---|---|
| `id` | `string` | Yes | Unique account identifier. |
| `providerId` | `string` | Yes | Must match a key in `providers`. |
| `label` | `string` | Yes | Human-readable name for logs. |
| `apiKeyRef` | `string` | Yes | API key or `${ENV_VAR}` reference. |
| `priority` | `number` | Yes | Lower number = higher priority. |
| `weight` | `number` | Yes | Weight for weighted scheduling. |
| `enabled` | `boolean` | Yes | Whether this account accepts traffic. |
| `status` | `string` | Yes | Current status (managed at runtime). |

### Account Status Values

| Status | Meaning |
|---|---|
| `ACTIVE` | Healthy and accepting traffic |
| `DEGRADED` | Partially unhealthy |
| `HALF_OPEN` | Circuit breaker testing recovery |
| `RATE_LIMITED` | Currently rate-limited |
| `QUOTA_EXHAUSTED` | Usage quota exceeded |
| `CIRCUIT_OPEN` | Circuit breaker tripped |
| `COOLDOWN` | In cooldown period |
| `DISABLED` | Manually disabled |
| `INVALID_CREDENTIALS` | API key is invalid |
| `UNKNOWN` | Status not determined |

---

## Model Aliases

Map friendly names to specific provider + model combinations. When a request arrives for an alias, it is resolved to the first route entry.

```json
{
  "aliases": {
    "gpt-4": {
      "name": "gpt-4",
      "routes": [
        {
          "providerId": "openai",
          "model": "gpt-4-turbo"
        }
      ]
    },
    "claude": {
      "name": "claude",
      "routes": [
        {
          "providerId": "anthropic",
          "model": "claude-sonnet-5-20250601"
        }
      ]
    },
    "fast": {
      "name": "fast",
      "routes": [
        {
          "providerId": "openai",
          "model": "gpt-4o-mini"
        },
        {
          "providerId": "anthropic",
          "model": "claude-haiku-4-5-20251001"
        }
      ]
    }
  }
}
```

| Field | Type | Description |
|---|---|---|
| `name` | `string` | The alias name clients will use. |
| `routes` | `ModelRoutePreference[]` | Ordered list of provider + model pairs. |

Each route entry:

| Field | Type | Description |
|---|---|---|
| `providerId` | `string` | Which provider to use. |
| `model` | `string` | The actual model ID to send. |
| `accountId` | `string?` | Optional: pin to a specific account. |

---

## Project Affinity

Bind projects or workspaces to specific accounts, providers, or model aliases.

```json
{
  "affinity": {
    "my-project": {
      "workspacePattern": "my-project/**",
      "providerId": "anthropic",
      "accountId": "anthropic-1",
      "modelAlias": "claude"
    }
  }
}
```

| Field | Type | Description |
|---|---|---|
| `workspacePattern` | `string` | Glob pattern to match workspace paths. |
| `accountId` | `string?` | Pin to a specific account. |
| `providerId` | `string?` | Prefer a specific provider. |
| `modelAlias` | `string?` | Force a model alias for this workspace. |

---

## Circuit Breaker Configuration

Protects accounts from receiving traffic after repeated failures.

```json
{
  "circuitBreaker": {
    "failureThreshold": 5,
    "successThreshold": 3,
    "cooldownDurationMs": 30000,
    "halfOpenMaxRequests": 2,
    "rollingWindowMs": 60000
  }
}
```

| Field | Type | Default | Description |
|---|---|---|---|
| `failureThreshold` | `number` | `5` | Consecutive failures to trip the circuit. |
| `successThreshold` | `number` | `3` | Consecutive successes in HALF_OPEN to close the circuit. |
| `cooldownDurationMs` | `number` | `30000` | How long to wait before trying HALF_OPEN. |
| `halfOpenMaxRequests` | `number` | `2` | Max concurrent requests in HALF_OPEN. |
| `rollingWindowMs` | `number` | `60000` | Window for counting failures. |

### Circuit Breaker States

```
        failures >= threshold
CLOSED ──────────────────────> OPEN
  ^                             │
  │  success >= threshold       │ cooldown expired
  │                             v
  └──── HALF_OPEN <─────────────┘
         any failure -> OPEN
```

---

## Retry Configuration

Controls automatic retry behavior for failed provider calls.

```json
{
  "retry": {
    "maxAttempts": 3,
    "initialDelayMs": 500,
    "maxDelayMs": 10000,
    "backoffStrategy": "exponential_jitter",
    "maxElapsedTimeMs": 30000
  }
}
```

| Field | Type | Default | Description |
|---|---|---|---|
| `maxAttempts` | `number` | `3` | Maximum number of attempts (including the first). |
| `initialDelayMs` | `number` | `500` | Delay before the first retry. |
| `maxDelayMs` | `number` | `10000` | Maximum delay between retries. |
| `backoffStrategy` | `string` | `"exponential_jitter"` | Backoff algorithm. |
| `maxElapsedTimeMs` | `number` | `30000` | Total time budget for all attempts. |

### Backoff Strategies

| Strategy | Description |
|---|---|
| `fixed` | Same delay every time |
| `linear` | Delay increases linearly: `attempt * initialDelay` |
| `exponential` | Delay doubles each time: `initialDelay * 2^(attempt-1)` |
| `exponential_jitter` | Exponential + random jitter to prevent thundering herd |

---

## Environment Variable Interpolation

Any string value in the config can reference an environment variable using `${VAR_NAME}` syntax:

```json
{
  "accounts": [
    {
      "apiKeyRef": "${OPENAI_API_KEY}"
    }
  ]
}
```

The variable is substituted at load time. If the variable is not defined, the config service throws an error.

**Supported patterns:**

- `${VAR_NAME}` -- simple substitution
- Nested objects and arrays are recursively processed

**Examples:**

```json
{
  "accounts": [
    {
      "apiKeyRef": "${OPENAI_API_KEY}",
      "label": "OpenAI - ${ENV_LABEL:-production}"
    }
  ],
  "server": {
    "host": "${GATEWAY_HOST:-127.0.0.1}",
    "port": "${GATEWAY_PORT:-8787}"
  }
}
```

---

## Config Hot Reload

AIGateway watches the config file for changes and automatically reloads:

- File changes are debounced (default: 100ms)
- Invalid configs are rejected; the previous config remains active
- You can also trigger a manual reload via `POST /reload` or the CLI

```bash
# Via CLI
aigateway config:reload

# Via API
curl -X POST http://localhost:8787/reload
```

---

## Full Example Configuration

```json
{
  "server": {
    "host": "127.0.0.1",
    "port": 8787
  },
  "providers": {
    "openai": {
      "type": "openai",
      "enabled": true
    },
    "anthropic": {
      "type": "anthropic",
      "enabled": true
    },
    "google": {
      "type": "google",
      "enabled": true
    },
    "openrouter": {
      "type": "openrouter",
      "enabled": true
    },
    "deepseek": {
      "type": "generic-openai",
      "baseUrl": "https://api.deepseek.com/v1",
      "enabled": true
    },
    "mistral": {
      "type": "generic-openai",
      "baseUrl": "https://api.mistral.ai/v1",
      "enabled": true
    },
    "local": {
      "type": "generic-openai",
      "baseUrl": "http://localhost:11434/v1",
      "enabled": true
    }
  },
  "accounts": [
    {
      "id": "openai-1",
      "providerId": "openai",
      "label": "Primary OpenAI",
      "apiKeyRef": "${OPENAI_API_KEY}",
      "priority": 1,
      "weight": 1,
      "enabled": true,
      "status": "ACTIVE"
    },
    {
      "id": "anthropic-1",
      "providerId": "anthropic",
      "label": "Primary Anthropic",
      "apiKeyRef": "${ANTHROPIC_API_KEY}",
      "priority": 1,
      "weight": 1,
      "enabled": true,
      "status": "ACTIVE"
    },
    {
      "id": "google-1",
      "providerId": "google",
      "label": "Primary Google",
      "apiKeyRef": "${GOOGLE_API_KEY}",
      "priority": 1,
      "weight": 1,
      "enabled": true,
      "status": "ACTIVE"
    }
  ],
  "aliases": {
    "gpt-4": {
      "name": "gpt-4",
      "routes": [
        { "providerId": "openai", "model": "gpt-4-turbo" }
      ]
    },
    "claude": {
      "name": "claude",
      "routes": [
        { "providerId": "anthropic", "model": "claude-sonnet-5-20250601" }
      ]
    },
    "gemini": {
      "name": "gemini",
      "routes": [
        { "providerId": "google", "model": "gemini-2.0-flash" }
      ]
    }
  },
  "affinity": {
    "my-project": {
      "workspacePattern": "my-project/**",
      "providerId": "anthropic",
      "accountId": "anthropic-1"
    }
  },
  "circuitBreaker": {
    "failureThreshold": 5,
    "successThreshold": 3,
    "cooldownDurationMs": 30000,
    "halfOpenMaxRequests": 2,
    "rollingWindowMs": 60000
  },
  "retry": {
    "maxAttempts": 3,
    "initialDelayMs": 500,
    "maxDelayMs": 10000,
    "backoffStrategy": "exponential_jitter",
    "maxElapsedTimeMs": 30000
  }
}
```

---

## CLI Commands

AIGateway includes a CLI for management:

| Command | Description |
|---|---|
| `start` | Start the gateway server |
| `stop` | Stop the gateway |
| `status` | Show gateway status |
| `logs` | View gateway logs |
| `doctor` | Diagnose configuration issues |
| `account:add` | Add an account |
| `account:list` | List accounts |
| `account:remove` | Remove an account |
| `account:enable` | Enable an account |
| `account:disable` | Disable an account |
| `account:test` | Test an account's credentials |
| `provider:list` | List configured providers |
| `provider:test` | Test a provider connection |
| `models:list` | List available models |
| `config:validate` | Validate the config file |
| `config:reload` | Reload the config file |

```bash
# Start the gateway
node apps/gateway/dist/main.js start --config gateway.config.json

# Validate config
node apps/gateway/dist/main.js config:validate --config gateway.config.json

# Test a provider
node apps/gateway/dist/main.js provider:test openai --config gateway.config.json

# List models
node apps/gateway/dist/main.js models:list --config gateway.config.json
```

---

## Next Steps

- [Provider Setup](./providers.md) -- Detailed per-provider configuration
- [Routing Guide](./routing.md) -- Fallback chains, load balancing, adaptive routing
- [Security Guide](./security.md) -- Authentication, authorization, rate limits
- [Deployment Guide](./deployment.md) -- Docker, Kubernetes, production setup
