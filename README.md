# AIGateway

A local AI traffic control plane for coding assistants.

Clients point to:

```txt
http://localhost:8787/v1
```

The gateway provides OpenAI-compatible routing, account rotation, circuit breaking, retries, project affinity, model aliases, and provider failover.

## Features

- **OpenAI-compatible API** — Drop-in replacement for OpenAI, Anthropic, Google, and more
- **7 Provider Adapters** — OpenAI, Anthropic, Google Gemini, OpenRouter, DeepSeek, Mistral, Generic OpenAI
- **Smart Routing** — Priority, round-robin, least-used, weighted, random, sticky-project strategies
- **Fallback Chains** — Automatic provider failover with adaptive routing
- **Circuit Breaker** — Per-account health monitoring and protection
- **Retry Engine** — Exponential backoff with jitter, configurable max attempts
- **Health Monitoring** — Periodic provider health checks with status transitions
- **Enterprise Security** — API key, JWT, OAuth2, SSO authentication; RBAC roles; rate limiting; quotas
- **Multi-Tenancy** — Tenant and workspace isolation with configurable limits
- **Secrets Management** — Environment variables or HashiCorp Vault
- **Billing Infrastructure** — Usage recording, rate cards, cost estimation
- **Client SDKs** — TypeScript, Python, Go, Java, .NET
- **CLI** — Doctor diagnostics, benchmark, config export/import, status
- **Observability** — OpenTelemetry, Prometheus metrics, structured logging
- **Production Infrastructure** — Kubernetes health probes, graceful shutdown, structured logging, Docker multi-stage builds
- **Kubernetes Native** — Helm chart, Kustomize overlays, blue/green + canary deployments, Redis integration

## Quick Start

```bash
# Clone and install
git clone https://github.com/aigateway/aigateway.git
cd aigateway && npm install

# Configure
cat > config.json << 'EOF'
{
  "providers": { "openai": { "type": "openai", "enabled": true } },
  "accounts": [
    { "id": "openai-1", "provider": "openai", "apiKey": "${OPENAI_API_KEY}", "enabled": true }
  ],
  "routing": { "strategy": "priority" }
}
EOF

# Start
export OPENAI_API_KEY="sk-..."
npm run build && node apps/gateway/dist/main.js start --config config.json
```

## Architecture

The project follows a layered, domain-driven architecture inside a monorepo:

```
apps/
  gateway/           # Fastify server, CLI
  dashboard/         # React admin dashboard (planned)
libs/
  core/              # Domain logic, ports, adapters
  provider/          # Provider SDK (7 adapters)
  shared/            # Shared types (Result, etc.)
sdks/
  typescript/        # @aigateway/client
  python/            # aigateway-client
  go/                # github.com/aigateway/go-client
  java/              # com.aigateway:aigateway-sdk
  dotnet/            # AIGateway.SDK
```

## Modules

| Module | Responsibility |
|--------|----------------|
| Configuration System | Load and validate gateway configuration |
| Event Bus | In-process typed pub/sub event system |
| Runtime State Manager | In-memory state store with immutable snapshots |
| Account Manager | Account lifecycle, status, and lookup |
| Scheduler | 6 pluggable account selection strategies |
| Circuit Breaker | Per-account health monitoring and protection |
| Retry Engine | Retry with backoff strategies (Fixed, Linear, Exponential, Exponential+Jitter) |
| Health Checker | Periodic provider health monitoring |
| Route Selector | Fallback chains, load balancing, adaptive routing |
| Security Module | Auth, RBAC, rate limiting, quotas, audit logging |
| Secrets Manager | Secret storage, rotation, versioning |
| Tenant Manager | Multi-tenant isolation and workspace management |
| Billing Manager | Usage recording, rate cards, cost estimation |
| Provider SDK | Registry, discovery, 7 provider adapters |
| Gateway App | Fastify server, REST API, SSE streaming, CLI |
| Production Infrastructure | Startup validation, K8s health probes, graceful shutdown, structured logging |

## Client SDKs

### TypeScript
```typescript
import { AIGatewayClient } from "@aigateway/client";

const client = new AIGatewayClient({ baseUrl: "http://localhost:8787", apiKey: "your-key" });
const response = await client.chat.complete({
  model: "gpt-4",
  messages: [{ role: "user", content: "Hello!" }],
});
```

### Python
```python
from aigateway_client import AIGatewayClient, ChatCompleteRequest, ChatMessage

client = AIGatewayClient(base_url="http://localhost:8787", api_key="your-key")
response = client.chat_complete(ChatCompleteRequest(
    model="gpt-4",
    messages=(ChatMessage(role="user", content="Hello!"),),
))
```

### Go
```go
import aigateway "github.com/aigateway/go-client"

client := aigateway.NewClient(aigateway.ClientOptions{
    BaseURL: "http://localhost:8787",
    APIKey:  "your-key",
})
resp, err := client.ChatComplete(ctx, aigateway.ChatCompleteRequest{
    Model:    "gpt-4",
    Messages: []aigateway.ChatMessage{{Role: "user", Content: "Hello!"}},
})
```

### Java
```java
import com.aigateway.sdk.AIGatewayClient;
import com.aigateway.sdk.types.*;

AIGatewayClient client = new AIGatewayClient("http://localhost:8787", "your-key");
ChatCompleteResponse response = client.chat().complete(
    ChatCompleteRequest.builder()
        .model("gpt-4")
        .addMessage("user", "Hello!")
        .build()
);
```

### .NET
```csharp
using AIGateway;

var client = new AIGatewayClient("http://localhost:8787", "your-key");
var response = await client.Chat.CompleteAsync(new ChatCompleteRequest
{
    Model = "gpt-4",
    Messages = [new ChatMessage { Role = "user", Content = "Hello!" }]
});
```

## CLI Commands

| Command | Description |
|---------|-------------|
| `aigateway start [config]` | Start the gateway server |
| `aigateway doctor [config]` | System diagnostics |
| `aigateway benchmark [url] [conc] [n]` | Performance test |
| `aigateway config:export [path]` | Export config to JSON |
| `aigateway config:import <path>` | Import and validate config |
| `aigateway status [url]` | Enhanced status with health check |

## API Endpoints

### OpenAI-Compatible (Public)

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/v1/models` | List available models |
| POST | `/v1/chat/completions` | Chat completion (streaming supported) |
| POST | `/v1/embeddings` | Text embeddings |
| POST | `/v1/responses` | Response generation |

### Kubernetes Health Probes

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/health/live` | Liveness — always 200 if process is running |
| GET | `/health/ready` | Readiness — 200 when started and providers registered |
| GET | `/health/startup` | Startup — 200 when server has started |
| GET | `/health` | Legacy health check |
| GET | `/ready` | Legacy readiness check |

### Management (Internal)

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/status` | Gateway status |
| GET | `/metrics` | Prometheus metrics |
| GET | `/version` | Version information |
| GET | `/api/accounts` | Account listing |
| GET | `/api/providers` | Provider listing |
| GET | `/api/config` | Current configuration |
| PUT | `/api/config` | Update configuration |
| GET | `/api/keys` | API key listing |
| POST | `/api/keys` | Create API key |
| DELETE | `/api/keys/:id` | Delete API key |
| GET | `/api/metrics/summary` | Metrics summary |
| GET | `/api/audit` | Audit log |
| GET | `/api/health` | Detailed health status |
| GET | `/api/events/stream` | SSE event stream |

## Production Deployment

### Docker

```bash
# Build and run with Docker Compose
docker compose up -d

# Or with production config (nginx + redis)
docker compose -f docker-compose.prod.yml up -d
```

### Kubernetes

#### Helm (Recommended)

```bash
# Install with defaults
helm install aigateway deploy/charts/aigateway \
  --namespace aigateway --create-namespace

# Install with ingress
helm install aigateway deploy/charts/aigateway \
  --set ingress.enabled=true \
  --set ingress.hosts[0].host=aigateway.example.com

# Install with Redis
helm install aigateway deploy/charts/aigateway \
  --set redis.bitnami.enabled=true
```

#### Kustomize

```bash
# Dev
kubectl apply -k deploy/kustomize/overlays/dev/

# Production
kubectl apply -k deploy/kustomize/overlays/production/
```

#### Deployment Strategies

- **Rolling Update** (default) — zero-downtime incremental updates
- **Blue/Green** — deploy new version, swap service selector atomically
- **Canary** — route 10% traffic to new version, promote when confident

#### Health Probes

```yaml
livenessProbe:
  httpGet:
    path: /health/live
    port: 8787
readinessProbe:
  httpGet:
    path: /health/ready
    port: 8787
startupProbe:
  httpGet:
    path: /health/startup
    port: 8787
```

### Graceful Shutdown

The gateway handles `SIGTERM` and `SIGINT` signals with a configurable drain timeout:

1. Stops accepting new connections
2. Waits for in-flight requests to complete (up to drain timeout)
3. Clears event bus listeners
4. Cleans up dashboard state
5. Flushes OTel metrics
6. Closes config file watcher

Configure via `AIGATEWAY_DRAIN_TIMEOUT_MS` environment variable (default: 30000ms).

### Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `NODE_ENV` | `development` | Runtime environment |
| `AIGATEWAY_HOST` | `0.0.0.0` | Bind address |
| `AIGATEWAY_PORT` | `8787` | Server port |
| `AIGATEWAY_LOG_LEVEL` | `info` | Log level (trace/debug/info/warn/error/fatal) |
| `AIGATEWAY_API_KEY` | — | API key for authentication |
| `AIGATEWAY_RATE_LIMIT` | — | Requests per minute per client |
| `AIGATEWAY_METRICS_ENABLED` | `true` | Enable OTel + Prometheus metrics |
| `AIGATEWAY_DRAIN_TIMEOUT_MS` | `30000` | Graceful shutdown drain timeout |
| `AIGATEWAY_CONFIG_PATH` | `./gateway.config.json` | Configuration file path |

## Build Instructions

```bash
npm install          # Install dependencies
npm run build        # Build all packages
npm run typecheck    # Type-check only
npm run clean        # Clean build artifacts
```

## Test Instructions

```bash
npm test             # Run all tests
```

## Documentation

- [Quick Start](docs/quickstart.md) — 5-minute Hello World
- [Configuration](docs/configuration.md) — All config options
- [Provider Setup](docs/providers.md) — Per-provider guide
- [Routing](docs/routing.md) — Fallback chains, load balancing, adaptive routing
- [Security](docs/security.md) — Auth, RBAC, rate limiting, multi-tenancy
- [Deployment](docs/deployment.md) — Docker, Kubernetes
- [Migration](docs/migration.md) — Migrating from direct provider APIs
- [Architecture](docs/architecture.md) — System design and data flow
- [Observability](docs/observability.md) — Metrics, tracing, logging
- [CHANGELOG](CHANGELOG.md) — Version history

## License

MIT
#   A I - G a t e w a y  
 # AI-Gateway
