/**
 * Regression Detection — compares current benchmark results against
 * a saved baseline and flags regressions.
 *
 * Usage:
 *   npx tsx apps/gateway/src/benchmark/regression-check.ts --save baseline.json
 *   npx tsx apps/gateway/src/benchmark/regression-check.ts --check baseline.json
 *
 * Or programmatically:
 *   import { checkRegression, type BenchmarkBaseline } from "./regression-check.js";
 *   const report = checkRegression(current, baseline, 0.10);
 */

import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { cpus, totalmem, platform, arch } from "node:os";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface BenchmarkBaseline {
  readonly timestamp: string;
  readonly hardware: {
    readonly cpuModel: string;
    readonly cpuCores: number;
    readonly totalRamGb: number;
    readonly platform: string;
    readonly arch: string;
    readonly nodeVersion: string;
  };
  readonly results: Readonly<Record<string, {
    readonly opsPerSec: number;
    readonly p95Ms: number;
    readonly memDeltaKb: number;
    readonly gcPauses: number;
  }>>;
}

export interface RegressionEntry {
  readonly metric: string;
  readonly current: number;
  readonly baseline: number;
  readonly changePercent: number;
  readonly verdict: "PASS" | "REGRESSION" | "IMPROVEMENT";
}

export interface RegressionReport {
  readonly passed: boolean;
  readonly regressions: readonly RegressionEntry[];
  readonly improvements: readonly RegressionEntry[];
  readonly allResults: readonly RegressionEntry[];
}

// ---------------------------------------------------------------------------
// Core comparison logic
// ---------------------------------------------------------------------------

/**
 * Compare current benchmark results against a baseline.
 *
 * @param current - Current run results (same shape as baseline.results)
 * @param baseline - Previously saved baseline
 * @param threshold - Regression threshold (0.10 = 10%). Default: 0.10
 * @returns Regression report with PASS/REGRESSION verdicts
 */
export function checkRegression(
  current: Readonly<Record<string, { opsPerSec: number; p95Ms: number; memDeltaKb: number; gcPauses: number }>>,
  baseline: BenchmarkBaseline,
  threshold: number = 0.10
): RegressionReport {
  const allResults: RegressionEntry[] = [];

  for (const [testName, baselineResult] of Object.entries(baseline.results)) {
    const currentResult = current[testName];
    if (currentResult === undefined) {
      allResults.push({
        metric: `${testName}/opsPerSec`,
        current: 0,
        baseline: baselineResult.opsPerSec,
        changePercent: -100,
        verdict: "REGRESSION",
      });
      continue;
    }

    // Check opsPerSec (higher is better — regression if current < baseline * (1 - threshold))
    const opsChange = (currentResult.opsPerSec - baselineResult.opsPerSec) / baselineResult.opsPerSec;
    allResults.push({
      metric: `${testName}/opsPerSec`,
      current: currentResult.opsPerSec,
      baseline: baselineResult.opsPerSec,
      changePercent: Math.round(opsChange * 100),
      verdict: opsChange < -threshold ? "REGRESSION" : opsChange > threshold ? "IMPROVEMENT" : "PASS",
    });

    // Check p95 latency (lower is better — regression if current > baseline * (1 + threshold))
    const p95Change = (currentResult.p95Ms - baselineResult.p95Ms) / baselineResult.p95Ms;
    allResults.push({
      metric: `${testName}/p95Ms`,
      current: currentResult.p95Ms,
      baseline: baselineResult.p95Ms,
      changePercent: Math.round(p95Change * 100),
      verdict: p95Change > threshold ? "REGRESSION" : p95Change < -threshold ? "IMPROVEMENT" : "PASS",
    });

    // Check memory delta (lower is better)
    if (baselineResult.memDeltaKb > 0) {
      const memChange = (currentResult.memDeltaKb - baselineResult.memDeltaKb) / baselineResult.memDeltaKb;
      allResults.push({
        metric: `${testName}/memDeltaKb`,
        current: currentResult.memDeltaKb,
        baseline: baselineResult.memDeltaKb,
        changePercent: Math.round(memChange * 100),
        verdict: memChange > threshold ? "REGRESSION" : memChange < -threshold ? "IMPROVEMENT" : "PASS",
      });
    }
  }

  const regressions = allResults.filter((r) => r.verdict === "REGRESSION");
  const improvements = allResults.filter((r) => r.verdict === "IMPROVEMENT");

  return {
    passed: regressions.length === 0,
    regressions,
    improvements,
    allResults,
  };
}

// ---------------------------------------------------------------------------
// Baseline I/O
// ---------------------------------------------------------------------------

export function loadBaseline(path: string): BenchmarkBaseline | undefined {
  if (!existsSync(path)) return undefined;
  return JSON.parse(readFileSync(path, "utf-8")) as BenchmarkBaseline;
}

export function saveBaseline(baseline: BenchmarkBaseline, path: string): void {
  writeFileSync(path, JSON.stringify(baseline, null, 2));
}

// ---------------------------------------------------------------------------
// CLI
// ---------------------------------------------------------------------------

function printReport(report: RegressionReport): void {
  console.log("\n  ┌────────────────────────────────────────────────────────────────────┐");
  console.log("  │                    Regression Detection Report                    │");
  console.log("  └────────────────────────────────────────────────────────────────────┘\n");

  for (const entry of report.allResults) {
    const icon = entry.verdict === "PASS" ? "✅" : entry.verdict === "IMPROVEMENT" ? "🚀" : "❌";
    const change = entry.changePercent >= 0 ? `+${entry.changePercent}%` : `${entry.changePercent}%`;
    console.log(`  ${icon} ${entry.metric.padEnd(35)} ${String(entry.current).padStart(12)} vs ${String(entry.baseline).padStart(12)} (${change})`);
  }

  console.log(`\n  Result: ${report.passed ? "✅ ALL PASSED" : `❌ ${report.regressions.length} REGRESSION(S) DETECTED`}`);
  if (report.improvements.length > 0) {
    console.log(`  Improvements: ${report.improvements.length}`);
  }
  console.log("");
}

// Run as CLI if invoked directly
if (process.argv[1]?.includes("regression-check")) {
  const args = process.argv.slice(2);
  const mode = args[0];
  const file = args[1] ?? "benchmark-baseline.json";

  if (mode === "--save") {
    console.log("  Saving baseline... (run benchmarks first, then pass results)");
    // In practice, the caller would pass their benchmark results
    // This is a placeholder for the CLI workflow
    process.exit(0);
  }

  if (mode === "--check") {
    const baseline = loadBaseline(file);
    if (baseline === undefined) {
      console.error(`  Baseline not found: ${file}`);
      process.exit(1);
    }
    console.log(`  Loaded baseline from ${file} (${baseline.timestamp})`);
    console.log("  Run benchmarks and pipe results here.");
    process.exit(0);
  }

  console.log("  Usage:");
  console.log("    npx tsx regression-check.ts --save baseline.json");
  console.log("    npx tsx regression-check.ts --check baseline.json");
}
