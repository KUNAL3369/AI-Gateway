/**
 * Compression Benchmark — compares gzip, brotli, and uncompressed
 * for different response body sizes.
 *
 * Usage: npx tsx apps/gateway/src/benchmark/compression-benchmark.ts
 */

import { performance } from "node:perf_hooks";
import { gzip, brotliCompress, constants } from "node:zlib";
import { promisify } from "node:util";
import { getHardwareInfo } from "./profiling-harness.js";

const gzipAsync = promisify(gzip);
const brotliAsync = promisify(brotliCompress);

// ---------------------------------------------------------------------------
// Test data: realistic LLM response bodies
// ---------------------------------------------------------------------------

function makeJsonBody(targetBytes: number): string {
  const template = {
    id: "chatcmpl-test",
    object: "chat.completion",
    created: 1700000000,
    model: "gpt-4",
    choices: [{
      index: 0,
      message: {
        role: "assistant",
        content: "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat."
      },
      finish_reason: "stop"
    }],
    usage: { prompt_tokens: 100, completion_tokens: 200, total_tokens: 300 }
  };

  const base = JSON.stringify(template);
  // Repeat content to reach target size
  while (base.length < targetBytes) {
    (template.choices[0] as Record<string, unknown>).message = {
      role: "assistant",
      content: "A".repeat(512) + " " + "B".repeat(512)
    };
  }
  return JSON.stringify(template);
}

// ---------------------------------------------------------------------------
// Percentile helper
// ---------------------------------------------------------------------------

function percentile(sorted: number[], p: number): number {
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(idx, sorted.length - 1))] ?? 0;
}

// ---------------------------------------------------------------------------
// Benchmark
// ---------------------------------------------------------------------------

const BODY_SIZES = [1_024, 10_240, 102_400, 1_048_576] as const;
const SIZE_LABELS = ["1KB", "10KB", "100KB", "1MB"] as const;
const ITERATIONS = 100;
const GZIP_LEVEL = 6;
const BROTLI_LEVEL = 4;

interface CompressionResult {
  readonly sizeLabel: string;
  readonly rawBytes: number;
  readonly algorithm: string;
  readonly compressedBytes: number;
  readonly ratio: number;
  readonly encodeTimeMs: number;
  readonly throughputMBs: number;
}

async function benchOne(
  data: Buffer,
  algorithm: "gzip" | "br",
  sizeLabel: string
): Promise<CompressionResult> {
  const times: number[] = [];
  let lastResult: Buffer | undefined;

  for (let i = 0; i < ITERATIONS; i++) {
    const start = performance.now();
    if (algorithm === "gzip") {
      lastResult = await gzipAsync(data, { level: GZIP_LEVEL });
    } else {
      lastResult = await brotliAsync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: BROTLI_LEVEL } });
    }
    times.push(performance.now() - start);
  }

  const sorted = [...times].sort((a, b) => a - b);
  const avgMs = times.reduce((a, b) => a + b, 0) / times.length;
  const throughputMBs = (data.length / (1024 * 1024)) / (avgMs / 1000);

  return {
    sizeLabel,
    rawBytes: data.length,
    algorithm,
    compressedBytes: lastResult?.length ?? data.length,
    ratio: lastResult !== undefined ? lastResult.length / data.length : 1,
    encodeTimeMs: Math.round(percentile(sorted, 95) * 100) / 100,
    throughputMBs: Math.round(throughputMBs),
  };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

console.log("\n╔══════════════════════════════════════════════════════════╗");
console.log("║              Response Compression Benchmark              ║");
console.log("╚══════════════════════════════════════════════════════════╝\n");

const hw = getHardwareInfo();
console.log(`  Hardware: ${hw.cpuModel} (${hw.cpuCores} cores) | ${hw.totalRamGb}GB RAM | ${hw.platform}/${hw.arch}`);
console.log(`  Node: ${process.version}`);
console.log(`  Gzip level: ${GZIP_LEVEL} | Brotli level: ${BROTLI_LEVEL} | Iterations: ${ITERATIONS}\n`);

const results: CompressionResult[] = [];

for (let i = 0; i < BODY_SIZES.length; i++) {
  const targetSize = BODY_SIZES[i]!;
  const label = SIZE_LABELS[i]!;
  const body = Buffer.from(makeJsonBody(targetSize));

  const [gzipResult, brotliResult] = await Promise.all([
    benchOne(body, "gzip", label),
    benchOne(body, "br", label),
  ]);

  results.push(gzipResult, brotliResult);
}

// Print results table
console.log("  ┌──────────┬────────────┬──────────┬──────────┬──────────┬───────────┬─────────────┐");
console.log("  │   Size   │  Algorithm │ Compressed│   Ratio  │ p95 (ms) │ Throughput │ Savings     │");
console.log("  ├──────────┼────────────┼──────────┼──────────┼──────────┼───────────┼─────────────┤");

for (const r of results) {
  const savings = Math.round((1 - r.ratio) * 100);
  console.log(
    `  │ ${r.sizeLabel.padStart(8)} │ ${r.algorithm.padStart(10)} │ ${formatBytes(r.compressedBytes).padStart(10)} │ ${(savings + "%").padStart(8)} │ ${String(r.encodeTimeMs).padStart(8)} │ ${(r.throughputMBs + " MB/s").padStart(11)} │ ${("-" + savings + "%").padStart(12)} │`
  );
  if (r.algorithm === "br") {
    console.log("  ├──────────┼────────────┼──────────┼──────────┼──────────┼───────────┼─────────────┤");
  }
}

console.log("  └──────────┴────────────┴──────────┴──────────┴──────────┴───────────┴─────────────┘");
console.log("\n  Compression benchmark complete.\n");

function formatBytes(bytes: number): string {
  if (bytes < 1024) return bytes + "B";
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + "KB";
  return (bytes / (1024 * 1024)).toFixed(1) + "MB";
}
