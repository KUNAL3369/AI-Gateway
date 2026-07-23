/**
 * CLI Command: metrics
 *
 * Display gateway metrics and performance data.
 *
 * Usage:
 *   aigateway metrics [--url <gateway-url>] [--format table|json]
 */

import {
  apiGet,
  resolveGatewayUrl,
  resolveApiKey,
  printTable,
  printError,
  printJson,
} from "./http-client.js";

export async function handleMetrics(args: string[]): Promise<void> {
  const url = resolveGatewayUrl(extractArg(args, "--url"));
  const apiKey = resolveApiKey(extractArg(args, "--key"));
  const format = extractArg(args, "--format") ?? "table";

  const response = await apiGet<MetricsData>(
    { baseUrl: url, apiKey },
    "/metrics"
  );

  if (!response.ok) {
    printError(response.error ?? "Failed to fetch metrics");
  }

  const metrics = response.value;

  if (format === "json") {
    printJson(metrics);
    return;
  }

  console.log("\n📊 AIGateway Metrics\n");
  console.log("─".repeat(60));

  if (metrics?.requests !== undefined) {
    const req = metrics.requests;
    console.log("Requests:");
    console.log(`  Total:      ${formatNumber(req.total)}`);
    console.log(`  Success:    ${formatNumber(req.success)}`);
    console.log(`  Errors:     ${formatNumber(req.errors)}`);
    console.log(`  Error Rate: ${req.total > 0 ? ((req.errors / req.total) * 100).toFixed(2) : "0"}%`);
  }

  if (metrics?.latency !== undefined) {
    const lat = metrics.latency;
    console.log("\nLatency:");
    console.log(`  p50:  ${lat.p50.toFixed(1)}ms`);
    console.log(`  p95:  ${lat.p95.toFixed(1)}ms`);
    console.log(`  p99:  ${lat.p99.toFixed(1)}ms`);
    console.log(`  avg:  ${lat.avg.toFixed(1)}ms`);
  }

  if (metrics?.providers !== undefined) {
    console.log("\nProviders:");
    const providers = Object.entries(metrics.providers);
    if (providers.length === 0) {
      console.log("  (no data)");
    } else {
      for (const [id, data] of providers) {
        const p = data as Record<string, unknown>;
        console.log(
          `  ${id}: ${formatNumber(p["requests"] as number ?? 0)} requests, ` +
          `${(p["avgLatency"] as number ?? 0).toFixed(0)}ms avg`
        );
      }
    }
  }

  if (metrics?.cache !== undefined) {
    const cache = metrics.cache;
    const hitRate = cache.hits + cache.misses > 0
      ? ((cache.hits / (cache.hits + cache.misses)) * 100).toFixed(1)
      : "0";
    console.log("\nCache:");
    console.log(`  Hits:     ${formatNumber(cache.hits)}`);
    console.log(`  Misses:   ${formatNumber(cache.misses)}`);
    console.log(`  Hit Rate: ${hitRate}%`);
  }

  console.log("─".repeat(60));
  console.log("");
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface MetricsData {
  readonly requests?: {
    readonly total: number;
    readonly success: number;
    readonly errors: number;
  };
  readonly latency?: {
    readonly p50: number;
    readonly p95: number;
    readonly p99: number;
    readonly avg: number;
  };
  readonly providers?: Record<string, Record<string, unknown>>;
  readonly cache?: {
    readonly hits: number;
    readonly misses: number;
  };
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatNumber(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function extractArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}
