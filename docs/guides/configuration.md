# Configuration Guide

> Complete reference for AIGateway configuration options.

---

## Overview

AIGateway is configured via `config.yaml` (or `config.json`) in the project root. Environment variables can be referenced with `${VAR_NAME}` syntax.

## Configuration File

### Location

```
aigateway/
├── config.yaml          # Primary config file
├── config.json          # Alternative JSON format
└── .env                 # Environment variables
```

### Loading Order

1. `config.yaml` (or `config.json`)
2. Environment variables override file values
3. CLI flags override environment variables

## Server Configuration

```yaml
server:
  port: 8787                    # HTTP port (env: AIGATEWAY_PORT)
  host: "0.0.0.0"              # Bind address (env: AIGATEWAY_HOST)
  requestTimeoutMs: 30000      # Per-request timeout
  maxRequestBodyBytes: 1048576 # 1MB max request body
```

### CLI Overrides

```bash
# Custom port
AIGATEWAY_PORT=9090 npm start

# Custom host
AIGATEWAY_HOST=127.0.0.1 npm start
```

## Provider Configuration

```yaml
providers:
  openai:
    type: openai
    enabled: true
    apiKey: ${OPENAI_API_KEY}
    baseUrl: https://api.openai.com/v1  # Optional override
    models:                              # Optional model whitelist
      - gpt-4
      - gpt-4-turbo
      - gpt-3.5-turbo

  anthropic:
    type: anthropic
    enabled: true
    apiKey: ${ANTHROPIC_API_KEY}
    models:
      - claude-sonnet-5-20250514
      - claude-opus-4-20250514

  google:
    type: google
    enabled: true
    apiKey: ${GOOGLE_API_KEY}
    models:
      - gemini-2.0-flash
      - gemini-1.5-pro
```

### Provider Types

| Type | Description | Auth Method |
|------|-------------|-------------|
| `openai` | OpenAI API | API Key |
| `anthropic` | Anthropic API | API Key |
| `google` | Google AI | API Key |
| `cohere` | Cohere API | API Key |
| `mistral` | Mistral API | API Key |
| `custom` | OpenAI-compatible | Bearer Token |

### Custom Providers

```yaml
providers:
  azure-openai:
    type: custom
    enabled: true
    baseUrl: https://your-resource.openai.azure.com/openai/deployments/gpt-4
    apiKey: ${AZURE_API_KEY}
    headers:
      api-key: ${AZURE_API_KEY}

  local-llama:
    type: custom
    enabled: true
    baseUrl: http://localhost:11434/v1
    apiKey: "not-needed"
    models:
      - llama-3
      - mistral
```

## Account Configuration

```yaml
accounts:
  - id: acct-openai-1
    providerId: openai
    enabled: true
    status: active

  - id: acct-openai-2
    providerId: openai
    enabled: true
    status: active

  - id: acct-anthropic-1
    providerId: anthropic
    enabled: true
    status: active
```

## Routing Configuration

```yaml
routing:
  strategy: round-robin  # round-robin | least-latency | cost-optimized | random

  # Multi-dimensional routing (PR-025)
  dimensions:
    - name: latency
      weight: 0.4
    - name: cost
      weight: 0.3
    - name: availability
      weight: 0.2
    - name: quality
      weight: 0.1

  retry:
    maxAttempts: 3
    backoffMs: 1000
    backoffMultiplier: 2.0

  circuitBreaker:
    failureThreshold: 5
    resetTimeoutMs: 30000
```

### Routing Strategies

| Strategy | Description |
|----------|-------------|
| `round-robin` | Equal distribution across providers |
| `least-latency` | Route to provider with lowest recent latency |
| `cost-optimized` | Route to cheapest provider meeting quality threshold |
| `random` | Random selection from available providers |

## Cache Configuration

```yaml
cache:
  enabled: true
  maxSize: 1000           # Max cache entries
  ttlMs: 300000           # 5 minute TTL
  strategy: lru           # lru | fifo
```

## Plugin Configuration

```yaml
plugins:
  rate-limiter:
    enabled: true
    maxRequestsPerMinute: 60
    burstSize: 10

  auth:
    enabled: true
    requireApiKey: true

  logging:
    enabled: true
    level: info           # debug | info | warn | error
    format: json          # json | text
```

## Streaming Configuration

```yaml
streaming:
  enabled: true
  timeoutMs: 60000        # 60 second stream timeout
  keepaliveIntervalMs: 15000  # 15 second keepalive
```

## Connection Pool Configuration

```yaml
pool:
  maxConnections: 128
  keepAliveTimeoutMs: 30000
  keepAliveMaxTimeoutMs: 60000
  connectTimeoutMs: 5000
  pipelining: 1           # No pipelining for streaming
```

## Compression Configuration

```yaml
compression:
  enabled: false          # Opt-in (never for SSE)
  thresholdBytes: 1024    # Min response size to compress
  algorithms:
    - gzip
    - br
  gzipLevel: 6
  brotliLevel: 4
```

## Multi-Tenancy Configuration

```yaml
tenants:
  - id: tenant-acme
    name: "Acme Corp"
    enabled: true
    providers:
      - openai
      - anthropic
    rateLimit:
      maxRequestsPerMinute: 120
      burstSize: 20

  - id: tenant-beta
    name: "Beta Inc"
    enabled: true
    providers:
      - openai
    rateLimit:
      maxRequestsPerMinute: 60
      burstSize: 10
```

## Security Configuration

```yaml
security:
  cors:
    enabled: true
    origins:
      - "http://localhost:3000"
      - "https://dashboard.aigateway.io"
    methods:
      - GET
      - POST
      - PUT
      - DELETE
    headers:
      - Authorization
      - Content-Type
      - X-Tenant-ID

  helmet:
    enabled: true
    contentSecurityPolicy: true
    crossOriginEmbedderPolicy: false
```

## Monitoring Configuration

```yaml
monitoring:
  metrics:
    enabled: true
    port: 9090             # Prometheus metrics port
    path: /metrics

  tracing:
    enabled: true
    exporter: otlp        # otlp | jaeger | zipkin
    endpoint: http://localhost:4318

  logging:
    enabled: true
    level: info
    format: json
    destination: stdout   # stdout | file
    filePath: ./logs/gateway.log
```

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `AIGATEWAY_PORT` | `8787` | HTTP port |
| `AIGATEWAY_HOST` | `0.0.0.0` | Bind address |
| `NODE_ENV` | `development` | Environment mode |
| `OPENAI_API_KEY` | - | OpenAI API key |
| `ANTHROPIC_API_KEY` | - | Anthropic API key |
| `GOOGLE_API_KEY` | - | Google AI API key |
| `AIGATEWAY_METRICS_ENABLED` | `true` | Enable metrics |
| `AIGATEWAY_LOG_LEVEL` | `info` | Log level |

## CLI Configuration

```bash
# View current config
npx aigateway config get

# Export config
npx aigateway config export > config-backup.yaml

# Import config
npx aigateway config import config-backup.yaml

# Set specific value
npx aigateway config set server.port 9090

# Validate config
npx aigateway validate-config
```

## Configuration Reload

Apply configuration changes without restarting:

```bash
# Via CLI
npx aigateway reload

# Via API
curl -X POST http://localhost:8787/reload
```

## Example: Full Configuration

```yaml
# AIGateway Configuration
server:
  port: 8787
  host: "0.0.0.0"
  requestTimeoutMs: 30000

providers:
  openai:
    type: openai
    enabled: true
    apiKey: ${OPENAI_API_KEY}
    models:
      - gpt-4
      - gpt-4-turbo

  anthropic:
    type: anthropic
    enabled: true
    apiKey: ${ANTHROPIC_API_KEY}
    models:
      - claude-sonnet-5-20250514

accounts:
  - id: acct-openai-1
    providerId: openai
    enabled: true
    status: active

routing:
  strategy: round-robin
  retry:
    maxAttempts: 3
    backoffMs: 1000

cache:
  enabled: true
  maxSize: 1000
  ttlMs: 300000

plugins:
  rate-limiter:
    enabled: true
    maxRequestsPerMinute: 60

security:
  cors:
    enabled: true
    origins:
      - "http://localhost:3000"

monitoring:
  metrics:
    enabled: true
```

## Next Steps

- **[Provider Setup Guide](./provider-setup.md)** — Configure LLM providers
- **[Authentication Guide](./authentication.md)** — Secure your gateway
- **[Multi-Tenancy Guide](./multi-tenancy.md)** — Tenant isolation
- **[API Reference](../api-reference.md)** — Complete API documentation
