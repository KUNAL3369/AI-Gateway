/**
 * Flamegraph Generation — captures a CPU profile under load and
 * generates a speedscope-compatible HTML flamegraph.
 *
 * Usage: npx tsx apps/gateway/src/benchmark/generate-flamegraph.ts [outputDir]
 *
 * This runs the profiling harness against a mock hot-path workload
 * to produce a .cpuprofile file and a .html flamegraph.
 *
 * Requirements: Node.js with --expose-gc for best results.
 */

import { mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { profile, generateFlamegraph, benchmarkWithProfiling, getHardwareInfo } from "./profiling-harness.js";

// ---------------------------------------------------------------------------
// Mock hot-path workload — simulates gateway request processing
// ---------------------------------------------------------------------------

async function mockGatewayRequest(): Promise<void> {
  // Simulate JSON parse/stringify cycle (serialization)
  const request = {
    model: "gpt-4",
    messages: [{ role: "user", content: "Hello" }],
    stream: false,
    temperature: 0.7,
  };
  const serialized = JSON.stringify(request);
  JSON.parse(serialized);

  // Simulate cache lookup (Map.get)
  const cache = new Map<string, string>();
  cache.set("key-1", "value-1");
  cache.get("key-1");

  // Simulate SSE chunk construction
  const chunk = `data: {"id":"chatcmpl-test","object":"chat.completion.chunk","created":${Math.floor(Date.now() / 1000)},"model":"gpt-4","choices":[{"index":0,"delta":{"content":"Hello"},"finish_reason":null}]}\n\n`;
  // Avoid unused variable warning
  void chunk.length;

  // Simulate small async delay (event loop tick)
  await new Promise<void>((resolve) => setImmediate(resolve));
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

const outputDir = process.argv[2] ?? "./flamegraph-output";

if (!existsSync(outputDir)) {
  mkdirSync(outputDir, { recursive: true });
}

console.log("\n╔══════════════════════════════════════════════════════════╗");
console.log("║            Flamegraph Generation Tool                    ║");
console.log("╚══════════════════════════════════════════════════════════╝\n");

const hw = getHardwareInfo();
console.log(`  Hardware: ${hw.cpuModel} (${hw.cpuCores} cores) | ${hw.totalRamGb}GB RAM`);
console.log(`  Node: ${process.version}`);
console.log(`  Output: ${outputDir}\n`);

// Step 1: Run benchmark with profiling
console.log("  [1/3] Running benchmark with profiling (10K iterations)...");
const benchResult = await benchmarkWithProfiling(
  "gateway-hot-path",
  mockGatewayRequest,
  10_000,
  join(outputDir, "hot-path.cpuprofile")
);

console.log(`  Throughput: ${benchResult.opsPerSec.toLocaleString()} ops/sec`);
console.log(`  Latency: p50=${benchResult.p50Ms}ms p95=${benchResult.p95Ms}ms p99=${benchResult.p99Ms}ms`);
console.log(`  Memory: heap ${benchResult.heapDeltaBytes >= 0 ? "+" : ""}${(benchResult.heapDeltaBytes / 1024).toFixed(1)}KB`);

// Step 2: Generate flamegraph HTML
if (benchResult.profilePath !== undefined) {
  console.log(`\n  [2/3] Generating flamegraph from ${benchResult.profilePath}...`);
  const htmlPath = await generateFlamegraph(
    benchResult.profilePath,
    join(outputDir, "flamegraph.html")
  );
  console.log(`  Flamegraph written to: ${htmlPath}`);
} else {
  console.log("\n  [2/3] No profile file generated (pass outputPath to enable).");
}

// Step 3: Summary
console.log("\n  [3/3] Summary");
console.log(`  ┌──────────────────────────────────────────────┐`);
console.log(`  │ Total time:     ${String(benchResult.totalMs + "ms").padStart(24)} │`);
console.log(`  │ Iterations:     ${String(benchResult.iterations.toLocaleString()).padStart(24)} │`);
console.log(`  │ Throughput:     ${String(benchResult.opsPerSec.toLocaleString() + " ops/sec").padStart(24)} │`);
console.log(`  │ GC pauses:      ${String(benchResult.gcPauses).padStart(24)} │`);
console.log(`  │ Heap delta:     ${String((benchResult.heapDeltaBytes / 1024).toFixed(1) + "KB").padStart(24)} │`);
if (benchResult.profilePath !== undefined) {
  console.log(`  │ CPU profile:    ${benchResult.profilePath.slice(-24).padStart(24)} │`);
}
console.log(`  └──────────────────────────────────────────────┘`);
console.log("\n  Open flamegraph.html in a browser to analyze the CPU profile.");
console.log("  For interactive analysis, upload .cpuprofile to https://www.speedscope.app\n");
