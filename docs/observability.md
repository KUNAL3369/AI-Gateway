# Observability Guide

AIGateway provides comprehensive observability through metrics, structured logging, and health checks.

## Overview

```
┌───────────────────────────────────────────────┐
│              AIGATEWAY                         │
│                                               │
│  ┌─────────────┐  ┌──────────┐  ┌──────────┐ │
│  │  Prometheus  │  │  Pino    │  │  OTel    │ │
│  │  Metrics     │  │  Logs    │  │  Traces  │ │
│  └──────┬──────┘  └────┬─────┘  └────┬─────┘ │
└─────────┼──────────────┼─────────────┼────────┘
          │              │             │
          ▼              ▼             ▼
     ┌─────────┐   ┌──────────┐  ┌──────────┐
     │Prometheus│   │  ELK /   │  │  Jaeger/ │
     │ Grafana  │   │  Loki    │  │  Zipkin  │
     └─────────┘   └──────────┘  └──────────┘
```

---

## Prometheus Metrics

### Endpoint

```bash
curl http://localhost:8787/metrics
```

Returns Prometheus text format metrics.

### Metric Types

| Type | Description | Use Case |
|---|---|---|
| `Counter` | Monotonically increasing value | Request counts, error counts |
| `Histogram` | Distribution of values | Latency, request size |
| `UpDownCounter` | Value that can go up and down | Active connections |
| `Gauge` | Point-in-time value | Circuit breaker state |

### Available Metrics

#### Request Metrics

| Metric | Type | Description |
|---|---|---|
| `aigateway_requests_total` | Counter | Total requests by endpoint, method, status |
| `aigateway_request_duration_ms` | Histogram | Request latency in milliseconds |
| `aigateway_request_size_bytes` | Histogram | Request body size |
| `aigateway_response_size_bytes` | Histogram | Response body size |

#### Provider Metrics

| Metric | Type | Description |
|---|---|---|
| `aigateway_provider_calls_total` | Counter | Provider calls by provider, status |
| `aigateway_provider_latency_ms` | Histogram | Provider call latency |
| `aigateway_provider_errors_total` | Counter | Provider errors by error class |

#### Circuit Breaker Metrics

| Metric | Type | Description |
|---|---|---|
| `aigateway_circuit_breaker_state` | Gauge | Current state (0=closed, 1=open, 2=half-open) |
| `aigateway_circuit_breaker_trips_total` | Counter | Number of circuit trips |

#### Retry Metrics

| Metric | Type | Description |
|---|---|---|
| `aigateway_retry_attempts_total` | Counter | Total retry attempts |
| `aigateway_retry_successes_total` | Counter | Retries that succeeded |
| `aigateway_retry_exhausted_total` | Counter | Retries that exhausted all attempts |

#### Scheduler Metrics

| Metric | Type | Description |
|---|---|---|
| `aigateway_scheduler_selections_total` | Counter | Account selections by strategy |
| `aigateway_scheduler_no_candidate_total` | Counter | Times no candidate was found |

#### Security Metrics

| Metric | Type | Description |
|---|---|---|
| `aigateway_auth_attempts_total` | Counter | Auth attempts by method, outcome |
| `aigateway_rate_limit_exceeded_total` | Counter | Rate limit violations |
| `aigateway_quota_exceeded_total` | Counter | Quota violations |

### Example Prometheus Configuration

```yaml
# prometheus.yml
scrape_configs:
  - job_name: "aigateway"
    static_configs:
      - targets: ["localhost:8787"]
    metrics_path: "/metrics"
    scrape_interval: 15s
    scrape_timeout: 5s
```

### Grafana Dashboard Queries

**Request rate (QPS):**

```promql
rate(aigateway_requests_total[5m])
```

**Error rate:**

```promql
rate(aigateway_requests_total{status=~"5.."}[5m])
/
rate(aigateway_requests_total[5m])
```

**P99 latency:**

```promql
histogram_quantile(0.99, rate(aigateway_request_duration_ms_bucket[5m]))
```

**Provider error rate:**

```promql
rate(aigateway_provider_errors_total[5m])
```

**Circuit breaker open count:**

```promql
aigateway_circuit_breaker_state == 1
```

---

## Structured Logging

AIGateway uses Pino for structured JSON logging.

### Log Format

```json
{
  "level": "info",
  "time": "2024-01-15T10:30:00.000Z",
  "requestId": "abc-123-def",
  "msg": "Chat completion request",
  "model": "gpt-4",
  "provider": "openai",
  "account": "openai-1",
  "durationMs": 1234,
  "status": 200
}
```

### Log Levels

| Level | When |
|---|---|
| `fatal` | Unrecoverable errors |
| `error` | Provider failures, circuit breaker trips |
| `warn` | Rate limits, quota warnings, retries |
| `info` | Request lifecycle, config changes |
| `debug` | Detailed routing decisions, scheduling |

### Request Logging

Every request is logged with:

```json
{
  "level": "info",
  "requestId": "uuid",
  "method": "POST",
  "url": "/v1/chat/completions",
  "statusCode": 200,
  "durationMs": 1234,
  "model": "gpt-4",
  "provider": "openai",
  "account": "openai-1"
}
```

### Error Logging

Provider errors include full context:

```json
{
  "level": "error",
  "requestId": "uuid",
  "msg": "Provider call failed",
  "provider": "openai",
  "account": "openai-1",
  "error": {
    "code": "RATE_LIMIT",
    "class": "RATE_LIMIT",
    "httpStatus": 429,
    "retryable": true,
    "message": "Rate limit exceeded"
  },
  "attempt": 1,
  "willRetry": true
}
```

### Configuring Log Level

Set the `LOG_LEVEL` environment variable:

```bash
export LOG_LEVEL=debug  # trace, debug, info, warn, error, fatal
```

Or configure in the config file (if supported by your setup).

---

## OpenTelemetry Tracing

AIGateway integrates with OpenTelemetry for distributed tracing.

### Trace Structure

A single request produces a trace with spans:

```
Trace: POST /v1/chat/completions [abc-123]
  │
  ├─ Span: authenticate [15ms]
  │
  ├─ Span: authorize [2ms]
  │
  ├─ Span: rate_limit_check [1ms]
  │
  ├─ Span: resolve_alias [0.5ms]
  │
  ├─ Span: schedule_account [1ms]
  │
  ├─ Span: circuit_breaker_check [0.3ms]
  │
  ├─ Span: provider_call.openai [1200ms]
  │     │
  │     ├─ Span: http_request [1195ms]
  │     │     ├─ http.method: POST
  │     │     ├─ http.url: https://api.openai.com/v1/chat/completions
  │     │     ├─ http.status_code: 200
  │     │     └─ net.peer.name: api.openai.com
  │     │
  │     └─ Span: parse_response [5ms]
  │
  └─ Span: record_metrics [0.2ms]
```

### Exporters

Configure any OTLP-compatible exporter:

```bash
# Jaeger
export OTEL_EXPORTER_JAEGER_ENDPOINT=http://localhost:14268/api/traces

# OTLP (for any OTLP backend)
export OTEL_EXPORTER_OTLP_ENDPOINT=http://localhost:4318

# Zipkin
export OTEL_EXPORTER_ZIPKIN_ENDPOINT=http://localhost:9411/api/v2/spans
```

### Key Span Attributes

| Attribute | Description |
|---|---|
| `aigateway.request_id` | Unique request ID |
| `aigateway.model` | Requested model (or resolved alias) |
| `aigateway.provider` | Selected provider |
| `aigateway.account` | Selected account |
| `aigateway.strategy` | Scheduling strategy used |
| `aigateway.attempt` | Current attempt number |
| `aigateway.error_class` | Error class if failed |
| `http.method` | HTTP method |
| `http.url` | Full URL |
| `http.status_code` | Response status code |
| `http.response_content_length` | Response size |

---

## Health Checks

### Liveness Check

```bash
curl http://localhost:8787/health
```

Response:

```json
{
  "status": "ok",
  "timestamp": "2024-01-15T10:30:00.000Z"
}
```

Use this to verify the process is running. The endpoint always returns 200 if the server is up.

### Readiness Check

```bash
curl http://localhost:8787/ready
```

Response (success):

```json
{
  "status": "ready",
  "timestamp": "2024-01-15T10:30:00.000Z"
}
```

Response (not ready):

```json
HTTP 503
{
  "status": "not_ready",
  "timestamp": "2024-01-15T10:30:00.000Z"
}
```

Use this to determine if the gateway can accept traffic. Returns 503 during startup or if critical dependencies are unavailable.

### Version Info

```bash
curl http://localhost:8787/version
```

```json
{
  "version": "1.0.0",
  "commit": "abc1234",
  "buildTime": "2024-01-15T10:00:00.000Z"
}
```

### Server Status

```bash
curl http://localhost:8787/status
```

```json
{
  "status": "running",
  "version": "1.0.0",
  "uptime": 3600.5
}
```

---

## Management Endpoints

### View Configuration

```bash
curl http://localhost:8787/config
```

Returns the current active configuration (sensitive values like API keys are masked).

### List Accounts

```bash
curl http://localhost:8787/accounts
```

```json
{
  "accounts": [
    {
      "id": "openai-1",
      "providerId": "openai",
      "label": "Primary OpenAI",
      "priority": 1,
      "weight": 1,
      "enabled": true,
      "status": "ACTIVE"
    }
  ]
}
```

### List Providers

```bash
curl http://localhost:8787/providers
```

### List Routes

```bash
curl http://localhost:8787/routes
```

### Reload Configuration

```bash
curl -X POST http://localhost:8787/reload
```

---

## Alerting Recommendations

### Critical Alerts

| Alert | Condition | Action |
|---|---|---|
| High error rate | Error rate > 5% for 5 minutes | Check provider health |
| Circuit breaker open | Any circuit is OPEN | Check provider status, API keys |
| All providers down | No healthy providers | Emergency: check network, keys |

### Warning Alerts

| Alert | Condition | Action |
|---|---|---|
| Elevated latency | P99 > 5s for 5 minutes | Check provider performance |
| Rate limit hits | > 10/min for 3 minutes | Review rate limit config |
| Quota approaching | Remaining < 10% | Increase quotas or review usage |
| Retry rate high | Retry rate > 20% | Check provider stability |

### Informational Alerts

| Alert | Condition | Action |
|---|---|---|
| Config reload | Config file changed | Verify new config is correct |
| Account disabled | Account status changed | Review if intentional |
| Health degraded | Provider status = degraded | Monitor, may self-heal |

---

## Next Steps

- [Configuration Reference](./configuration.md) -- All config options
- [Deployment Guide](./deployment.md) -- Production setup
- [Architecture](./architecture.md) -- System design
- [Security Guide](./security.md) -- Security events and audit
