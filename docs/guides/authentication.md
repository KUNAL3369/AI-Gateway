# Authentication Guide

> Secure your AIGateway instance with API keys, role-based access, and audit logging.

---

## Overview

AIGateway supports Bearer token authentication for all API routes. API keys are hashed before storage — raw keys are never persisted.

## API Key Authentication

### Creating API Keys

```bash
# CLI
npx aigateway api-keys create --name "production-key"

# API
curl -X POST http://localhost:8787/api/keys \
  -H "Content-Type: application/json" \
  -d '{"name": "production-key", "roles": ["developer"]}'
```

**Response:**

```json
{
  "id": "key-abc123",
  "key": "ag_live_abc123def456...",
  "name": "production-key",
  "message": "Store this key securely — it will not be shown again"
}
```

> **Warning:** The raw key is shown only once. Store it securely.

### Using API Keys

Include the key in the `Authorization` header:

```bash
curl -X POST http://localhost:8787/v1/chat/completions \
  -H "Authorization: Bearer ag_live_abc123def456..." \
  -H "Content-Type: application/json" \
  -d '{"model": "gpt-4", "messages": [{"role": "user", "content": "Hello"}]}'
```

### Listing API Keys

```bash
# CLI
npx aigateway api-keys list

# API
curl http://localhost:8787/api/keys
```

### Revoking API Keys

```bash
# CLI
npx aigateway api-keys revoke key-abc123

# API
curl -X DELETE http://localhost:8787/api/keys/key-abc123
```

## SDK Authentication

### TypeScript

```typescript
import { AIGatewayClient } from '@aigateway/sdk';

const client = new AIGatewayClient(
  'http://localhost:8787',
  'ag_live_abc123def456...'
);

// All requests include the API key automatically
const response = await client.chat.complete({
  model: 'gpt-4',
  messages: [{ role: 'user', content: 'Hello' }]
});
```

### Python

```python
from aigateway_client import AIGatewayClient

client = AIGatewayClient(
    base_url='http://localhost:8787',
    api_key='ag_live_abc123def456...'
)

response = client.complete(
    model='gpt-4',
    messages=[{'role': 'user', 'content': 'Hello'}]
)
```

### Go

```go
client := sdk.NewClient(
    "http://localhost:8787",
    "ag_live_abc123def456...",
)

resp, err := client.ChatCompletion(sdk.ChatRequest{
    Model: "gpt-4",
    Messages: []sdk.Message{
        {Role: "user", Content: "Hello"},
    },
})
```

### Java

```java
AIGatewayClient client = AIGatewayClient.builder()
    .baseUrl("http://localhost:8787")
    .apiKey("ag_live_abc123def456...")
    .build();
```

### .NET

```csharp
var client = new AIGatewayClient(
    "http://localhost:8787",
    "ag_live_abc123def456..."
);
```

## Role-Based Access Control

API keys can be assigned roles that control access to specific endpoints:

### Default Roles

| Role | Access |
|------|--------|
| `admin` | All endpoints including config management |
| `developer` | Chat completions, embeddings, model listing |
| `viewer` | Read-only access (models, health, metrics) |

### Creating Keys with Roles

```bash
# Admin key
curl -X POST http://localhost:8787/api/keys \
  -H "Content-Type: application/json" \
  -d '{"name": "admin-key", "roles": ["admin"]}'

# Developer key
curl -X POST http://localhost:8787/api/keys \
  -H "Content-Type: application/json" \
  -d '{"name": "dev-key", "roles": ["developer"]}'

# Viewer key
curl -X POST http://localhost:8787/api/keys \
  -H "Content-Type: application/json" \
  -d '{"name": "readonly-key", "roles": ["viewer"]}'
```

## Development Mode

In development mode (`NODE_ENV=development`), authentication is bypassed for all routes. This is useful for local development but **never** use in production.

```bash
# Start in development mode
NODE_ENV=development npm start
```

## Audit Logging

All authenticated requests are logged in the audit trail:

```bash
# View recent audit entries
npx aigateway audit --limit 20

# API
curl http://localhost:8787/api/audit
```

**Audit Entry Format:**

```json
{
  "timestamp": "2026-07-20T12:00:00.000Z",
  "type": "auth",
  "actor": "key-abc123",
  "action": "request",
  "resource": "/v1/chat/completions",
  "result": "success"
}
```

## Rate Limiting

API keys are rate-limited per the configured limits:

```yaml
plugins:
  rate-limiter:
    enabled: true
    maxRequestsPerMinute: 60
    burstSize: 10
```

Rate limit headers are included in responses:

```
X-RateLimit-Limit: 60
X-RateLimit-Remaining: 45
X-RateLimit-Reset: 1690000060
```

## Security Best Practices

1. **Rotate keys regularly** — Use `DELETE` + `POST` to rotate
2. **Use least privilege** — Assign `viewer` role for read-only access
3. **Store keys securely** — Use environment variables or secret managers
4. **Monitor audit logs** — Check for unusual access patterns
5. **Enable rate limiting** — Prevent abuse with per-key limits
6. **Use HTTPS in production** — Never send API keys over plain HTTP

## Next Steps

- **[Configuration Guide](./configuration.md)** — Full configuration reference
- **[API Reference](../api-reference.md)** — Complete API documentation
- **[Security Guide](../security.md)** — Security hardening checklist
