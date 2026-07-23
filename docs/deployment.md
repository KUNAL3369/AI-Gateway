# Deployment Guide

This guide covers deploying AIGateway in production with Docker, Kubernetes, Helm, Kustomize, environment configuration, monitoring, and production hardening.

## Quick Deployment

### Local Development

```bash
git clone https://github.com/aigateway/aigateway.git
cd aigateway
npm install
npm run build

# Start with your config
node apps/gateway/dist/main.js start --config gateway.config.json
```

### Docker

Build the image:

```bash
docker build -t aigateway .
```

Run:

```bash
docker run -d \
  --name aigateway \
  -p 8787:8787 \
  -e OPENAI_API_KEY="sk-..." \
  -e ANTHROPIC_API_KEY="sk-ant-..." \
  -v ./gateway.config.json:/app/gateway.config.json \
  aigateway
```

### Docker Compose

```bash
# Development (single node)
docker compose up -d

# Production (nginx + redis)
docker compose -f docker-compose.prod.yml up -d
```

---

## Kubernetes Deployment

### Helm (Recommended)

```bash
# Add Bitnami repo (for optional Redis subchart)
helm repo add bitnami https://charts.bitnami.com/bitnami
helm repo update

# Install with defaults
helm install aigateway deploy/charts/aigateway \
  --namespace aigateway \
  --create-namespace

# Install with custom values
helm install aigateway deploy/charts/aigateway \
  --namespace aigateway \
  --create-namespace \
  --set ingress.enabled=true \
  --set ingress.hosts[0].host=aigateway.example.com \
  --set ingress.hosts[0].paths[0].path=/ \
  --set ingress.hosts[0].paths[0].pathType=Prefix

# Install with Redis subchart
helm install aigateway deploy/charts/aigateway \
  --namespace aigateway \
  --create-namespace \
  --set redis.bitnami.enabled=true

# Upgrade
helm upgrade aigateway deploy/charts/aigateway \
  --namespace aigateway \
  --reuse-values

# Rollback
helm rollback aigateway 1 --namespace aigateway

# Uninstall
helm uninstall aigateway --namespace aigateway
```

### Kustomize

```bash
# Dev environment
kubectl apply -k deploy/kustomize/overlays/dev/

# Staging
kubectl apply -k deploy/kustomize/overlays/staging/

# Production
kubectl apply -k deploy/kustomize/overlays/production/

# Dry-run
kubectl kustomize deploy/kustomize/overlays/production | kubectl apply --dry-run=client -f -
```

### Deployment Strategies

#### Rolling Update (Default)

The default strategy updates pods incrementally with zero downtime:

```yaml
strategy:
  type: RollingUpdate
  rollingUpdate:
    maxSurge: 1        # Allow 1 extra pod during update
    maxUnavailable: 0   # Never reduce below desired count
```

```bash
# Update image
kubectl set image deployment/aigateway gateway=ghcr.io/aigateway/aigateway:v1.0.0

# Watch rollout
kubectl rollout status deployment/aigateway

# Rollback
kubectl rollout undo deployment/aigateway
```

#### Blue/Green

Deploy new version alongside old, swap traffic atomically:

```bash
# 1. Deploy green (new version)
kubectl apply -k deploy/kustomize/overlays/blue-green/

# 2. Verify green is healthy
kubectl get pods -l slot=green

# 3. Promote (swap service selector)
cd deploy/kustomize/overlays/blue-green
./scripts/promote.sh aigateway

# 4. Rollback if needed
./scripts/rollback.sh aigateway
```

#### Canary

Route small percentage of traffic to new version:

```bash
# 1. Deploy canary (1 replica vs 3 stable)
kubectl apply -k deploy/kustomize/overlays/canary/

# 2. Monitor canary metrics
kubectl logs -l app.kubernetes.io/component=canary -f

# 3. Promote (scale canary to full, remove stable)
cd deploy/kustomize/overlays/canary
./scripts/promote.sh aigateway 3

# 4. Rollback (delete canary)
./scripts/rollback.sh aigateway
```

---

## Environment Variables

| Variable | Description | Required |
|---|---|---|
| `OPENAI_API_KEY` | OpenAI API key | If using OpenAI |
| `ANTHROPIC_API_KEY` | Anthropic API key | If using Anthropic |
| `GOOGLE_API_KEY` | Google AI Studio API key | If using Google |
| `OPENROUTER_API_KEY` | OpenRouter API key | If using OpenRouter |
| `DEEPSEEK_API_KEY` | DeepSeek API key | If using DeepSeek |
| `MISTRAL_API_KEY` | Mistral AI API key | If using Mistral |
| `GATEWAY_HOST` | Server bind address | No (default: `127.0.0.1`) |
| `GATEWAY_PORT` | Server port | No (default: `8787`) |
| `AIGATEWAY_API_KEY` | Gateway's own API key for auth | Recommended |
| `AIGATEWAY_RATE_LIMIT` | Rate limit config | Recommended |
| `REDIS_URL` | Redis connection string | If using Redis features |
| `REDIS_PASSWORD` | Redis password | If Redis requires auth |
| `AIGATEWAY_LOG_LEVEL` | Log level | No (default: `info`) |
| `AIGATEWAY_METRICS_ENABLED` | Enable OTel metrics | No (default: `true`) |
| `AIGATEWAY_DRAIN_TIMEOUT_MS` | Shutdown drain timeout | No (default: `30000`) |
| `NODE_ENV` | Environment name | No (default: `development`) |

---

## Configuration

### Minimal Production Config

```json
{
  "server": {
    "host": "0.0.0.0",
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
    }
  },
  "accounts": [
    {
      "id": "openai-1",
      "providerId": "openai",
      "label": "Production OpenAI",
      "apiKeyRef": "${OPENAI_API_KEY}",
      "priority": 1,
      "weight": 1,
      "enabled": true,
      "status": "ACTIVE"
    },
    {
      "id": "anthropic-1",
      "providerId": "anthropic",
      "label": "Production Anthropic",
      "apiKeyRef": "${ANTHROPIC_API_KEY}",
      "priority": 1,
      "weight": 1,
      "enabled": true,
      "status": "ACTIVE"
    }
  ],
  "aliases": {},
  "affinity": {}
}
```

---

## Health Checks

### Kubernetes-Native Endpoints

| Endpoint | Description | Behavior |
|---|---|---|
| `GET /health/live` | Liveness probe | Always 200 |
| `GET /health/ready` | Readiness probe | 200 when started + providers registered, else 503 |
| `GET /health/startup` | Startup probe | 200 when server has booted, else 503 |
| `GET /health` | Legacy health | 200 |
| `GET /ready` | Legacy readiness | 200 or 503 |

### Kubernetes Probe Configuration

```yaml
livenessProbe:
  httpGet:
    path: /health/live
    port: 8787
  initialDelaySeconds: 15
  periodSeconds: 20
  timeoutSeconds: 5
  failureThreshold: 3

readinessProbe:
  httpGet:
    path: /health/ready
    port: 8787
  initialDelaySeconds: 10
  periodSeconds: 10
  timeoutSeconds: 3
  failureThreshold: 3

startupProbe:
  httpGet:
    path: /health/startup
    port: 8787
  initialDelaySeconds: 5
  periodSeconds: 5
  failureThreshold: 30
```

---

## Redis Integration

### Rate Limiting

Redis-backed distributed rate limiting for multi-instance deployments:

```yaml
# In values.yaml
redis:
  enabled: true
  host: redis-master
  port: 6379
  existingSecret: aigateway-redis-secret
```

The `RedisRateLimiter` uses atomic `INCR + EXPIRE` for sliding window counters, supporting:
- Per-client rate limiting
- Burst limiting
- Distributed across all gateway instances

### Shared Cache

Redis provides shared cache for:
- Provider health state
- Rate limit counters
- Session data

### Configuration

```yaml
# Helm values
redis:
  enabled: true
  host: ""                    # Empty = use Bitnami subchart
  port: 6379
  password: ""                # Or use existingSecret
  existingSecret: ""
  existingSecretKey: redis-password
  bitnami:
    enabled: false            # Enable Bitnami Redis subchart
```

---

## Autoscaling

### Horizontal Pod Autoscaler

The Helm chart configures HPA with CPU and memory targets:

```yaml
autoscaling:
  enabled: true
  minReplicas: 2
  maxReplicas: 10
  targetCPUUtilizationPercentage: 75
  targetMemoryUtilizationPercentage: 80
```

### Custom Metrics

For advanced autoscaling with custom metrics (e.g., request rate):

```yaml
autoscaling:
  enabled: true
  minReplicas: 2
  maxReplicas: 20
  targetCPUUtilizationPercentage: 70
  targetMemoryUtilizationPercentage: 75
```

---

## Monitoring

### Prometheus Metrics

AIGateway exposes Prometheus-compatible metrics at `GET /metrics`:

```bash
curl http://localhost:8787/metrics
```

### Structured Logging

AIGateway uses Pino for structured JSON logging with:
- Request ID and Correlation ID
- Trace ID (from OTel context)
- Secret redaction (API keys, tokens)

### OpenTelemetry

Full OpenTelemetry integration for distributed tracing:
- Traces capture the full request lifecycle
- Spans cover: alias resolution, scheduling, provider calls, retries
- Export to Jaeger, Zipkin, or OTLP-compatible backends

---

## Production Checklist

### Security

- [ ] Use Kubernetes Secrets for all API keys
- [ ] Enable NetworkPolicy (deny-all with explicit allows)
- [ ] Use read-only root filesystem
- [ ] Run as non-root user (uid 1001)
- [ ] Drop all Linux capabilities
- [ ] Use TLS termination at ingress
- [ ] Enable rate limiting

### Reliability

- [ ] Configure HPA for autoscaling
- [ ] Set PodDisruptionBudget (minAvailable ≥ 1)
- [ ] Configure liveness/readiness/startup probes
- [ ] Set terminationGracePeriodSeconds ≥ drain timeout
- [ ] Use Redis for shared state (multi-instance)

### Performance

- [ ] Set resource requests and limits
- [ ] Use pod anti-affinity for spread across nodes
- [ ] Enable keepalive to upstream
- [ ] Configure SSE streaming timeouts

### Operations

- [ ] Set up Prometheus + Grafana dashboards
- [ ] Configure log aggregation (Loki, ELK)
- [ ] Test config hot reload in staging
- [ ] Verify health probes with your orchestrator
- [ ] Set up alerting on error rates and latency

---

## Graceful Shutdown

AIGateway handles `SIGINT` and `SIGTERM` signals:

1. Stops accepting new connections
2. Waits for in-flight requests to complete (up to drain timeout)
3. Clears event bus listeners
4. Cleans up dashboard state
5. Flushes OTel metrics
6. Closes config file watcher

```
Graceful shutdown initiated (drain timeout: 30000ms)
  ✓ event bus cleanup
  ✓ dashboard state cleanup
  ✓ metrics flush
Graceful shutdown complete
```

### Kubernetes

```yaml
spec:
  terminationGracePeriodSeconds: 35  # Must exceed AIGATEWAY_DRAIN_TIMEOUT_MS
```

---

## Troubleshooting

### Pods stuck in Pending

```bash
kubectl describe pod <pod-name>
# Check: resource requests, node selectors, taints/tolerations
```

### Readiness probe failing

```bash
kubectl logs <pod-name> --previous
# Check: providers registered, startup completion
curl localhost:8787/health/ready  # From inside pod
```

### Rate limiting not working across instances

```bash
# Verify Redis connectivity
kubectl exec -it <pod-name> -- node -e "console.log(process.env.REDIS_URL)"
# Ensure REDIS_URL is set and Redis is reachable
```

### HPA not scaling

```bash
kubectl describe hpa aigateway
# Check: metrics server installed, resource requests set
kubectl top pods  # Verify metrics are available
```

---

## Architecture

```
                    ┌─────────────────┐
                    │   Load Balancer  │
                    └────────┬────────┘
                             │
              ┌──────────────┼──────────────┐
              │              │              │
        ┌─────┴─────┐ ┌─────┴─────┐ ┌─────┴─────┐
        │ Gateway 1 │ │ Gateway 2 │ │ Gateway 3 │
        └─────┬─────┘ └─────┬─────┘ └─────┬─────┘
              │              │              │
              └──────────────┼──────────────┘
                             │
                      ┌──────┴──────┐
                      │    Redis    │
                      └──────┬──────┘
                             │
                    ┌────────┼────────┐
                    │        │        │
               ┌────┴───┐ ┌─┴────┐ ┌─┴────┐
               │ OpenAI │ │Anthro│ │Google│
               └────────┘ └──────┘ └──────┘
```

---

## Next Steps

- [Configuration Reference](./configuration.md) -- All config options
- [Security Guide](./security.md) -- Security hardening
- [Observability](./observability.md) -- Monitoring and metrics
- [Architecture](./architecture.md) -- System design details
