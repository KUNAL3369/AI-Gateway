# Frequently Asked Questions — AIGateway

## General

### What is AIGateway?

AIGateway is a local AI traffic control plane for coding assistants. It provides an OpenAI-compatible API proxy with multi-provider routing, account rotation, circuit breaking, retries, project affinity, model aliases, and provider failover.

### Why use AIGateway instead of calling providers directly?

- **Cost optimization** — Route requests to the cheapest provider for each model
- **Reliability** — Automatic failover when a provider is down
- **Rate limiting** — Protect your API keys from overuse
- **Caching** — Avoid redundant API calls for similar requests
- **Observability** — Track usage, costs, and performance across all providers
- **Multi-tenancy** — Isolate workspaces and projects with different quotas
- **Security** — Centralized API key management with RBAC and audit logging

### Which providers are supported?

AIGateway supports 7 providers out of the box:
- OpenAI
- Anthropic
- Google Gemini
- OpenRouter
- DeepSeek
- Mistral AI
- Generic OpenAI-compatible (any OpenAI-compatible endpoint)

### Is AIGateway production-ready?

Yes. AIGateway v1.0.0 includes:
- Enterprise-grade security (RBAC, MFA, SSO, audit logging)
- Kubernetes-native deployment (Helm, Kustomize, blue/green, canary)
- Comprehensive test suite (61+ test files)
- Production Docker images with health checks
- Graceful shutdown and structured logging

---

## Getting Started

### How do I install AIGateway?

```bash
git clone https://github.com/KUNAL3369/AI-Gateway.git
cd AI-Gateway
npm install
npm run build
```

### What are the system requirements?

- Node.js >= 22.0.0
- npm >= 10.0.0
- Optional: Docker, Redis, PostgreSQL

### How do I configure my first provider?

Create a `gateway.config.json`:

```json
{
  "providers": {
    "openai": {
      "type": "openai",
      "enabled": true
    }
  },
  "accounts": [
    {
      "id": "openai-1",
      "provider": "openai",
      "apiKey": "${OPENAI_API_KEY}",
      "enabled": true
    }
  ],
  "routing": {
    "strategy": "priority"
  }
}
```

Then start the gateway:

```bash
export OPENAI_API_KEY="sk-..."
npm run start -- config.json
```

### How do I point my coding assistant to AIGateway?

Set the base URL to `http://localhost:8787/v1` in your coding assistant's configuration. The gateway is OpenAI-compatible, so most tools work out of the box.

---

## Configuration

### Can I use environment variables in config?

Yes. Use `${VAR_NAME}` syntax:

```json
{
  "accounts": [
    {
      "apiKey": "${OPENAI_API_KEY}"
    }
  ]
}
```

### How do I enable authentication?

Set the `AIGATEWAY_API_KEY` environment variable:

```bash
export AIGATEWAY_API_KEY="your-secret-key"
```

All requests must then include the key in the `Authorization` header.

### How do I switch storage backends?

Set the `AIGATEWAY_STORAGE_BACKEND` environment variable:

```bash
# In-memory (default, no persistence)
export AIGATEWAY_STORAGE_BACKEND=memory

# SQLite (single-file persistence)
export AIGATEWAY_STORAGE_BACKEND=sqlite

# PostgreSQL (production-grade)
export AIGATEWAY_STORAGE_BACKEND=postgres

# Redis (high-throughput)
export AIGATEWAY_STORAGE_BACKEND=redis
```

---

## Deployment

### How do I deploy with Docker?

```bash
# Development
docker compose up -d

# Production (with nginx + redis)
docker compose -f docker-compose.prod.yml up -d
```

### How do I deploy to Kubernetes?

```bash
# Helm
helm install aigateway deploy/charts/aigateway \
  --namespace aigateway --create-namespace

# Kustomize (production)
kubectl apply -k deploy/kustomize/overlays/production/
```

### How do I enable TLS?

For Docker Compose production:
1. Place your TLS certificate in `deploy/nginx/certs/`
2. Update `deploy/nginx/gateway.conf` with your domain
3. Start with `docker compose -f docker-compose.prod.yml up -d`

For Kubernetes:
- Use cert-manager with the Helm chart's ingress annotations
- Or configure TLS in your Ingress controller

---

## Troubleshooting

### The gateway won't start

1. Check Node.js version: `node --version` (must be >= 22)
2. Check config file exists: `cat gateway.config.json`
3. Run diagnostics: `npx aigateway doctor gateway.config.json`

### Requests are failing with 401

- Ensure `AIGATEWAY_API_KEY` is set
- Include the key in the `Authorization: Bearer <key>` header
- Check the key hasn't been rotated

### Requests are failing with 429

- Rate limiting is enabled by default
- Check your rate limit configuration
- Increase limits in config or disable for testing

### Docker container keeps restarting

- Check logs: `docker compose logs gateway`
- Verify the config file is mounted correctly
- Ensure Redis is running (if using Redis storage)

### How do I check gateway health?

```bash
# Liveness (always 200 if running)
curl http://localhost:8787/health/live

# Readiness (200 when started + providers registered)
curl http://localhost:8787/health/ready

# Version
curl http://localhost:8787/version
```

---

## SDKs

### Which SDKs are available?

| Language | Package | Install |
|----------|---------|---------|
| TypeScript | `@aigateway/client` | `npm install @aigateway/client` |
| Python | `aigateway-client` | `pip install aigateway-client` |
| Go | `github.com/aigateway/go-client` | `go get github.com/aigateway/go-client` |
| Java | `com.aigateway:aigateway-sdk` | Maven dependency |
| .NET | `AIGateway.SDK` | NuGet package |

### How do I use the TypeScript SDK?

```typescript
import { AIGatewayClient } from "@aigateway/client";

const client = new AIGatewayClient({
  baseUrl: "http://localhost:8787",
  apiKey: "your-key"
});

const response = await client.chat.complete({
  model: "gpt-4",
  messages: [{ role: "user", content: "Hello!" }]
});
```

---

## Contributing

### How do I contribute?

See [CONTRIBUTING.md](CONTRIBUTING.md) for detailed guidelines.

### How do I report a bug?

Open an issue using the [Bug Report template](https://github.com/KUNAL3369/AI-Gateway/issues/new?template=bug_report.yml).

### How do I request a feature?

Open an issue using the [Feature Request template](https://github.com/KUNAL3369/AI-Gateway/issues/new?template=feature_request.yml).

---

## License

AIGateway is licensed under the [MIT License](LICENSE).
