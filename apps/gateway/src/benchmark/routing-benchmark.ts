/**
 * Routing Engine Benchmark — measures multi-dimensional scoring performance
 * at different candidate counts.
 *
 * Usage: npx tsx apps/gateway/src/benchmark/routing-benchmark.ts
 */

import { performance } from "node:perf_hooks";
import { buildSmartRouter } from "@aigateway/core";
import type { AccountReadModel } from "@aigateway/core";
import { getHardwareInfo } from "./profiling-harness.js";

// ---------------------------------------------------------------------------
// Mock data generation
// ---------------------------------------------------------------------------

function makeAccount(id: number): AccountReadModel {
  return {
    id: `account-${id}`,
    providerId: `provider-${id % 5}`,
    label: `Account ${id}`,
    apiKeyRef: `key-ref-${id}`,
    priority: (id % 3) + 1,
    weight: 10 + (id % 10),
    enabled: true,
    status: "ACTIVE",
    successCount: 1000 + id * 10,
    failureCount: id % 20,
  };
}

function makeAccounts(count: number): AccountReadModel[] {
  return Array.from({ length: count }, (_, i) => makeAccount(i));
}

// ---------------------------------------------------------------------------
// Percentile helper
// ---------------------------------------------------------------------------

function percentile(sorted: number[], p: number): number {
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, Math.min(idx, sorted.length - 1))] ?? 0;
}

// ---------------------------------------------------------------------------
// Benchmark runner
// ---------------------------------------------------------------------------

interface BenchResult {
  readonly candidateCount: number;
  readonly iterations: number;
  readonly totalMs: number;
  readonly opsPerSec: number;
  readonly p50Us: number;
  readonly p95Us: number;
  readonly p99Us: number;
}

function benchRouting(candidates: AccountReadModel[], iterations: number): BenchResult {
  const router = buildSmartRouter();
  const latencies: number[] = [];

  // Warmup
  for (let i = 0; i < Math.min(100, iterations); i++) {
    router.select(candidates);
  }

  const start = performance.now();
  for (let i = 0; i < iterations; i++) {
    const iterStart = performance.now();
    router.select(candidates);
    latencies.push(performance.now() - iterStart);
  }
  const totalMs = performance.now() - start;

  const sorted = [...latencies].sort((a, b) => a - b);

  return {
    candidateCount: candidates.length,
    iterations,
    totalMs: Math.round(totalMs),
    opsPerSec: Math.round(iterations / (totalMs / 1000)),
    p50Us: Math.round(percentile(sorted, 50) * 1000),
    p95Us: Math.round(percentile(sorted, 95) * 1000),
    p99Us: Math.round(percentile(sorted, 99) * 1000),
  };
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

const CANDIDATE_COUNTS = [10, 50, 100, 500] as const;
const ITERATIONS = 50_000;

console.log("\n╔══════════════════════════════════════════════════════════╗");
console.log("║       Multi-Dimensional Routing Engine Benchmark        ║");
console.log("╚══════════════════════════════════════════════════════════╝\n");

const hw = getHardwareInfo();
console.log(`  Hardware: ${hw.cpuModel} (${hw.cpuCores} cores) | ${hw.totalRamGb}GB RAM | ${hw.platform}/${hw.arch}`);
console.log(`  Node: ${process.version}`);
console.log(`  Iterations per candidate count: ${ITERATIONS.toLocaleString()}\n`);

console.log("  ┌────────────┬────────────┬──────────┬──────────┬──────────┐");
console.log("  │ Candidates │   ops/sec  │  p50 (µs)│  p95 (µs)│  p99 (µs)│");
console.log("  ├────────────┼────────────┼──────────┼──────────┼──────────┤");

for (const count of CANDIDATE_COUNTS) {
  const candidates = makeAccounts(count);
  const iterations = count <= 100 ? ITERATIONS : Math.min(ITERATIONS, 20_000);
  const result = benchRouting(candidates, iterations);

  console.log(
    `  │ ${String(result.candidateCount).padStart(10)} │ ${String(result.opsPerSec.toLocaleString()).padStart(10)} │ ${String(result.p50Us).padStart(8)} │ ${String(result.p95Us).padStart(8)} │ ${String(result.p99Us).padStart(8)} │`
  );
}

console.log("  └────────────┴────────────┴──────────┴──────────┴──────────┘");
console.log("\n  Routing engine benchmark complete.\n");
