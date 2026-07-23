# Multi-Tenancy Guide

> Isolate tenants with separate providers, rate limits, and routing policies.

---

## Overview

AIGateway supports multi-tenancy through its plugin system. Each tenant can have:

- **Isolated providers** — Tenant-specific LLM credentials
- **Custom rate limits** — Per-tenant request quotas
- **Routing policies** — Tenant-specific routing strategies
- **Usage tracking** — Per-tenant metrics and billing

## Tenant Configuration

### config.yaml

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

### CLI Management

```bash
# List tenants
npx aigateway tenants list

# Get tenant details
npx aigateway tenants get tenant-acme
```

### API Management

```bash
# List tenants
curl http://localhost:8787/tenants

# Get tenant details
curl http://localhost:8787/tenants/tenant-acme
```

**Response:**

```json
{
  "id": "tenant-acme",
  "name": "Acme Corp",
  "enabled": true,
  "providers": ["openai", "anthropic"],
  "rateLimit": {
    "maxRequestsPerMinute": 120,
    "burstSize": 20
  }
}
```

## Tenant-Aware Routing

### Request Header

Include the tenant ID in the `X-Tenant-ID` header:

```bash
curl -X POST http://localhost:8787/v1/chat/completions \
  -H "Authorization: Bearer ag_live_abc123..." \
  -H "X-Tenant-ID: tenant-acme" \
  -H "Content-Type: application/json" \
  -d '{"model": "gpt-4", "messages": [{"role": "user", "content": "Hello"}]}'
```

### SDK Usage

#### TypeScript

```typescript
const response = await client.chat.complete({
  model: 'gpt-4',
  messages: [{ role: 'user', content: 'Hello' }],
}, {
  headers: { 'X-Tenant-ID': 'tenant-acme' }
});
```

#### Python

```python
response = client.complete(
    model='gpt-4',
    messages=[{'role': 'user', 'content': 'Hello'}],
    headers={'X-Tenant-ID': 'tenant-acme'}
)
```

## Per-Tenant Rate Limiting

Each tenant has independent rate limits:

```yaml
tenants:
  - id: tenant-acme
    rateLimit:
      maxRequestsPerMinute: 120
      burstSize: 20

  - id: tenant-beta
    rateLimit:
      maxRequestsPerMinute: 60
      burstSize: 10
```

Rate limit headers include the tenant ID:

```
X-Tenant-ID: tenant-acme
X-RateLimit-Limit: 120
X-RateLimit-Remaining: 115
X-RateLimit-Reset: 1690000060
```

## Per-Tenant Provider Isolation

Tenants can use different providers:

```yaml
tenants:
  - id: tenant-enterprise
    providers:
      - azure-openai      # Enterprise Azure account
      - anthropic         # Direct Anthropic account

  - id: tenant-startup
    providers:
      - openai            # Shared OpenAI account
```

## Usage Tracking

### Per-Tenant Metrics

```bash
# Get metrics summary
curl http://localhost:8787/api/metrics/summary

# Response includes per-tenant breakdown:
{
  "tenants": {
    "tenant-acme": {
      "requests": 1246,
      "tokens": 124600,
      "cost": 12.46
    },
    "tenant-beta": {
      "requests": 342,
      "tokens": 34200,
      "cost": 3.42
    }
  }
}
```

### Audit Log

All tenant requests are logged:

```bash
curl http://localhost:8787/api/audit

# Response:
{
  "entries": [
    {
      "timestamp": "2026-07-20T12:00:00.000Z",
      "type": "auth",
      "actor": "key-abc123",
      "tenant": "tenant-acme",
      "action": "request",
      "resource": "/v1/chat/completions",
      "result": "success"
    }
  ]
}
```

## Tenant Isolation

### Provider Credentials

Each tenant uses its own provider credentials:

```yaml
providers:
  openai-acme:
    type: openai
    apiKey: ${OPENAI_API_KEY_ACME}

  openai-beta:
    type: openai
    apiKey: ${OPENAI_API_KEY_BETA}

tenants:
  - id: tenant-acme
    providers: [openai-acme]

  - id: tenant-beta
    providers: [openai-beta]
```

### Data Isolation

- Request logs are isolated per tenant
- Metrics are aggregated separately
- Audit entries include tenant context
- Rate limits are enforced independently

## Billing Integration

### Usage-Based Billing

```yaml
billing:
  enabled: true
  provider: stripe  # or custom

  plans:
    - id: plan-free
      tenants: [tenant-beta]
      limits:
        requestsPerMonth: 10000
        tokensPerMonth: 1000000

    - id: plan-pro
      tenants: [tenant-acme]
      limits:
        requestsPerMonth: 100000
        tokensPerMonth: 10000000
```

### Cost Tracking

```bash
# Get billing summary
curl http://localhost:8787/api/billing/summary

# Response:
{
  "tenants": {
    "tenant-acme": {
      "plan": "plan-pro",
      "requests": 12460,
      "tokens": 1246000,
      "cost": 124.60
    }
  }
}
```

## Best Practices

1. **Use meaningful tenant IDs** — `tenant-acme` not `tenant-1`
2. **Set appropriate rate limits** — Match tenant tier to limits
3. **Monitor usage** — Track per-tenant metrics for billing
4. **Rotate credentials** — Use tenant-specific API keys
5. **Enable audit logging** — Track all tenant activity
6. **Test isolation** — Verify tenants cannot access each other's data

## Next Steps

- **[Provider Setup Guide](./provider-setup.md)** — Configure providers
- **[Authentication Guide](./authentication.md)** — Secure your gateway
- **[Configuration Guide](./configuration.md)** — Full configuration reference
- **[API Reference](../api-reference.md)** — Complete API documentation
