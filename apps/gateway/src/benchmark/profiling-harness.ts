/**
 * Profiling Harness - CPU, memory, allocation, and flamegraph generation.
 *
 * Usage:
 *   import { profile, memSnapshot, allocationTracker, generateFlamegraph } from "./profiling-harness.js";
 *
 *   // CPU profiling
 *   await profile("my-test", async () => { ... }, "./output.cpuprofile");
 *
 *   // Memory snapshot
 *   const snap = memSnapshot("before-cache");
 *
 *   // Allocation tracking
 *   const alloc = allocationTracker("cache-ops", () => { ... });
 *
 *   // Flamegraph generation
 *   await generateFlamegraph("./input.cpuprofile", "./flamegraph.html");
 */

import { writeFileSync, readFileSync } from "node:fs";
import { performance, PerformanceObserver } from "node:perf_hooks";
import { Session } from "node:inspector";
import { cpus, totalmem, platform, arch } from "node:os";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface MemorySnapshot {
  readonly label: string;
  readonly timestamp: string;
  readonly heapUsed: number;
  readonly heapTotal: number;
  readonly rss: number;
  readonly external: number;
  readonly arrayBuffers: number;
}

export interface AllocationResult<T> {
  readonly value: T;
  readonly heapDeltaBytes: number;
  readonly externalDeltaBytes: number;
  readonly durationMs: number;
}

export interface ProfileResult {
  readonly name: string;
  readonly durationMs: number;
  readonly outputPath: string;
  readonly gcPauses: number;
  readonly heapBeforeBytes: number;
  readonly heapAfterBytes: number;
  readonly heapDeltaBytes: number;
}

export interface HardwareInfo {
  readonly platform: string;
  readonly arch: string;
  readonly cpuModel: string;
  readonly cpuCores: number;
  readonly totalRamBytes: number;
  readonly totalRamGb: number;
}

export interface BenchmarkBaseline {
  readonly timestamp: string;
  readonly hardware: HardwareInfo;
  readonly nodeVersion: string;
  readonly results: Record<string, {
    readonly opsPerSec: number;
    readonly p95Ms: number;
    readonly memDeltaKb: number;
    readonly gcPauses: number;
  }>;
}

// ---------------------------------------------------------------------------
// Hardware info
// ---------------------------------------------------------------------------

export function getHardwareInfo(): HardwareInfo {
  const cpusInfo = cpus();
  const firstCpu = cpusInfo[0];
  return {
    platform: platform(),
    arch: arch(),
    cpuModel: firstCpu?.model ?? "unknown",
    cpuCores: cpusInfo.length,
    totalRamBytes: totalmem(),
    totalRamGb: Math.round(totalmem() / (1024 * 1024 * 1024) * 10) / 10
  };
}

// ---------------------------------------------------------------------------
// Memory snapshots
// ---------------------------------------------------------------------------

/**
 * Capture a point-in-time memory snapshot.
 */
export function memSnapshot(label: string): MemorySnapshot {
  const usage = process.memoryUsage();
  return {
    label,
    timestamp: new Date().toISOString(),
    heapUsed: usage.heapUsed,
    heapTotal: usage.heapTotal,
    rss: usage.rss,
    external: usage.external,
    arrayBuffers: usage.arrayBuffers
  };
}

/**
 * Compute delta between two memory snapshots.
 */
export function memDelta(
  before: MemorySnapshot,
  after: MemorySnapshot
): {
  heapDeltaBytes: number;
  rssDeltaBytes: number;
  externalDeltaBytes: number;
} {
  return {
    heapDeltaBytes: after.heapUsed - before.heapUsed,
    rssDeltaBytes: after.rss - before.rss,
    externalDeltaBytes: after.external - before.external
  };
}

// ---------------------------------------------------------------------------
// Allocation tracker
// ---------------------------------------------------------------------------

/**
 * Track heap allocations around a synchronous function execution.
 */
export function allocationTracker<T>(
  _name: string,
  fn: () => T
): AllocationResult<T> {
  // Force GC if available to get clean baseline
  if (typeof globalThis.gc === "function") {
    globalThis.gc();
  }

  const heapBefore = process.memoryUsage().heapUsed;
  const externalBefore = process.memoryUsage().external;
  const start = performance.now();

  const value = fn();

  const durationMs = performance.now() - start;
  const heapAfter = process.memoryUsage().heapUsed;
  const externalAfter = process.memoryUsage().external;

  return {
    value,
    heapDeltaBytes: heapAfter - heapBefore,
    externalDeltaBytes: externalAfter - externalBefore,
    durationMs
  };
}

/**
 * Track heap allocations around an async function execution.
 */
export async function allocationTrackerAsync<T>(
  _name: string,
  fn: () => Promise<T>
): Promise<AllocationResult<T>> {
  if (typeof globalThis.gc === "function") {
    globalThis.gc();
  }

  const heapBefore = process.memoryUsage().heapUsed;
  const externalBefore = process.memoryUsage().external;
  const start = performance.now();

  const value = await fn();

  const durationMs = performance.now() - start;
  const heapAfter = process.memoryUsage().heapUsed;
  const externalAfter = process.memoryUsage().external;

  return {
    value,
    heapDeltaBytes: heapAfter - heapBefore,
    externalDeltaBytes: externalAfter - externalBefore,
    durationMs
  };
}

// ---------------------------------------------------------------------------
// CPU profiling
// ---------------------------------------------------------------------------

/**
 * Run a function under CPU profiling and write a .cpuprofile file.
 *
 * Requires Node.js inspector support. The output can be loaded into
 * Chrome DevTools, speedscope, or flamegraph.html.
 */
export async function profile(
  name: string,
  fn: () => Promise<void> | void,
  outputPath?: string
): Promise<ProfileResult> {
  const heapBefore = process.memoryUsage().heapUsed;
  let gcPauses = 0;

  // GC monitoring
  let obs: PerformanceObserver | undefined;
  try {
    obs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.duration > 0.5) gcPauses++;
      }
    });
    obs.observe({ type: "gc", buffered: false });
  } catch {
    // --expose-gc not available
  }

  // Start inspector profiling
  const inspector = new Session();
  inspector.connect();

  await new Promise<void>((resolve) => {
    inspector.post("Profiler.enable", () => {
      inspector.post("Profiler.startProfiling", () => {
        resolve();
      });
    });
  });

  const start = performance.now();

  try {
    await fn();
  } finally {
    const durationMs = performance.now() - start;

    // Stop profiling and collect results
    const profileData = await new Promise<{
      profile: { nodes: unknown[] };
    }>((resolve) => {
      inspector.post("Profiler.stopProfiling", (_err: Error | null, result: { profile: { nodes: unknown[] } }) => {
        resolve(result);
      });
    });

    inspector.disconnect();
    if (obs) obs.disconnect();

    const heapAfter = process.memoryUsage().heapUsed;
    const file = outputPath ?? `./profile-${name}-${Date.now()}.cpuprofile`;

    writeFileSync(file, JSON.stringify(profileData.profile));

    return {
      name,
      durationMs,
      outputPath: file,
      gcPauses,
      heapBeforeBytes: heapBefore,
      heapAfterBytes: heapAfter,
      heapDeltaBytes: heapAfter - heapBefore
    };
  }
}

// ---------------------------------------------------------------------------
// Flamegraph generation (speedscope JSON format)
// ---------------------------------------------------------------------------

/**
 * Convert a .cpuprofile to a speedscope-compatible flamegraph HTML.
 *
 * If speedscope is installed globally, uses it. Otherwise generates
 * a minimal self-contained HTML flamegraph.
 */
export async function generateFlamegraph(
  inputPath: string,
  outputPath?: string
): Promise<string> {
  const raw = readFileSync(inputPath, "utf-8");
  const profile = JSON.parse(raw) as {
    nodes?: Array<{
      id: number;
      callFrame: {
        functionName: string;
        scriptName: string;
        lineNumber: number;
        columnNumber: number;
      };
      hitCount: number;
      children?: number[];
    }>;
  };

  const out = outputPath ?? inputPath.replace(/\.cpuprofile$/, ".html");

  // Build a simple flamegraph from the CPU profile
  const nodes = profile.nodes ?? [];
  const totalSamples = nodes.reduce(
    (sum, node) => sum + (node.hitCount ?? 0), 0
  );

  // Build a simplified call tree for the HTML flamegraph
  const rows: string[] = [];
  for (const node of nodes) {
    const frame = node.callFrame;
    const pct = totalSamples > 0
      ? ((node.hitCount / totalSamples) * 100).toFixed(2)
      : "0.00";
    const color = getColor(Number(pct));
    const name = `${frame.functionName || "(anonymous)"} (${frame.scriptName}:${frame.lineNumber})`;
    rows.push(
      `<div class="row" style="background:${color};width:${pct}%" title="${name}: ${pct}%">` +
      `<span>${escapeHtml(name)} ${pct}%</span></div>`
    );
  }

  const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>Flamegraph — ${inputPath}</title>
<style>
  body { font-family: monospace; margin: 0; padding: 16px; background: #1e1e1e; color: #d4d4d4; }
  h1 { font-size: 14px; margin-bottom: 8px; }
  .row { padding: 2px 4px; margin: 1px 0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; font-size: 11px; border-radius: 2px; cursor: pointer; }
  .row:hover { opacity: 0.85; filter: brightness(1.2); }
  .info { font-size: 12px; color: #888; margin-bottom: 12px; }
</style>
</head>
<body>
<h1>CPU Flamegraph</h1>
<div class="info">Source: ${escapeHtml(inputPath)} | Samples: ${totalSamples} | Nodes: ${nodes.length}</div>
${rows.join("\n")}
</body>
</html>`;

  writeFileSync(out, html);
  return out;
}

function getColor(pct: number): string {
  if (pct > 50) return "#e06666";
  if (pct > 20) return "#e69138";
  if (pct > 5) return "#6aa84f";
  if (pct > 1) return "#45818e";
  return "#3c78d8";
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

// ---------------------------------------------------------------------------
// Benchmark with full profiling
// ---------------------------------------------------------------------------

/**
 * Run a benchmark with full profiling (CPU, memory, GC, allocations).
 * Returns a structured result for comparison.
 */
export async function benchmarkWithProfiling<T>(
  name: string,
  fn: () => T | Promise<T>,
  iterations: number = 100_000,
  outputPath?: string
): Promise<{
  name: string;
  iterations: number;
  totalMs: number;
  opsPerSec: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  gcPauses: number;
  heapDeltaBytes: number;
  rssDeltaBytes: number;
  profilePath?: string | undefined;
}> {
  const snapBefore = memSnapshot(`${name}-before`);

  // GC monitoring
  let gcPauses = 0;
  const gcDurations: number[] = [];
  let obs: PerformanceObserver | undefined;
  try {
    obs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.duration > 0.5) {
          gcPauses++;
          gcDurations.push(entry.duration);
        }
      }
    });
    obs.observe({ type: "gc", buffered: false });
  } catch {
    // --expose-gc not available
  }

  // Warmup
  const warmupCount = Math.min(1_000, iterations);
  for (let i = 0; i < warmupCount; i++) {
    await fn();
  }

  // Timed run
  const latencies: number[] = [];
  const start = performance.now();

  for (let i = 0; i < iterations; i++) {
    const iterStart = performance.now();
    await fn();
    latencies.push(performance.now() - iterStart);
  }

  const totalMs = performance.now() - start;
  if (obs) obs.disconnect();

  const snapAfter = memSnapshot(`${name}-after`);
  const delta = memDelta(snapBefore, snapAfter);

  // Compute latency distribution
  const sorted = [...latencies].sort((a, b) => a - b);
  const percentile = (p: number): number => {
    const idx = Math.ceil((p / 100) * sorted.length) - 1;
    return sorted[Math.max(0, Math.min(idx, sorted.length - 1))] ?? 0;
  };

  // Write CPU profile
  let profilePath: string | undefined;
  if (outputPath !== undefined) {
    const result = await profile(name, async () => {
      for (let i = 0; i < Math.min(10_000, iterations); i++) {
        await fn();
      }
    }, outputPath);
    profilePath = result.outputPath;
  }

  const result = {
    name,
    iterations,
    totalMs: Math.round(totalMs),
    opsPerSec: Math.round(iterations / (totalMs / 1000)),
    p50Ms: Math.round(percentile(50) * 1000) / 1000,
    p95Ms: Math.round(percentile(95) * 1000) / 1000,
    p99Ms: Math.round(percentile(99) * 1000) / 1000,
    gcPauses,
    heapDeltaBytes: delta.heapDeltaBytes,
    rssDeltaBytes: delta.rssDeltaBytes,
    profilePath
  };

  // Print summary
  console.log(`\n  ${name}:`);
  console.log(`    Throughput: ${result.opsPerSec.toLocaleString()} ops/sec`);
  console.log(`    Latency:   p50=${result.p50Ms}ms  p95=${result.p95Ms}ms  p99=${result.p99Ms}ms`);
  console.log(`    Memory:    heap ${formatBytes(result.heapDeltaBytes)}  rss ${formatBytes(result.rssDeltaBytes)}`);
  console.log(`    GC:        ${result.gcPauses} pauses` +
    (gcDurations.length > 0
      ? ` (total ${gcDurations.reduce((a, b) => a + b, 0).toFixed(1)}ms)`
      : ""));
  if (profilePath !== undefined) {
    console.log(`    Profile:   ${profilePath}`);
  }

  return result;
}

function formatBytes(bytes: number): string {
  const abs = Math.abs(bytes);
  const sign = bytes < 0 ? "-" : "+";
  if (abs < 1024) return `${sign}${abs}B`;
  if (abs < 1024 * 1024) return `${sign}${(abs / 1024).toFixed(1)}KB`;
  return `${sign}${(abs / (1024 * 1024)).toFixed(1)}MB`;
}
