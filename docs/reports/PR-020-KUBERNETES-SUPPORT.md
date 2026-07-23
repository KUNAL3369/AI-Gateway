# PR-020: Production Kubernetes Support

## Summary

Adds production-grade Kubernetes deployment infrastructure: complete Helm chart with all resource types, Kustomize overlays for multi-environment, deployment strategies (rolling, blue/green, canary), Redis integration for shared state, and comprehensive deployment documentation.

## Helm Chart — New Templates

### `deploy/charts/aigateway/templates/ingress.yaml`

Standard Kubernetes Ingress with:
- Conditional on `ingress.enabled`
- `ingressClassName` support
- TLS with secretName reference
- Path-based routing to gateway service
- Configurable annotations (cert-manager, nginx ingress, etc.)

### `deploy/charts/aigateway/templates/secret.yaml`

Two Kubernetes Secrets:
1. **App secrets** — API keys via `secrets.data` (stringData)
2. **Redis password** — generated from `redis.password` or referenced via `redis.existingSecret`

### `deploy/charts/aigateway/templates/pvc.yaml`

PersistentVolumeClaim for data persistence:
- Conditional on `pvc.enabled`
- Configurable storageClass, size, accessModes

### `deploy/charts/aigateway/templates/networkpolicy.yaml`

Network policies for pod-level security:
- Default deny-all (Ingress + Egress)
- Allow from ingress-nginx namespace on port 8787
- Allow from monitoring namespace for Prometheus scraping
- Allow DNS (53), HTTPS (443), Redis (6379) egress

### `deploy/charts/aigateway/templates/NOTES.txt`

Post-install notes showing:
- Service URL access methods
- Health probe endpoints
- Redis connectivity verification
- Useful kubectl commands

## Helm Chart — Modified Files

### `values.yaml` — Added Sections

```yaml
pvc:
  enabled: false
  storageClass: ""
  size: 1Gi
  accessModes: [ReadWriteOnce]

networkPolicy:
  enabled: false
  ingressNamespace: ingress-nginx
  monitoringNamespace: monitoring

redis:
  enabled: true
  host: ""
  port: 6379
  password: ""
  existingSecret: ""
  existingSecretKey: redis-password
  bitnami:
    enabled: false

strategy:
  type: RollingUpdate
  rollingUpdate:
    maxSurge: 1
    maxUnavailable: 0

terminationGracePeriodSeconds: 35
```

### `deployment.yaml` — Updated

- **Health probes**: `/health/live`, `/health/ready`, `/health/startup` (was `/health`, `/ready`)
- **Strategy**: Configurable via `strategy.values`
- **Redis env**: `REDIS_URL`, `REDIS_PASSWORD` from Secret
- **Drain timeout**: `AIGATEWAY_DRAIN_TIMEOUT_MS=30000`
- **tmpfs**: `/tmp` emptyDir for read-only root filesystem
- **PVC mount**: `/data` when `pvc.enabled`
- **terminationGracePeriodSeconds**: 35 (exceeds drain timeout)

### `_helpers.tpl` — Added

`aigateway.redisSecretName` helper for Redis secret name resolution.

### `Chart.yaml` — Added

Optional Bitnami Redis subchart dependency.

## Kustomize — Base

`deploy/kustomize/base/` — Standalone K8s manifests:

| Resource | Description |
|----------|-------------|
| `namespace.yaml` | `aigateway` namespace |
| `deployment.yaml` | 2 replicas, K8s health probes, non-root, read-only root FS |
| `service.yaml` | ClusterIP on port 8787 |
| `configmap.yaml` | Gateway config |
| `hpa.yaml` | CPU 75%, memory 80%, 2-10 replicas |
| `pdb.yaml` | minAvailable: 1 |

## Kustomize — Environment Overlays

### Dev (`overlays/dev/`)

- 1 replica, no HPA/PDB
- Debug logging, rate limiting disabled
- NodePort service (port 30087)

### Staging (`overlays/staging/`)

- 2 replicas, HPA 2-5
- Warning logging, rate limiting enabled
- Ingress with staging TLS
- NetworkPolicy enabled

### Production (`overlays/production/`)

- 3 replicas, HPA 3-20
- Info logging, full security
- Ingress with cert-manager TLS
- PDB minAvailable: 2
- NetworkPolicy strict
- ServiceMonitor for Prometheus

## Deployment Strategies

### Rolling Update (Default)

Configurable via `strategy.values`:
```yaml
strategy:
  type: RollingUpdate
  rollingUpdate:
    maxSurge: 1
    maxUnavailable: 0
```

### Blue/Green (`overlays/blue-green/`)

Two deployments (blue + green) with service selector swap:
- `blue-deployment.yaml` — current stable
- `green-deployment.yaml` — new version
- `service.yaml` — selector targets `slot: blue` by default
- `scripts/promote.sh` — verifies green health, swaps selector
- `scripts/rollback.sh` — verifies blue health, swaps back

### Canary (`overlays/canary/`)

Traffic splitting with optional Istio integration:
- `canary-deployment.yaml` — 1 replica (10% traffic)
- `virtualservice.yaml` — Istio 90/10 traffic split
- `scripts/promote.sh` — scales canary to full, removes stable
- `scripts/rollback.sh` — deletes canary, cleans up Istio resources

## Redis Integration

### Rate Limiting

`RedisRateLimiter` (already in codebase) uses atomic `INCR + EXPIRE`:
- Distributed sliding window counters
- Per-client rate limiting
- Burst limiting support

### Helm Configuration

```yaml
redis:
  enabled: true
  host: ""              # Empty = use Bitnami subchart
  port: 6379
  password: ""          # Or use existingSecret
  existingSecret: ""
  bitnami:
    enabled: false      # Enable Bitnami Redis subchart
```

### Environment Variables

`REDIS_URL` and `REDIS_PASSWORD` are automatically injected into the deployment from the Redis secret.

## Files Summary

### New Helm Templates (5 files)

| File | LOC | Purpose |
|------|-----|---------|
| `templates/ingress.yaml` | ~40 | Ingress resource |
| `templates/secret.yaml` | ~30 | App + Redis secrets |
| `templates/pvc.yaml` | ~20 | PersistentVolumeClaim |
| `templates/networkpolicy.yaml` | ~55 | Network policies |
| `templates/NOTES.txt` | ~45 | Post-install notes |

### Modified Helm Files (4 files)

| File | Changes |
|------|---------|
| `values.yaml` | +30 LOC: PVC, networkPolicy, redis, strategy, terminationGracePeriodSeconds |
| `templates/deployment.yaml` | +25 LOC: K8s probes, Redis env, tmpfs, PVC mount, strategy |
| `templates/_helpers.tpl` | +8 LOC: Redis secret name helper |
| `Chart.yaml` | +5 LOC: Redis subchart dependency |

### Kustomize (20+ files)

| Path | Files | Purpose |
|------|-------|---------|
| `deploy/kustomize/base/` | 7 | Base resources |
| `deploy/kustomize/overlays/dev/` | 4 | Dev: 1 replica, debug |
| `deploy/kustomize/overlays/staging/` | 6 | Staging: 2 replicas, HPA |
| `deploy/kustomize/overlays/production/` | 7 | Prod: 3 replicas, full security |
| `deploy/kustomize/overlays/blue-green/` | 6 | Blue/Green: 2 deployments, swap |
| `deploy/kustomize/overlays/canary/` | 5 | Canary: traffic split |

### Documentation (3 files)

| File | Changes |
|------|---------|
| `docs/deployment.md` | Major rewrite: Helm, Kustomize, strategies, Redis, troubleshooting |
| `docs/reports/PR-020-KUBERNETES-SUPPORT.md` | This file |
| `CHANGELOG.md` | PR-020 entries |

**Total new LOC:** ~900
**Breaking changes:** None
**New user-facing features:** None (deployment infrastructure only)
