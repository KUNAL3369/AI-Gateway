# Security Guide

AIGateway provides a comprehensive security stack: authentication, authorization (RBAC), rate limiting, quota management, audit logging, and multi-tenancy.

## Security Architecture

```
Client Request
     │
     ▼
┌──────────────────────┐
│  Authentication      │  API Key / JWT / OAuth2 / SSO
└─────────┬────────────┘
          │
          ▼
┌──────────────────────┐
│  Authorization       │  RBAC role + permission check
└─────────┬────────────┘
          │
          ▼
┌──────────────────────┐
│  Rate Limiting       │  Per-key, per-workspace, per-tenant
└─────────┬────────────┘
          │
          ▼
┌──────────────────────┐
│  Quota Check         │  Daily/monthly limits
└─────────┬────────────┘
          │
          ▼
┌──────────────────────┐
│  Audit Logging       │  Record all security events
└─────────┬────────────┘
          │
          ▼
┌──────────────────────┐
│  Route to Provider   │
└──────────────────────┘
```

---

## Authentication

AIGateway supports multiple authentication strategies that can be composed into a pipeline.

### API Key Authentication

The most common method. Clients pass a key in the `Authorization: Bearer <key>` header.

**How it works:**

1. Client sends `Authorization: Bearer sk-abc123`
2. Gateway hashes the key with SHA-256
3. Compares the hash against stored key entries (timing-safe comparison)
4. Checks key is enabled and not expired
5. Returns the identity (roles, workspace, tenant)

**Configuration:**

```json
{
  "security": {
    "apiKeys": {
      "enabled": true,
      "keys": [
        {
          "id": "key-1",
          "keyHash": "sha256-hash-of-key",
          "keyType": "api",
          "tenantId": "tenant-1",
          "roles": ["developer"],
          "enabled": true
        }
      ]
    }
  }
}
```

### Key Types

| Type | Description |
|---|---|
| `api` | General API key |
| `workspace` | Scoped to a workspace |
| `project` | Scoped to a specific project |

### JWT Authentication

Validate JSON Web Tokens for stateless auth.

**Validation checks:**

- `sub` (subject) must be present
- `exp` (expiration) -- reject expired tokens
- `nbf` (not before) -- reject tokens used before valid start
- `iss` (issuer) -- must match configured issuer
- `aud` (audience) -- must match configured audience

**Configuration:**

```json
{
  "security": {
    "jwt": {
      "enabled": true,
      "issuer": "https://auth.example.com",
      "audience": "aigateway",
      "allowedAlgorithms": ["RS256"]
    }
  }
}
```

**Roles from JWT:** The `roles` claim is extracted from the JWT payload. Defaults to `["developer"]` if absent.

### OAuth2 Authentication

Extension point for OAuth2 providers. Requires implementing the introspection endpoint.

```json
{
  "security": {
    "oauth2": {
      "enabled": true,
      "provider": "https://oauth.example.com"
    }
  }
}
```

### SSO Authentication

Abstract base class for SAML/OIDC SSO. Extend `SsoAuthenticator` to implement.

### Authentication Pipeline

Authenticators are tried in order. The first successful match wins:

1. **API Key** -- Fastest, most common
2. **JWT** -- For token-based auth
3. **OAuth2** -- For delegated auth
4. **SSO** -- For enterprise SSO

```typescript
// Custom pipeline
const pipeline = new AuthenticationPipeline();
pipeline.register(new ApiKeyAuthenticator(apiKeyConfig));
pipeline.register(new JwtAuthenticator(jwtConfig));
pipeline.register(new OAuth2Authenticator());

const result = await pipeline.authenticate(credentials);
```

---

## Authorization (RBAC)

Role-Based Access Control with workspace and project isolation.

### Built-in Roles

| Role | Description | Permissions |
|---|---|---|
| `admin` | Full access | All permissions |
| `workspace_admin` | Full workspace access | chat, embeddings, models, quotas, project management |
| `project_admin` | Full project access | chat, embeddings, models, quotas |
| `developer` | Standard dev access | chat, embeddings, models |
| `viewer` | Read-only | models:list only |

### Permissions

| Permission | Description |
|---|---|
| `chat:create` | Create chat completions |
| `chat:read` | Read chat history |
| `embeddings:create` | Create embeddings |
| `models:list` | List available models |
| `admin:health` | View health status |
| `admin:metrics` | View metrics |
| `admin:config` | View configuration |
| `admin:reload` | Trigger config reload |
| `quotas:read` | View quota usage |
| `audit:read` | Read audit logs |
| `keys:manage` | Manage API keys |
| `workspace:manage` | Manage workspaces |
| `project:manage` | Manage projects |

### Workspace/Project Isolation

RBAC enforces isolation:

- A `workspace_admin` can only manage resources in their workspace
- A `project_admin` can only manage resources in their project
- Cross-workspace access is denied

### Authorization Check

```typescript
const authorizer = new Authorizer(rbacConfig);

const result = await authorizer.authorize({
  identity: authenticatedIdentity,
  requiredPermission: "chat:create",
  resource: "/v1/chat/completions",
  workspaceId: "ws-1"
});

if (!result.authorized) {
  // 403 Forbidden
}
```

---

## Rate Limiting

Multiple rate limiting algorithms with per-key, per-workspace, and per-tenant support.

### Algorithms

#### Sliding Window Counter

Tracks request timestamps in a sliding window.

```json
{
  "security": {
    "rateLimiting": {
      "enabled": true,
      "strategy": "sliding_window",
      "global": {
        "maxRequests": 1000,
        "windowMs": 60000
      }
    }
  }
}
```

#### Token Bucket

Allows bursts up to `burstMax`, then refills at a steady rate.

```json
{
  "security": {
    "rateLimiting": {
      "enabled": true,
      "strategy": "token_bucket",
      "global": {
        "maxRequests": 100,
        "windowMs": 60000,
        "burstMax": 20
      }
    }
  }
}
```

### Rate Limit Rules

```json
{
  "rateLimiting": {
    "enabled": true,
    "strategy": "sliding_window",
    "global": {
      "maxRequests": 1000,
      "windowMs": 60000
    },
    "perKey": {
      "maxRequests": 100,
      "windowMs": 60000
    },
    "perWorkspace": {
      "maxRequests": 500,
      "windowMs": 60000
    },
    "endpoints": {
      "/v1/chat/completions": {
        "maxRequests": 50,
        "windowMs": 60000
      }
    }
  }
}
```

| Field | Description |
|---|---|
| `maxRequests` | Maximum requests in the window |
| `windowMs` | Window duration in milliseconds |
| `burstMax` | Maximum burst size (token bucket only) |
| `concurrency` | Maximum concurrent requests |

### Concurrent Request Limiter

Limits the number of in-flight requests per key:

```typescript
const limiter = new ConcurrentRequestLimiter();

// Before request
if (!limiter.tryAcquire(key, requestId, maxConcurrent)) {
  // 429 Too Many Requests
}

// After request completes
limiter.release(key, requestId);
```

### Response Headers

Rate limit responses include standard headers:

```
X-RateLimit-Limit: 100
X-RateLimit-Remaining: 42
X-RateLimit-Reset: 1686935062
Retry-After: 30
```

### Redis Backing Store

For distributed rate limiting across multiple gateway instances:

```json
{
  "rateLimiting": {
    "redis": {
      "host": "localhost",
      "port": 6379,
      "password": "${REDIS_PASSWORD}",
      "tls": true,
      "keyPrefix": "aigateway:ratelimit:"
    }
  }
}
```

---

## Quota Management

Per-scope quotas with daily and monthly windows.

### Quota Scopes

| Scope | Description |
|---|---|
| `global` | Applies to all requests |
| `key` | Per API key |
| `workspace` | Per workspace |
| `project` | Per project |
| `provider` | Per provider |
| `model` | Per model |

### Configuration

```json
{
  "security": {
    "quotas": {
      "enabled": true,
      "limits": [
        {
          "id": "global-daily",
          "scope": "global",
          "window": "daily",
          "maxValue": 10000
        },
        {
          "id": "workspace-monthly",
          "scope": "workspace",
          "scopeId": "ws-1",
          "window": "monthly",
          "maxValue": 50000
        },
        {
          "id": "model-gpt4-daily",
          "scope": "model",
          "scopeId": "gpt-4",
          "window": "daily",
          "maxValue": 1000
        }
      ]
    }
  }
}
```

| Field | Type | Description |
|---|---|---|
| `id` | `string` | Unique limit identifier |
| `scope` | `string` | Quota scope (global, key, workspace, etc.) |
| `scopeId` | `string?` | Specific ID within the scope |
| `window` | `string` | `"daily"` or `"monthly"` |
| `maxValue` | `number` | Maximum allowed value |

### How Quotas Work

1. On each request, `checkQuota(scope, scopeId)` is called
2. All applicable limits are checked (global + scope-specific)
3. If any limit is exceeded, the request is rejected (429)
4. After the window expires, counters reset automatically

---

## Audit Logging

Captures all security-relevant events for compliance and debugging.

### Events Captured

| Event | When |
|---|---|
| `AuthenticationSucceeded` | Valid API key or JWT |
| `AuthenticationFailed` | Invalid/expired key or token |
| `PermissionDenied` | RBAC check failed |
| `RateLimitExceeded` | Rate limit hit |
| `QuotaExceeded` | Quota limit exceeded |
| `SecurityAuditEvent` | Any audit-worthy action |

### Audit Entry Format

```typescript
interface AuditEntry {
  id: string;
  eventType: string;
  identityId?: string;
  action: string;
  resource: string;
  outcome: "success" | "failure";
  details?: string;
  timestamp: string;
}
```

### Querying Audit Logs

```bash
# Via API (requires admin:audit:read permission)
curl http://localhost:8787/audit

# Via CLI
aigateway audit:query --event-type "AuthenticationFailed" --limit 50
```

### Storage Backends

| Backend | Use Case |
|---|---|
| `InMemoryAuditStore` | Development, testing (default, max 10K entries) |
| `SQLite` | Single-instance production |
| `Redis` | Distributed deployments |

---

## Multi-Tenancy

AIGateway supports tenant isolation for SaaS deployments.

### Tenant Resolution

Tenants are resolved from requests via:

| Method | How |
|---|---|
| HTTP Header | `X-Tenant-ID: tenant-1` |
| JWT Claim | `tenant_id` field in JWT payload |
| Subdomain | `tenant-1.gateway.example.com` |

### Tenant Manager

```typescript
const tenantManager = new TenantManager(eventBus);

// Create tenant
await tenantManager.create({
  tenantId: "tenant-1",
  name: "Acme Corp",
  plan: "enterprise"
});

// Create workspace within tenant
await workspaceManager.create({
  workspaceId: "ws-1",
  tenantId: "tenant-1",
  name: "Engineering"
});
```

### Workspace Isolation

Each workspace has:

- Its own set of API keys
- Independent rate limits
- Separate quota counters
- Isolated audit logs

### Events

| Event | Description |
|---|---|
| `TenantCreated` | New tenant provisioned |
| `TenantUpdated` | Tenant settings changed |
| `TenantDeleted` | Tenant removed |
| `WorkspaceCreated` | New workspace created |
| `WorkspaceUpdated` | Workspace settings changed |
| `WorkspaceDeleted` | Workspace removed |

---

## Security Checklist

Before deploying to production:

- [ ] API keys are stored as SHA-256 hashes, not plaintext
- [ ] Rate limiting is enabled on all endpoints
- [ ] Quotas are configured for cost control
- [ ] Audit logging captures authentication failures
- [ ] JWT validation checks issuer, audience, and expiration
- [ ] Workspace isolation is verified for multi-tenant deployments
- [ ] Redis is used for distributed rate limiting (if multi-instance)
- [ ] TLS is terminated at the load balancer or reverse proxy
- [ ] The `/metrics` and `/health` endpoints are restricted if needed
- [ ] Config file permissions prevent unauthorized reads

---

## Next Steps

- [Configuration Reference](./configuration.md) -- Full security config options
- [Deployment Guide](./deployment.md) -- Production security hardening
- [Observability](./observability.md) -- Monitoring security events
