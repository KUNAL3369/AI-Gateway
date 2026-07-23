# AIGateway Performance Runbook

**Purpose:** How to run benchmarks, generate flamegraphs, interpret results, tune parameters, and detect regressions.

---

## 1. Running Benchmarks

### Prerequisites
```bash
npm run build          # Build TypeScript
npm install            # Install dependencies
```

### Quick Start — All Benchmarks
```bash
# Full benchmark suite (5-10 minutes)
npx tsx apps/gateway/src/benchmark/hot-path-benchmark.ts
npx tsx apps/gateway/src/benchmark/integrated-benchmark.ts
npx tsx apps/gateway/src/benchmark/routing-benchmark.ts
npx tsx apps/gateway/src/benchmark/streaming-benchmark.ts
npx tsx apps/gateway/src/benchmark/compression-benchmark.ts
```

### Individual Benchmarks

#### Hot-Path Microbenchmark
Measures isolated function performance (SSE serialization, cache operations, UUID generation).
```bash
node --expose-gc --import tsx apps/gateway/src/benchmark/hot-path-benchmark.ts
```
**What it measures:** ops/sec for SSE chunk creation, cache.set at capacity, UUID generation.
**When to run:** After any changes to `streaming.ts`, `cache/in-memory.ts`, or `plugins.ts`.

#### Integrated Benchmark (100 → 50K concurrent)
Starts a full GatewayServer with mock orchestrator and fires concurrent HTTP requests.
```bash
npx tsx apps/gateway/src/benchmark/integrated-benchmark.ts
```
**What it measures:** Throughput (req/s), latency distribution (p50/p95/p99), error rate, GC pressure, memory delta.
**When to run:** After any changes to `server/`, `orchestrator/`, or `base-provider.ts`.
**Note:** The 50K level requires significant system resources. Start with 1K and scale up.

#### Routing Engine Benchmark
Measures multi-dimensional scoring performance at different candidate counts.
```bash
npx tsx apps/gateway/src/benchmark/routing-benchmark.ts
```
**What it measures:** Routing decision latency (p50/p95/p99) at 10, 50, 100, 500 candidates.
**When to run:** After changes to `routing/` or scoring dimensions.

#### Streaming Benchmark
Measures SSE streaming throughput at different concurrency levels.
```bash
npx tsx apps/gateway/src/benchmark/streaming-benchmark.ts
```
**What it measures:** Time-to-first-byte (TTFB), chunks/sec, memory during streaming.
**When to run:** After changes to streaming code or connection pooling.

#### Compression Benchmark
Compares gzip and brotli compression for different response body sizes.
```bash
npx tsx apps/gateway/src/benchmark/compression-benchmark.ts
```
**What it measures:** Compression ratio, encode time (p95), throughput (MB/s) for 1KB-1MB payloads.
**When to run:** When tuning compression levels or evaluating algorithm choice.

---

## 2. Generating Flamegraphs

### CPU Profile + HTML Flamegraph
```bash
node --expose-gc --import tsx apps/gateway/src/benchmark/generate-flamegraph.ts ./flamegraph-output
```

This will:
1. Run 10K iterations of the hot-path workload under CPU profiling
2. Write `hot-path.cpuprofile` to the output directory
3. Generate `flamegraph.html` from the profile

### Analyzing Flamegraphs

**Open in browser:**
- Local: Open `flamegraph.html` in Chrome/Firefox
- Online: Upload `.cpuprofile` to [speedscope.app](https://www.speedscope.app)

**Reading the flamegraph:**
- **Wide bars** = functions consuming most CPU time
- **Deep stacks** = expensive call chains
- **Color:** Red = hot, Blue = cold (by default)
- Click a bar to zoom into that subtree

**Common hotspots to look for:**
- `JSON.parse` / `JSON.stringify` — serialization overhead
- `Buffer.concat` / string concatenation — memory allocation
- `process.nextTick` / `setImmediate` — event loop delays
- GC pauses — memory pressure

### Heap Snapshots
```bash
# Capture heap snapshot at a point in time
node --expose-gc --import tsx -e "
  const v8 = require('v8');
  const { writeHeapSnapshot } = require('v8');
  console.log(writeHeapSnapshot());
"
```

---

## 3. Interpreting Results

### Key Metrics

| Metric | Good | Warning | Bad |
|--------|------|---------|-----|
| Throughput (req/s) | > 10K | 5K-10K | < 5K |
| p50 latency | < 5ms | 5-20ms | > 20ms |
| p95 latency | < 20ms | 20-100ms | > 100ms |
| p99 latency | < 50ms | 50-200ms | > 200ms |
| Error rate | 0% | 0-1% | > 1% |
| GC pauses | < 10 | 10-50 | > 50 |
| Heap delta/request | < 1KB | 1-10KB | > 10KB |

### Comparing Runs

Always document the hardware when comparing benchmark runs:
```
Hardware: <CPU model> (<cores> cores) | <RAM> GB | <platform>/<arch>
Node: <version>
```

### Regression Detection

Use the regression detection tool to automatically compare against a baseline:
```typescript
import { checkRegression, type BenchmarkBaseline } from "./regression-check.js";

const report = checkRegression(currentResults, baseline, 0.10);
// 0.10 = 10% regression threshold
// report.passed = false if any metric regresses > 10%
```

---

## 4. Tuning Parameters

### Connection Pooling
```bash
# Environment variables:
AIGATEWAY_POOL_MAX_CONNECTIONS=128     # Max connections per origin
AIGATEWAY_POOL_KEEPALIVE_TIMEOUT=30000 # Idle connection timeout (ms)
AIGATEWAY_POOL_KEEPALIVE_MAX=60000     # Max keep-alive duration (ms)
```

Or configure programmatically:
```typescript
class MyProvider extends BaseProvider {
  protected override readonly poolConfig = {
    maxConnections: 128,
    keepAliveTimeoutMs: 30_000,
    keepAliveMaxTimeoutMs: 60_000,
    connectTimeoutMs: 10_000,
    pipelining: 1, // Keep at 1 for streaming
  };
}
```

### Response Compression
```bash
AIGATEWAY_COMPRESSION_ENABLED=true
AIGATEWAY_COMPRESSION_THRESHOLD=1024     # Min body size to compress (bytes)
AIGATEWAY_COMPRESSION_ALGORITHM=gzip     # gzip, br, or "gzip br" for both
AIGATEWAY_COMPRESSION_LEVEL=6            # gzip level 1-9 (6 = balanced)
```

### Rate Limiting
```bash
AIGATEWAY_RATE_LIMIT=100                 # Max requests per window
```

### Logging
```bash
AIGATEWAY_LOG_LEVEL=info                 # trace, debug, info, warn, error, fatal
```

---

## 5. Monitoring in Production

### Prometheus Metrics
The gateway exposes metrics at `GET /metrics`:

**Request metrics:**
- `aigateway_requests_total{method, path, status}` — Request counter
- `aigateway_request_duration_ms{method, path}` — Latency histogram

**Provider pool metrics (new):**
- `aigateway_pool_connections_active{provider}` — Active connections
- `aigateway_pool_connections_idle{provider}` — Idle connections
- `aigateway_pool_requests_queued{provider}` — Pending requests

**Cache metrics:**
- `aigateway_cache_hits_total` / `aigateway_cache_misses_total`

**Security metrics:**
- `aigateway_auth_attempts_total{status}` — Auth success/failure
- `aigateway_rate_limit_exceeded_total` — Rate limit hits

### Health Probes (Kubernetes)
- `GET /healthz` — Liveness (always 200)
- `GET /readyz` — Readiness (200 when started + providers registered)
- `GET /livez` — Alias for liveness

---

## 6. Adding New Benchmarks

1. Create a new file in `apps/gateway/src/benchmark/`
2. Import `benchmarkWithProfiling` from `profiling-harness.ts` for full profiling
3. Use `performance.now()` for timing (not `Date.now()`)
4. Use `memSnapshot()` / `memDelta()` for memory tracking
5. Output a formatted results table
6. Add to the "Running Benchmarks" section above

Example skeleton:
```typescript
import { benchmarkWithProfiling, getHardwareInfo } from "./profiling-harness.js";

const hw = getHardwareInfo();
console.log(`Hardware: ${hw.cpuModel} (${hw.cpuCores} cores)`);

const result = await benchmarkWithProfiling(
  "my-benchmark",
  async () => { /* workload */ },
  100_000,
  "./my-benchmark.cpuprofile" // optional: generates flamegraph
);

console.log(`Throughput: ${result.opsPerSec} ops/sec`);
console.log(`Latency: p50=${result.p50Ms}ms p95=${result.p95Ms}ms`);
```
