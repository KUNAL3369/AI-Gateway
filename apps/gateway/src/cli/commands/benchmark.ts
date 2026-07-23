import { request as undiciRequest } from "undici";

interface BenchmarkOptions {
  readonly url: string;
  readonly apiKey: string | undefined;
  readonly concurrency: number;
  readonly totalRequests: number;
  readonly model: string;
  readonly mode: "chat" | "embeddings" | "mixed";
}

interface BenchmarkResult {
  readonly totalRequests: number;
  readonly successfulRequests: number;
  readonly failedRequests: number;
  readonly totalDurationMs: number;
  readonly requestsPerSecond: number;
  readonly latencyMs: readonly number[];
  readonly p50: number;
  readonly p95: number;
  readonly p99: number;
  readonly errorRate: number;
}

/**
 * Benchmark command — performance testing for the gateway.
 *
 * Sends N concurrent requests and measures throughput, latency distribution,
 * and error rate.
 */
export async function handleBenchmark(options: Partial<BenchmarkOptions>): Promise<void> {
  const config: BenchmarkOptions = {
    url: options.url ?? "http://localhost:8787",
    apiKey: options.apiKey ?? process.env["AIGATEWAY_API_KEY"],
    concurrency: options.concurrency ?? 10,
    totalRequests: options.totalRequests ?? 100,
    model: options.model ?? "gpt-3.5-turbo",
    mode: options.mode ?? "chat"
  };

  console.log("\n🚀 AIGateway Benchmark\n");
  console.log("─".repeat(50));
  console.log(`URL:         ${config.url}`);
  console.log(`Mode:        ${config.mode}`);
  console.log(`Model:       ${config.model}`);
  console.log(`Concurrency: ${config.concurrency}`);
  console.log(`Requests:    ${config.totalRequests}`);
  console.log("─".repeat(50));

  const latencies: number[] = [];
  let successCount = 0;
  let failCount = 0;

  const startTime = Date.now();

  // Create batches of concurrent requests
  const batchSize = config.concurrency;
  const batches = Math.ceil(config.totalRequests / batchSize);

  for (let batch = 0; batch < batches; batch++) {
    const batchStart = batch * batchSize;
    const batchEnd = Math.min(batchStart + batchSize, config.totalRequests);
    const batchSizeActual = batchEnd - batchStart;

    const promises: Promise<void>[] = [];

    for (let i = 0; i < batchSizeActual; i++) {
      promises.push(
        sendRequest(config, latencies).then((success) => {
          if (success) successCount++;
          else failCount++;
        })
      );
    }

    await Promise.all(promises);

    // Progress indicator
    const progress = Math.round(((batch + 1) / batches) * 100);
    process.stdout.write(`\r  Progress: ${progress}% (${batchEnd}/${config.totalRequests})`);
  }

  const totalDurationMs = Date.now() - startTime;

  console.log("\n");

  // Calculate statistics
  const sorted = [...latencies].sort((a, b) => a - b);
  const p50 = percentile(sorted, 50);
  const p95 = percentile(sorted, 95);
  const p99 = percentile(sorted, 99);
  const requestsPerSecond = (config.totalRequests / totalDurationMs) * 1000;
  const errorRate = (failCount / config.totalRequests) * 100;

  const result: BenchmarkResult = {
    totalRequests: config.totalRequests,
    successfulRequests: successCount,
    failedRequests: failCount,
    totalDurationMs,
    requestsPerSecond,
    latencyMs: sorted,
    p50,
    p95,
    p99,
    errorRate
  };

  // Print results
  console.log("📊 Results\n");
  console.log(`Total Requests:    ${result.totalRequests}`);
  console.log(`Successful:        ${result.successfulRequests}`);
  console.log(`Failed:            ${result.failedRequests}`);
  console.log(`Duration:          ${(result.totalDurationMs / 1000).toFixed(2)}s`);
  console.log(`Requests/sec:      ${result.requestsPerSecond.toFixed(1)}`);
  console.log(`Error Rate:        ${result.errorRate.toFixed(1)}%`);
  console.log("");
  console.log("Latency Distribution:");
  console.log(`  p50:  ${p50}ms`);
  console.log(`  p95:  ${p95}ms`);
  console.log(`  p99:  ${p99}ms`);
  console.log(`  min:  ${sorted[0] ?? 0}ms`);
  console.log(`  max:  ${sorted[sorted.length - 1] ?? 0}ms`);
  console.log("");
  console.log("─".repeat(50));

  // Output as JSON if requested
  if (process.env["BENCHMARK_OUTPUT"] !== undefined) {
    const output = {
      timestamp: new Date().toISOString(),
      config,
      result: {
        ...result,
        latencyMs: undefined // don't dump raw latencies to JSON
      }
    };
    console.log("\n📄 JSON Output:");
    console.log(JSON.stringify(output, null, 2));
  }
}

async function sendRequest(
  config: BenchmarkOptions,
  latencies: number[]
): Promise<boolean> {
  const startMs = Date.now();

  try {
    const headers: Record<string, string> = {
      "content-type": "application/json"
    };

    if (config.apiKey !== undefined) {
      headers["authorization"] = `Bearer ${config.apiKey}`;
    }

    const body = createRequestBody(config);

    const response = await undiciRequest(`${config.url}/v1/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(30_000)
    });

    const latencyMs = Date.now() - startMs;
    latencies.push(latencyMs);

    return response.statusCode >= 200 && response.statusCode < 300;
  } catch {
    const latencyMs = Date.now() - startMs;
    latencies.push(latencyMs);
    return false;
  }
}

function createRequestBody(config: BenchmarkOptions): Record<string, unknown> {
  if (config.mode === "embeddings") {
    return {
      model: config.model,
      input: "Hello, this is a benchmark test."
    };
  }

  return {
    model: config.model,
    messages: [
      { role: "user", content: "Say 'hello' in one word." }
    ],
    max_tokens: 10,
    stream: false
  };
}

function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const index = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, index)] ?? 0;
}
