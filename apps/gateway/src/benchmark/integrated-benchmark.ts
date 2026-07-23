/**
 * PR-023/024: Integrated Gateway Benchmark.
 *
 * Starts a GatewayServer with mock orchestrator and fires concurrent
 * HTTP requests at increasing concurrency levels.
 *
 * Run: npx tsx apps/gateway/src/benchmark/integrated-benchmark.ts
 *
 * Measures:
 * - Requests per second (throughput)
 * - Latency distribution (p50, p95, p99)
 * - Error rate
 * - GC pressure
 * - Memory RSS delta per concurrency level
 * - Hardware info for reproducibility
 */

import { performance, PerformanceObserver } from "node:perf_hooks";
import { request as undiciRequest } from "undici";
import { GatewayServer } from "../server/index.js";
import type { GatewayOrchestrator } from "../orchestrator/index.js";
import { getHardwareInfo, memSnapshot, memDelta } from "./profiling-harness.js";

// ---------------------------------------------------------------------------
// Configuration — scales from 100 to 50K concurrent
// ---------------------------------------------------------------------------

const CONCURRENCY_LEVELS = [100, 500, 1_000, 5_000, 10_000, 50_000] as const;
const REQUESTS_PER_LEVEL = 2_000;
const WARMUP_REQUESTS = 300;

// ---------------------------------------------------------------------------
// Mock orchestrator — simulates a fast provider response
// ---------------------------------------------------------------------------

function createMockOrchestrator(): GatewayOrchestrator {
  return {
    handleChat: async () => ({
      ok: true as const,
      value: {
        body: {
          id: "chatcmpl-mock",
          object: "chat.completion",
          created: Math.floor(Date.now() / 1000),
          model: "gpt-4",
          choices: [{
            index: 0,
            message: { role: "assistant", content: "Hello, I am a mock LLM response for benchmarking purposes." },
            finish_reason: "stop"
          }],
          usage: { prompt_tokens: 10, completion_tokens: 10, total_tokens: 20 }
        }
      }
    }),
    handleEmbeddings: async () => ({
      ok: true as const,
      value: {
        body: {
          object: "list",
          data: [{ object: "embedding", index: 0, embedding: Array.from({ length: 1536 }, () => 0.1) }],
          model: "text-embedding-3-small",
          usage: { prompt_tokens: 5, total_tokens: 5 }
        }
      }
    })
  } as unknown as GatewayOrchestrator;
}

// ---------------------------------------------------------------------------
// Minimal mock types for GatewayServer dependency - avoids @aigateway/core import
// ---------------------------------------------------------------------------

type EventBus = {
  publish: (event: Record<string, unknown>) => Promise<void>;
  subscribe: (name: string, handler: (event: Record<string, unknown>) => void) => () => void;
};

function createMockEventBus(): EventBus {
  return {
    publish: async () => {},
    subscribe: () => () => {}
  };
}

// Minimal config type - subset of GatewayConfig that GatewayServer needs
interface MockGatewayConfig {
  server: { host: string; port: number };
  providers: Record<string, { type?: string; enabled?: boolean; routes?: Array<{ providerId: string; model: string }>; apiKeyEnv?: string; baseUrl?: string }>;
  accounts: Array<{ id: string; providerId: string; enabled: boolean; status?: string }>;
  aliases: Record<string, { routes: Array<{ providerId: string; model: string; accountId?: string }> }>;
  affinity: Record<string, string>;
  rateLimiting?: { enabled: boolean; maxRequests: number; windowMs: number };
  auth?: { enabled: boolean; headerName: string; keys: Array<{ id: string; keyHash: string; keyType: string; roles: string[]; enabled: boolean }> };
}

const DEFAULT_CONFIG: MockGatewayConfig = {
  server: { host: "127.0.0.1", port: 0 },
  providers: {},
  accounts: [],
  aliases: {},
  affinity: {}
};

// Minimal mock registry
function createMockRegistry() {
  return {
    get: () => ({ chat: async () => ({ body: {} }) }),
    list: () => [],
    register: () => {},
    name: "mock_registry"
  };
}

// Mock EventBus with SecurityEventMap-compatible interface
const mockEventBus = createMockEventBus() as unknown as import("@aigateway/core").EventBus<import("@aigateway/core").GatewayEventMap>;

// ---------------------------------------------------------------------------
// Results tracking
// ---------------------------------------------------------------------------

interface BenchmarkRun {
  readonly concurrency: number;
  readonly total: number;
  readonly success: number;
  readonly failed: number;
  readonly durationMs: number;
  readonly throughput: number;
  readonly p50Ms: number;
  readonly p95Ms: number;
  readonly p99Ms: number;
  readonly minMs: number;
  readonly maxMs: number;
  readonly gcPauses: number;
  readonly heapDeltaKb: number;
  readonly rssDeltaKb: number;
}

const results: BenchmarkRun[] = [];

// ---------------------------------------------------------------------------
// GC monitoring
// ---------------------------------------------------------------------------

let gcPauses = 0;
let gcObserver: PerformanceObserver | undefined;

function startGCMonitoring(): void {
  try {
    gcObserver = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.duration > 0.5) gcPauses++;
      }
    });
    gcObserver.observe({ type: "gc", buffered: false });
  } catch {
    // --expose-gc not enabled
  }
}

function stopGCMonitoring(): void {
  if (gcObserver) gcObserver.disconnect();
}

// ---------------------------------------------------------------------------
// Benchmark runner
// ---------------------------------------------------------------------------

async function runBenchmarkLevel(
  url: string,
  concurrency: number,
  totalRequests: number
): Promise<BenchmarkRun> {
  const latencies: number[] = [];
  let success = 0;
  let failed = 0;

  gcPauses = 0;

  const snapBefore = memSnapshot(`bench-${concurrency}-before`);
  const start = performance.now();

  // Fire requests in batches of `concurrency`
  const batchSize = concurrency;
  const batches = Math.ceil(totalRequests / batchSize);

  for (let b = 0; b < batches; b++) {
    const batchStart = b * batchSize;
    const thisBatch = Math.min(batchSize, totalRequests - batchStart);

    const promises: Promise<void>[] = [];
    for (let i = 0; i < thisBatch; i++) {
      promises.push(
        (async (): Promise<void> => {
          const reqStart = performance.now();
          try {
            const response = await undiciRequest(`${url}/v1/chat/completions`, {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({
                model: "gpt-4",
                messages: [{ role: "user", content: "Say hello" }],
                max_tokens: 10,
                stream: false
              }),
              signal: AbortSignal.timeout(30_000)
            });
            if (response.statusCode >= 200 && response.statusCode < 300) success++;
            else failed++;
          } catch {
            failed++;
          }
          latencies.push(performance.now() - reqStart);
        })()
      );
    }
    await Promise.all(promises);
  }

  const durationMs = performance.now() - start;
  const snapAfter = memSnapshot(`bench-${concurrency}-after`);
  const delta = memDelta(snapBefore, snapAfter);

  // Compute latency distribution
  const sorted = [...latencies].sort((a, b) => a - b);
  const p50 = percentile(sorted, 50);
  const p95 = percentile(sorted, 95);
  const p99 = percentile(sorted, 99);

  return {
    concurrency,
    total: totalRequests,
    success,
    failed,
    durationMs: Math.round(durationMs),
    throughput: Math.round((totalRequests / durationMs) * 1000),
    p50Ms: Math.round(p50 * 100) / 100,
    p95Ms: Math.round(p95 * 100) / 100,
    p99Ms: Math.round(p99 * 100) / 100,
    minMs: Math.round((sorted[0] ?? 0) * 100) / 100,
    maxMs: Math.round((sorted[sorted.length - 1] ?? 0) * 100) / 100,
    gcPauses,
    heapDeltaKb: Math.round(delta.heapDeltaBytes / 1024),
    rssDeltaKb: Math.round(delta.rssDeltaBytes / 1024),
  };
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(idx, sorted.length - 1))] ?? 0;
}

// ---------------------------------------------------------------------------
// Warmup
// ---------------------------------------------------------------------------

async function warmup(url: string): Promise<void> {
  process.stdout.write("  Warming up... ");
  for (let i = 0; i < WARMUP_REQUESTS; i++) {
    try {
      await undiciRequest(`${url}/v1/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          model: "gpt-4",
          messages: [{ role: "user", content: "Hello" }],
          max_tokens: 5,
          stream: false
        }),
        signal: AbortSignal.timeout(5_000)
      });
    } catch {
      // Warmup failures are ok
    }
  }
  console.log("done");
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const hw = getHardwareInfo();
  console.log("\n\x1b[1m🚀 AIGateway — Integrated Performance Benchmark\x1b[0m\n");
  console.log("=".repeat(80));
  console.log(`  Hardware:     ${hw.cpuModel} (${hw.cpuCores} cores) | ${hw.totalRamGb}GB RAM | ${hw.platform}/${hw.arch}`);
  console.log(`  Node:         ${process.version}`);
  console.log(`  Concurrency:  ${CONCURRENCY_LEVELS.join(", ")}`);
  console.log(`  Req/level:    ${REQUESTS_PER_LEVEL.toLocaleString()}`);
  console.log(`  Mode:         Chat completion (non-streaming)`);
  console.log("=".repeat(80));

  // Start server with minimal dependencies
  const orchestrator = createMockOrchestrator();

  const server = new GatewayServer({
    host: "127.0.0.1",
    port: 0,
    eventBus: mockEventBus as never,
    config: DEFAULT_CONFIG as never,
    orchestrator,
    registry: createMockRegistry() as never
  });

  await server.start();

  // Get actual address
  const address = server.getFastify().server.address();

  const port = typeof address === "object" && address !== null ? (address as { port: number }).port : 0;
  const url = `http://127.0.0.1:${port}`;

  console.log(`\n  Server listening on \x1b[36m${url}\x1b[0m\n`);

  // Warmup
  await warmup(url);
  console.log("");

  // Run benchmarks
  startGCMonitoring();

  for (const concurrency of CONCURRENCY_LEVELS) {
    console.log(`\x1b[1m── Concurrency: ${concurrency.toLocaleString()} ──\x1b[0m`);

    const run = await runBenchmarkLevel(url, concurrency, REQUESTS_PER_LEVEL);
    results.push(run);

    console.log(
      `  ${run.success}/${run.total} successful  ` +
      `${run.throughput.toLocaleString()} req/s  ` +
      `p50:${run.p50Ms}ms p95:${run.p95Ms}ms p99:${run.p99Ms}ms  ` +
      `GC:${run.gcPauses}`
    );
  }

  stopGCMonitoring();

  // Print summary table
  console.log("\n" + "=".repeat(80));
  console.log("  \x1b[1mSUMMARY\x1b[0m");
  console.log("=".repeat(80));
  console.log(
    "  Concurrency".padEnd(14) +
    "Requests".padEnd(10) +
    "OK".padEnd(8) +
    "Fail".padEnd(8) +
    "Req/s".padEnd(12) +
    "p50(ms)".padEnd(10) +
    "p95(ms)".padEnd(10) +
    "p99(ms)".padEnd(10) +
    "HeapΔ(KB)".padEnd(10) +
    "GC"
  );
  console.log("-".repeat(90));
  for (const r of results) {
    console.log(
      `  ${String(r.concurrency).padEnd(12)} ` +
      `${String(r.total).padEnd(8)} ` +
      `${String(r.success).padEnd(6)} ` +
      `${String(r.failed).padEnd(6)} ` +
      `${r.throughput.toLocaleString().padEnd(10)} ` +
      `${String(r.p50Ms).padEnd(8)} ` +
      `${String(r.p95Ms).padEnd(8)} ` +
      `${String(r.p99Ms).padEnd(8)} ` +
      `${String(r.heapDeltaKb).padEnd(8)} ` +
      `${r.gcPauses}`
    );
  }
  console.log("-".repeat(90));

  // Stop server
  await server.stop();
  console.log("\n  \x1b[32m✓ Server stopped\x1b[0m\n");
}

main().catch((err) => {
  console.error("Benchmark failed:", err);
  process.exit(1);
});
