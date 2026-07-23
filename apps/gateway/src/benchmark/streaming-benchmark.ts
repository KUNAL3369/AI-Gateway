/**
 * Streaming Benchmark — measures SSE streaming performance
 * at different concurrency levels.
 *
 * Metrics: time-to-first-byte (TTFB), chunks/sec, memory during streaming.
 *
 * Usage: npx tsx apps/gateway/src/benchmark/streaming-benchmark.ts
 */

import { performance } from "node:perf_hooks";
import { getHardwareInfo, memSnapshot, memDelta } from "./profiling-harness.js";

// ---------------------------------------------------------------------------
// Mock SSE stream generator (simulates provider response)
// ---------------------------------------------------------------------------

async function* mockSSEStream(chunks: number): AsyncGenerator<string> {
  for (let i = 0; i < chunks; i++) {
    const content = "x".repeat(32); // Simulate ~32 byte content chunk
    yield `data: {"id":"chatcmpl-bench","object":"chat.completion.chunk","created":${Math.floor(Date.now() / 1000)},"model":"gpt-4","choices":[{"index":0,"delta":{"content":"${content}"},"finish_reason":null}]}\n\n`;
    // Simulate provider latency (1ms between chunks)
    await new Promise<void>((resolve) => setTimeout(resolve, 1));
  }
  yield "data: [DONE]\n\n";
}

// ---------------------------------------------------------------------------
// Simulated client-side SSE consumer
// ---------------------------------------------------------------------------

async function consumeStream(chunks: number): Promise<{
  totalChunks: number;
  totalTimeMs: number;
  ttfbMs: number;
  chunksPerSec: number;
  totalBytes: number;
}> {
  const start = performance.now();
  let ttfbMs = 0;
  let totalBytes = 0;
  let chunkCount = 0;

  const stream = mockSSEStream(chunks);

  for await (const line of stream) {
    if (ttfbMs === 0) {
      ttfbMs = performance.now() - start;
    }
    totalBytes += line.length;
    chunkCount++;
  }

  return {
    totalChunks: chunkCount,
    totalTimeMs: Math.round(performance.now() - start),
    ttfbMs: Math.round(ttfbMs * 100) / 100,
    chunksPerSec: Math.round(chunkCount / ((performance.now() - start) / 1000)),
    totalBytes,
  };
}

// ---------------------------------------------------------------------------
// Percentile helper
// ---------------------------------------------------------------------------

function percentile(sorted: number[], p: number): number {
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(idx, sorted.length - 1))] ?? 0;
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

const CONCURRENCY_LEVELS = [1, 10, 50, 100, 500] as const;
const CHUNKS_PER_STREAM = 100;

console.log("\n╔══════════════════════════════════════════════════════════╗");
console.log("║              SSE Streaming Benchmark                     ║");
console.log("╚══════════════════════════════════════════════════════════╝\n");

const hw = getHardwareInfo();
console.log(`  Hardware: ${hw.cpuModel} (${hw.cpuCores} cores) | ${hw.totalRamGb}GB RAM`);
console.log(`  Node: ${process.version}`);
console.log(`  Chunks per stream: ${CHUNKS_PER_STREAM}\n`);

console.log("  ┌─────────────┬──────────┬──────────┬──────────┬─────────────┬──────────┐");
console.log("  │ Concurrency │ TTFB(ms) │ Total(ms)│Chunks/sec│  Memory ΔKB │ Streams  │");
console.log("  ├─────────────┼──────────┼──────────┼──────────┼─────────────┼──────────┤");

for (const concurrency of CONCURRENCY_LEVELS) {
  const snapBefore = memSnapshot(`stream-${concurrency}-before`);

  const ttfbs: number[] = [];
  const totals: number[] = [];
  const cps: number[] = [];

  // Run streams concurrently
  const promises: Promise<void>[] = [];
  for (let c = 0; c < concurrency; c++) {
    promises.push(
      consumeStream(CHUNKS_PER_STREAM).then((result) => {
        ttfbs.push(result.ttfbMs);
        totals.push(result.totalTimeMs);
        cps.push(result.chunksPerSec);
      })
    );
  }
  await Promise.all(promises);

  const snapAfter = memSnapshot(`stream-${concurrency}-after`);
  const delta = memDelta(snapBefore, snapAfter);

  const sortedTtfb = [...ttfbs].sort((a, b) => a - b);
  const sortedTotal = [...totals].sort((a, b) => a - b);
  const sortedCps = [...cps].sort((a, b) => a - b);

  console.log(
    `  │ ${String(concurrency).padStart(13)} │ ${String(percentile(sortedTtfb, 95).toFixed(1)).padStart(8)} │ ${String(percentile(sortedTotal, 95).toFixed(0)).padStart(8)} │ ${String(percentile(sortedCps, 50)).padStart(8)} │ ${String((delta.heapDeltaBytes / 1024).toFixed(1)).padStart(13)} │ ${String(concurrency).padStart(8)} │`
  );
}

console.log("  └─────────────┴──────────┴──────────┴──────────┴─────────────┴──────────┘");
console.log("\n  Streaming benchmark complete.\n");
