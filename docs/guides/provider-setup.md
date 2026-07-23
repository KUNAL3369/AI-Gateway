# Provider Setup Guide

> Configure LLM providers (OpenAI, Anthropic, Google, Cohere, and more) for AIGateway.

---

## Overview

AIGateway acts as a unified proxy for multiple LLM providers. Each provider is configured with credentials, enabled/disabled status, and optional model overrides.

## Supported Providers

| Provider | Type | Models | Auth Method |
|----------|------|--------|-------------|
| OpenAI | `openai` | GPT-4, GPT-4 Turbo, GPT-3.5, o1 | API Key |
| Anthropic | `anthropic` | Claude Opus, Sonnet, Haiku | API Key |
| Google | `google` | Gemini 2.0, Gemini 1.5 | API Key |
| Cohere | `cohere` | Command R, Embed | API Key |
| Mistral | `mistral` | Mistral Large, Medium | API Key |
| Custom | `custom` | Any | Bearer Token |

## Configuration

### config.yaml

```yaml
providers:
  openai:
    type: openai
    enabled: true
    apiKey: ${OPENAI_API_KEY}
    baseUrl: https://api.openai.com/v1  # Optional override
    models:                                # Optional model whitelist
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

### Environment Variables

Store API keys securely in environment variables:

```bash
# Linux/macOS
export OPENAI_API_KEY="sk-proj-abc123..."
export ANTHROPIC_API_KEY="sk-ant-abc123..."
export GOOGLE_API_KEY="AIzaSy..."

# Windows PowerShell
$env:OPENAI_API_KEY = "sk-proj-abc123..."
```

Reference them in config with `${VAR_NAME}` syntax.

### CLI Configuration

```bash
# List all providers
npx aigateway providers list

# Get provider details
npx aigateway providers get openai

# Enable/disable providers
npx aigateway providers enable anthropic
npx aigateway providers disable openai
```

## Account Management

Providers need accounts (credentials) to route requests:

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

### CLI Account Management

```bash
# List accounts
npx aigateway accounts list

# Get account details
npx aigateway accounts get acct-openai-1
```

## Custom Providers

For OpenAI-compatible APIs (Azure, local models, etc.):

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

## Provider Health Monitoring

AIGateway monitors provider health automatically:

```bash
# Check detailed health
curl http://localhost:8787/api/health

# Response shows per-subsystem status:
{
  "subsystems": [
    {
      "name": "Provider Registry",
      "status": "healthy",
      "message": "2 provider(s) registered (openai, anthropic)"
    }
  ]
}
```

### Dashboard Health

```bash
# Dashboard API shows provider health
curl http://localhost:8787/api/providers

# Response:
{
  "providers": [
    {
      "id": "openai",
      "type": "openai",
      "enabled": true,
      "healthy": true,
      "accountCount": 2
    }
  ]
}
```

## Routing Strategies

Configure how requests are distributed across providers:

```yaml
routing:
  strategy: round-robin     # round-robin | least-latency | cost-optimized | random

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
```

### Routing Strategies

| Strategy | Description |
|----------|-------------|
| `round-robin` | Equal distribution across providers |
| `least-latency` | Route to provider with lowest recent latency |
| `cost-optimized` | Route to cheapest provider meeting quality threshold |
| `random` | Random selection from available providers |

## Reliability

### Automatic Failover

AIGateway automatically fails over to the next provider if one fails:

```
Request → OpenAI (fail) → Anthropic (success) → Response
```

### Retry Logic

Configure retry behavior:

```yaml
routing:
  retry:
    maxAttempts: 3
    backoffMs: 1000
    backoffMultiplier: 2.0
```

### Circuit Breaker

Providers are automatically disabled after consecutive failures:

```yaml
routing:
  circuitBreaker:
    failureThreshold: 5
    resetTimeoutMs: 30000
```

## Monitoring

### Metrics

View provider metrics:

```bash
# Prometheus metrics
curl http://localhost:8787/metrics

# Dashboard summary
curl http://localhost:8787/api/metrics/summary
```

### Audit Log

Track all provider requests:

```bash
# CLI
npx aigateway audit --limit 10

# API
curl http://localhost:8787/api/audit
```

## Next Steps

- **[Authentication Guide](./authentication.md)** — Secure your gateway
- **[Streaming Guide](./streaming.md)** — SSE streaming deep dive
- **[Configuration Guide](./configuration.md)** — Full configuration reference
- **[API Reference](../api-reference.md)** — Complete API documentation
