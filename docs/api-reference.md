# AIGateway API Reference

> Complete reference for the AIGateway HTTP API — an OpenAI-compatible proxy for LLM providers with management, monitoring, and plugin capabilities.

---

## Table of Contents

- [Base URL](#base-url)
- [Authentication](#authentication)
- [Error Responses](#error-responses)
- [Rate Limiting](#rate-limiting)
- [Public API Routes](#public-api-routes)
  - [GET /v1/models](#get-v1models)
  - [POST /v1/chat/completions](#post-v1chatcompletions)
  - [POST /v1/embeddings](#post-v1embeddings)
  - [POST /v1/responses](#post-v1responses)
  - [GET /openapi.json](#get-openapijson)
- [Local / Admin Routes](#local--admin-routes)
  - [GET /health](#get-health)
  - [GET /ready](#get-ready)
  - [GET /version](#get-version)
  - [GET /status](#get-status)
  - [GET /metrics](#get-metrics)
- [Dashboard Management Routes](#dashboard-management-routes)
  - [GET /api/providers](#get-apiproviders)
  - [GET /api/accounts](#get-apiaccounts)
  - [GET /api/config](#get-apiconfig)
  - [PUT /api/config](#put-apiconfig)
  - [GET /api/metrics/summary](#get-apimetricssummary)
  - [GET /api/audit](#get-apiaudit)
  - [GET /api/keys](#get-apikeys)
  - [POST /api/keys](#post-apikeys)
  - [DELETE /api/keys/:id](#delete-apikeysid)
  - [GET /api/health](#get-apihealth)
  - [GET /api/events/stream](#get-apieventsstream)
- [Plugin Routes](#plugin-routes)
  - [GET /plugins](#get-plugins)
  - [GET /plugins/:id](#get-pluginsid)
  - [POST /plugins/:id/reload](#post-pluginsidreload)
  - [DELETE /plugins/:id](#delete-pluginsid)
- [SDKs](#sdks)

---

## Base URL

```
http://localhost:8787
```

Override via `AIGATEWAY_PORT` environment variable or `--port` CLI flag.

## Authentication

All API routes (except `/health`, `/ready`) accept an optional Bearer token:

```
Authorization: Bearer <api-key>
```

API keys are managed via `POST /api/keys` and `DELETE /api/keys/:id`. In development mode (`NODE_ENV=development`), authentication is bypassed.

## Error Responses

All errors follow a consistent envelope:

```json
{
  "error": {
    "message": "Human-readable description",
    "code": "MACHINE_READABLE_CODE"
  }
}
```

Common error codes:

| Code | HTTP Status | Description |
|------|-------------|-------------|
| `INVALID_BODY` | 400 | Request body is not a valid JSON object |
| `INVALID_CONFIG` | 400 | Configuration is missing required keys |
| `NOT_FOUND` | 404 | Resource does not exist |
| `UPSTREAM_ERROR` | 502 | Provider returned an error |
| `RATE_LIMITED` | 429 | Rate limit exceeded |
| `UNAUTHORIZED` | 401 | Missing or invalid API key |

## Rate Limiting

Rate limiting is enforced per API key via the rate limit plugin. Default limits:

- **60 requests per minute** per API key
- Burst allowance: 10 concurrent requests

Rate limit headers are included in responses:

```
X-RateLimit-Limit: 60
X-RateLimit-Remaining: 45
X-RateLimit-Reset: 1690000060
```

---

## Public API Routes

OpenAI-compatible endpoints for chat completions, embeddings, and model listing.

### GET /v1/models

List all available models across configured providers.

**Authentication:** Optional

**Response:** `200 OK`

```json
{
  "object": "list",
  "data": [
    { "id": "gpt-4", "object": "model", "created": 1686935002, "owned_by": "openai" },
    { "id": "claude-sonnet-5", "object": "model", "created": 1686935002, "owned_by": "anthropic" },
    { "id": "gemini-2.0-flash", "object": "model", "created": 1686935002, "owned_by": "google" }
  ]
}
```

---

### POST /v1/chat/completions

Create a chat completion. Supports both streaming and non-streaming modes.

**Authentication:** Required

**Request Body:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `model` | string | Yes | Model identifier (e.g. `gpt-4`, `claude-sonnet-5`) |
| `messages` | array | Yes | Array of `{ role: string, content: string }` |
| `stream` | boolean | No | Enable SSE streaming (default: `false`) |
| `max_tokens` | integer | No | Maximum tokens to generate |
| `temperature` | number | No | Sampling temperature (0.0–2.0) |
| `top_p` | number | No | Nucleus sampling parameter |
| `frequency_penalty` | number | No | Frequency penalty (-2.0 to 2.0) |
| `presence_penalty` | number | No | Presence penalty (-2.0 to 2.0) |

**Non-Streaming Response:** `200 OK`

```json
{
  "id": "chatcmpl-abc123",
  "object": "chat.completion",
  "created": 1690000000,
  "model": "gpt-4",
  "choices": [
    {
      "index": 0,
      "message": {
        "role": "assistant",
        "content": "Hello! How can I help you today?"
      },
      "finish_reason": "stop"
    }
  ],
  "usage": {
    "prompt_tokens": 12,
    "completion_tokens": 8,
    "total_tokens": 20
  }
}
```

**Streaming Response:** `200 OK` with `Content-Type: text/event-stream`

```
data: {"id":"chatcmpl-abc123","object":"chat.completion.chunk","created":1690000000,"model":"gpt-4","choices":[{"index":0,"delta":{"role":"assistant","content":""},"finish_reason":null}]}

data: {"id":"chatcmpl-abc123","object":"chat.completion.chunk","created":1690000000,"model":"gpt-4","choices":[{"index":0,"delta":{"content":"Hello"},"finish_reason":null}]}

data: {"id":"chatcmpl-abc123","object":"chat.completion.chunk","created":1690000000,"model":"gpt-4","choices":[{"index":0,"delta":{"content":"!"},"finish_reason":null}]}

data: {"id":"chatcmpl-abc123","object":"chat.completion.chunk","created":1690000000,"model":"gpt-4","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}

data: [DONE]
```

**Error Response:** `502 Bad Gateway`

```json
{
  "error": {
    "message": "Provider returned error: rate_limit_exceeded",
    "code": "UPSTREAM_ERROR"
  }
}
```

---

### POST /v1/embeddings

Create embeddings for input text.

**Authentication:** Required

**Request Body:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `model` | string | Yes | Embedding model (e.g. `text-embedding-3-small`) |
| `input` | string \| array | Yes | Text or array of texts to embed |

**Response:** `200 OK`

```json
{
  "object": "list",
  "data": [
    {
      "object": "embedding",
      "embedding": [0.0023064255, -0.009327292, 0.015798269],
      "index": 0
    }
  ],
  "model": "text-embedding-3-small",
  "usage": {
    "prompt_tokens": 8,
    "total_tokens": 8
  }
}
```

---

### POST /v1/responses

OpenAI Responses API compatible endpoint. Internally delegates to chat completion.

**Authentication:** Required

**Request Body:** Same as `/v1/chat/completions`

**Response:** `200 OK`

```json
{
  "id": "resp-abc123",
  "object": "response",
  "created": 1690000000,
  "model": "gpt-4",
  "output": "Hello! How can I help you today?"
}
```

---

### GET /openapi.json

Returns the OpenAPI 3.1.0 specification for the AIGateway API.

**Authentication:** Optional

**Response:** `200 OK` with `Content-Type: application/json`

Returns the full OpenAPI spec document.

---

## Local / Admin Routes

Internal health and status endpoints. No authentication required.

### GET /health

Basic health check.

**Response:** `200 OK`

```json
{
  "status": "ok",
  "timestamp": "2026-07-20T12:00:00.000Z"
}
```

---

### GET /ready

Readiness check — returns 200 when the gateway is ready to accept traffic.

**Response:** `200 OK`

```json
{
  "status": "ready",
  "timestamp": "2026-07-20T12:00:00.000Z"
}
```

---

### GET /version

Returns version and build information.

**Response:** `200 OK`

```json
{
  "version": "0.3.0",
  "node": "v20.15.0",
  "platform": "win32",
  "arch": "x64"
}
```

---

### GET /status

Server runtime status.

**Response:** `200 OK`

```json
{
  "status": "running",
  "version": "0.3.0",
  "uptime": 3600.5
}
```

---

### GET /metrics

Prometheus-format metrics endpoint.

**Response:** `200 OK` with `Content-Type: text/plain`

```
# HELP aigateway_requests_total Total number of requests
# TYPE aigateway_requests_total counter
aigateway_requests_total{provider="openai",status="success"} 1234
aigateway_requests_total{provider="openai",status="error"} 12

# HELP aigateway_request_duration_seconds Request latency histogram
# TYPE aigateway_request_duration_seconds histogram
aigateway_request_duration_seconds_bucket{provider="openai",le="0.1"} 1200
aigateway_request_duration_seconds_bucket{provider="openai",le="0.5"} 1230
aigateway_request_duration_seconds_bucket{provider="openai",le="1.0"} 1240
aigateway_request_duration_seconds_bucket{provider="openai",le="+Inf"} 1246
```

---

## Dashboard Management Routes

Power the dashboard frontend with live runtime state.

### GET /api/providers

List all configured providers with health status.

**Authentication:** Optional

**Response:** `200 OK`

```json
{
  "providers": [
    {
      "id": "openai",
      "type": "openai",
      "enabled": true,
      "healthy": true,
      "models": [],
      "accountCount": 2
    },
    {
      "id": "anthropic",
      "type": "anthropic",
      "enabled": true,
      "healthy": true,
      "models": [],
      "accountCount": 1
    }
  ]
}
```

---

### GET /api/accounts

List all configured accounts.

**Authentication:** Optional

**Response:** `200 OK`

```json
{
  "accounts": [
    {
      "id": "acct-openai-1",
      "provider": "openai",
      "enabled": true,
      "status": "active",
      "requestCount": 0,
      "errorCount": 0,
      "lastUsed": undefined
    }
  ]
}
```

---

### GET /api/config

Returns the full gateway configuration (may contain sensitive keys — use with caution).

**Authentication:** Optional

**Response:** `200 OK`

```json
{
  "server": { "port": 8787, "host": "0.0.0.0" },
  "providers": { "openai": { "type": "openai", "enabled": true } },
  "accounts": [],
  "routing": { "strategy": "round-robin" },
  "cache": { "enabled": true, "maxSize": 1000 },
  "plugins": {}
}
```

---

### PUT /api/config

Validate a configuration payload. Currently **read-only** — validates schema but does NOT apply changes.

**Authentication:** Optional

**Request Body:**

```json
{
  "server": { "port": 8787 },
  "providers": { "openai": { "type": "openai", "enabled": true } }
}
```

**Response:** `200 OK`

```json
{
  "ok": true,
  "applied": false,
  "message": "Configuration validated but not applied. PUT /api/config is currently read-only. Use config file + POST /reload to apply changes."
}
```

**Error Response:** `400 Bad Request`

```json
{
  "error": {
    "message": "Missing required key: providers",
    "code": "INVALID_CONFIG"
  }
}
```

---

### GET /api/metrics/summary

Live metrics summary from the event-driven ring buffer.

**Authentication:** Optional

**Response:** `200 OK`

```json
{
  "totalRequests": 1246,
  "successRate": 0.99,
  "averageLatencyMs": 245.3,
  "providerBreakdown": {
    "openai": { "requests": 800, "errors": 8, "avgLatencyMs": 220.1 },
    "anthropic": { "requests": 446, "errors": 4, "avgLatencyMs": 290.5 }
  },
  "cacheHitRate": 0.35
}
```

---

### GET /api/audit

Recent audit log entries.

**Authentication:** Optional

**Response:** `200 OK`

```json
{
  "entries": [
    {
      "timestamp": "2026-07-20T12:00:00.000Z",
      "type": "auth",
      "actor": "key-abc123",
      "action": "request",
      "resource": "/v1/chat/completions",
      "result": "success"
    }
  ]
}
```

---

### GET /api/keys

List all API keys (hashed values only — raw keys are never returned after creation).

**Authentication:** Optional

**Response:** `200 OK`

```json
{
  "keys": [
    {
      "id": "key-abc123",
      "name": "Production Key",
      "roles": ["developer"],
      "enabled": true,
      "createdAt": "2026-07-20T10:00:00.000Z",
      "lastUsedAt": "2026-07-20T12:00:00.000Z"
    }
  ]
}
```

---

### POST /api/keys

Create a new API key. The raw key is returned **only once** — store it securely.

**Authentication:** Optional

**Request Body:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `name` | string | No | Human-readable name (default: `Key <timestamp>`) |
| `roles` | string[] | No | Roles to assign (default: `["developer"]`) |

**Response:** `201 Created`

```json
{
  "id": "key-def456",
  "key": "ag_live_abc123def456...",
  "name": "Production Key",
  "message": "Store this key securely — it will not be shown again"
}
```

---

### DELETE /api/keys/:id

Delete (revoke) an API key.

**Authentication:** Optional

**Path Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `id` | string | API key identifier |

**Response:** `200 OK`

```json
{ "ok": true }
```

**Error Response:** `404 Not Found`

```json
{
  "error": {
    "message": "API key not found: key-abc123",
    "code": "NOT_FOUND"
  }
}
```

---

### GET /api/health

Detailed gateway subsystem health status including memory usage.

**Authentication:** Optional

**Response:** `200 OK`

```json
{
  "status": "ok",
  "version": "0.3.0",
  "uptime": 3600,
  "subsystems": [
    {
      "name": "Gateway Server",
      "status": "healthy",
      "message": "Fastify HTTP server is running",
      "uptime": 3600
    },
    {
      "name": "Provider Registry",
      "status": "healthy",
      "message": "2 provider(s) registered (openai, anthropic)"
    },
    {
      "name": "Event Bus",
      "status": "healthy",
      "message": "In-process event bus active"
    },
    {
      "name": "Metrics",
      "status": "healthy",
      "message": "OTel metrics collection enabled"
    },
    {
      "name": "Configuration",
      "status": "healthy",
      "message": "Loaded from config — 2 provider(s), 3 account(s)"
    }
  ],
  "memory": {
    "heapUsed": 45,
    "heapTotal": 68,
    "rss": 120
  }
}
```

---

### GET /api/events/stream

Server-Sent Events (SSE) stream of gateway and security events. Used by the dashboard for real-time updates.

**Authentication:** Optional

**Response:** `200 OK` with `Content-Type: text/event-stream`

```
data: {"type":"connected","timestamp":"2026-07-20T12:00:00.000Z","message":"SSE connection established"}

data: {"type":"gateway","eventName":"request.completed","timestamp":"2026-07-20T12:00:01.000Z","payload":{"model":"gpt-4","latencyMs":245}}

: keepalive 1690000060000
```

Events are sent as JSON in `data:` lines. A keepalive comment (`: keepalive ...`) is sent every 15 seconds to prevent proxy/browser timeouts.

---

## Plugin Routes

Manage installed plugins.

### GET /plugins

List all installed plugins.

**Authentication:** Optional

**Response:** `200 OK`

```json
{
  "plugins": [
    {
      "id": "rate-limiter",
      "name": "Rate Limiter",
      "type": "policy",
      "version": "1.0.0",
      "state": "active",
      "uptime": 3600,
      "lastError": null
    }
  ],
  "total": 1,
  "sdkVersion": "0.3.0"
}
```

---

### GET /plugins/:id

Get details for a specific plugin.

**Path Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `id` | string | Plugin identifier |

**Response:** `200 OK`

```json
{
  "id": "rate-limiter",
  "name": "Rate Limiter",
  "type": "policy",
  "version": "1.0.0",
  "state": "active",
  "uptime": 3600,
  "lastError": null,
  "config": {
    "maxRequestsPerMinute": 60,
    "burstSize": 10
  }
}
```

---

### POST /plugins/:id/reload

Hot-reload a plugin without restarting the gateway.

**Path Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `id` | string | Plugin identifier |

**Response:** `200 OK`

```json
{
  "ok": true,
  "message": "Plugin 'rate-limiter' reloaded successfully"
}
```

---

### DELETE /plugins/:id

Remove a plugin from the gateway.

**Path Parameters:**

| Parameter | Type | Description |
|-----------|------|-------------|
| `id` | string | Plugin identifier |

**Response:** `200 OK`

```json
{
  "ok": true,
  "message": "Plugin 'rate-limiter' removed"
}
```

---

## SDKs

First-party client SDKs are available for five languages:

| Language | Package | Installation |
|----------|---------|--------------|
| TypeScript | `@aigateway/sdk` | `npm install @aigateway/sdk` |
| Python | `aigateway-client` | `pip install aigateway-client` |
| Go | `github.com/aigateway/go-sdk` | `go get github.com/aigateway/go-sdk` |
| Java | `com.aigateway:sdk` | Maven/Gradle dependency |
| .NET | `AIGateway` | `dotnet add package AIGateway` |

### Quick Start (TypeScript)

```typescript
import { AIGatewayClient } from '@aigateway/sdk';

const client = new AIGatewayClient('http://localhost:8787', 'your-api-key');

// Non-streaming chat completion
const response = await client.chat.complete({
  model: 'gpt-4',
  messages: [{ role: 'user', content: 'Hello!' }]
});

console.log(response.choices[0].message.content);

// List providers
const providers = await client.providers.list();
console.log(providers);

// Get metrics
const metrics = await client.metrics.get();
console.log(metrics);
```

### Quick Start (Python)

```python
from aigateway_client import AIGatewayClient

client = AIGatewayClient(base_url='http://localhost:8787', api_key='your-api-key')

# Non-streaming chat completion
response = client.complete(
    model='gpt-4',
    messages=[{'role': 'user', 'content': 'Hello!'}]
)
print(response['choices'][0]['message']['content'])

# List providers
providers = client.list_providers()
print(providers)
```

### Quick Start (Go)

```go
package main

import (
    "fmt"
    sdk "github.com/aigateway/go-sdk"
)

func main() {
    client := sdk.NewClient("http://localhost:8787", "your-api-key")

    // List providers
    providers, _ := client.ListProviders()
    fmt.Printf("Providers: %d\n", len(providers.Providers))

    // Health check
    health, _ := client.Health()
    fmt.Printf("Healthy: %v\n", health.Healthy)
}
```

### Quick Start (Java)

```java
import com.aigateway.sdk.AIGatewayClient;
import com.aigateway.sdk.models.ManagementTypes.*;

public class Main {
    public static void main(String[] args) throws Exception {
        AIGatewayClient client = AIGatewayClient.builder()
            .baseUrl("http://localhost:8787")
            .apiKey("your-api-key")
            .build();

        // List providers
        ProviderListResponse providers = client.providers().list();
        System.out.println("Providers: " + providers.total());

        // Health check
        HealthStatus health = client.health().health();
        System.out.println("Healthy: " + health.healthy());
    }
}
```

### Quick Start (.NET)

```csharp
using AIGateway;

var client = new AIGatewayClient("http://localhost:8787", "your-api-key");

// List providers
var providers = await client.Providers.ListAsync();
Console.WriteLine($"Providers: {providers.Total}");

// Health check
var health = await client.Health.HealthAsync();
Console.WriteLine($"Healthy: {health.Healthy}");
```

---

## Changelog

### v0.3.0

- Added Plugin management REST API (`/plugins/*`)
- Added `/api/events/stream` SSE endpoint for real-time dashboard updates
- Added `/api/health` detailed subsystem health endpoint
- Added first-party SDKs for TypeScript, Python, Go, Java, and .NET
- Added CLI commands for all management operations
- Added OpenAPI 3.1.0 spec at `/openapi.json`
