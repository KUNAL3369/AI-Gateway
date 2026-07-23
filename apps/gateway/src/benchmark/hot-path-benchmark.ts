/**
 * PR-023: Performance Microbenchmarks — baseline
 *
 * Run: npx tsx apps/gateway/src/benchmark/hot-path-benchmark.ts
 *
 * Each test measures 100K operations and reports throughput and GC pressure.
 * Run with --expose-gc for full GC metrics (e.g. `node --expose-gc --test ...`)
 */

import { randomUUID, createHash } from "node:crypto";
import { performance, PerformanceObserver } from "node:perf_hooks";
import { InMemoryCache } from "../cache/in-memory.js";
import { serializeStartChunk, serializeContentChunk, serializeFinishChunk, resetSSECounter, resetSSECreated, getSSECreated } from "../server/streaming.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface BenchmarkResult {
  name: string;
  totalMs: number;
  opsPerSec: number;
  gcPauses: number;
  allocDeltaKb: number;
}

const results: BenchmarkResult[] = [];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function measure(
  name: string,
  fn: () => void | Promise<void>,
  count: number = 100_000,
): BenchmarkResult {
  // Warmup
  for (let i = 0; i < 1_000; i++) fn();

  const heapBefore = process.memoryUsage().heapUsed;

  // GC monitoring
  let gcPauses = 0;
  let obs: PerformanceObserver | undefined;
  try {
    obs = new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.duration > 0.5) gcPauses++;
      }
    });
    obs.observe({ type: "gc", buffered: false });
  } catch {
    // --expose-gc not enabled, silently skip GC tracking
  }

  const start = performance.now();
  for (let i = 0; i < count; i++) fn();
  const totalMs = performance.now() - start;

  if (obs) obs.disconnect();

  const heapAfter = process.memoryUsage().heapUsed;

  const result: BenchmarkResult = {
    name,
    totalMs,
    opsPerSec: Math.round(count / (totalMs / 1000)),
    gcPauses,
    allocDeltaKb: Math.round((heapAfter - heapBefore) / 1024),
  };
  results.push(result);

  console.log(
    `  ${(name + ":").padEnd(45)} ${count} ops in ${totalMs.toFixed(1)}ms  →  ${result.opsPerSec.toLocaleString()} ops/sec  (GC: ${gcPauses})`,
  );
  return result;
}

function printSummary(): void {
  const sorted = [...results].sort((a, b) => b.opsPerSec - a.opsPerSec);
  console.log("\n" + "=".repeat(90));
  console.log("  BASELINE BENCHMARK SUMMARY (sorted by throughput)");
  console.log("=".repeat(90));
  console.log(
    "  Test".padEnd(45) +
    "Ops/sec".padStart(12) +
    "Total(ms)".padStart(10) +
    "GC".padStart(6) +
    "ΔHeap(KB)".padStart(10),
  );
  console.log("-".repeat(90));
  for (const r of sorted) {
    console.log(
      `  ${r.name.padEnd(43)} ${String(r.opsPerSec).padStart(10)} ${r.totalMs.toFixed(0).padStart(8)} ${String(r.gcPauses).padStart(5)} ${String(r.allocDeltaKb).padStart(9)}`,
    );
  }
  console.log("-".repeat(90));
}

// ---------------------------------------------------------------------------
// 1. SSE Streaming — UUID + Date.now operations
// ---------------------------------------------------------------------------

console.log("\n\x1b[1m── SSE Streaming ──\x1b[0m");

// Counters for SSE: replacing randomUUID().slice(0,8) with a counter
let sseCounter = 0;
function nextSSEId(): string {
  return `chatcmpl-${(++sseCounter).toString(36)}`;
}

// Cached timestamp that updates once per ms
let cachedCreated = Math.floor(Date.now() / 1000);
let cachedLastMs = Date.now();
function getCreated(): number {
  const now = Date.now();
  if (now !== cachedLastMs) {
    cachedLastMs = now;
    cachedCreated = Math.floor(now / 1000);
  }
  return cachedCreated;
}

// Pre-computed object template
function makeChunk(model: string): Record<string, unknown> {
  return {
    id: `chatcmpl-${randomUUID().slice(0, 8)}`,
    object: "chat.completion.chunk",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, delta: { content: "" }, finish_reason: null }],
  };
}

measure("uuid+slice(0,8) baseline", () => {
  randomUUID().slice(0, 8);
});

measure("counter+toString(36) (proposed)", () => {
  nextSSEId();
});

measure("counter reset", () => {
  sseCounter = 0;
});

measure("Date.now/1000 baseline", () => {
  Math.floor(Date.now() / 1000);
});

measure("cached created timestamp (proposed)", () => {
  getCreated();
});

measure("JSON.stringify small object", () => {
  JSON.stringify({ id: "cmpl-abc", object: "chat.completion.chunk", created: 1234567890, model: "gpt-4", choices: [{ index: 0, delta: { content: "hello" }, finish_reason: null }] });
});

measure("object literal (makeChunk)", () => {
  makeChunk("gpt-4");
});

measure("template literal `data: ${...}\\n\\n`", () => {
  `data: ${JSON.stringify({ id: "1", object: "chat.completion.chunk", created: 1234567890, model: "gpt-4", choices: [{ index: 0, delta: { role: "assistant" as const }, finish_reason: null }] })}\n\n`;
});

// Simulate full SSE chunk cycle with JSON.stringify (old approach)
let simCounter = 0;
measure("sse: JSON.stringify 3-chunk cycle (old)", () => {
  const id1 = `chatcmpl-${(++simCounter).toString(36)}`;
  const created = 1234567890;
  JSON.stringify({ id: id1, object: "chat.completion.chunk", created, model: "gpt-4", choices: [{ index: 0, delta: { role: "assistant" as const }, finish_reason: null }] });
  const id2 = `chatcmpl-${(++simCounter).toString(36)}`;
  JSON.stringify({ id: id2, object: "chat.completion.chunk", created, model: "gpt-4", choices: [{ index: 0, delta: { content: "Hello" }, finish_reason: null }] });
  const id3 = `chatcmpl-${(++simCounter).toString(36)}`;
  JSON.stringify({ id: id3, object: "chat.completion.chunk", created, model: "gpt-4", choices: [{ index: 0, delta: {}, finish_reason: "stop" }] });
});

// Direct serialization (new approach) — one function call per chunk, no temporary objects
measure("sse: direct serialization start chunk", () => {
  serializeStartChunk("gpt-4");
});

measure("sse: direct serialization content chunk", () => {
  serializeContentChunk("gpt-4", "Hello, how are you?");
});

measure("sse: direct serialization content (long text)", () => {
  serializeContentChunk("gpt-4", "Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam.");
});

measure("sse: direct serialization finish chunk", () => {
  serializeFinishChunk("gpt-4", "stop");
});

// Full 3-chunk cycle with direct serialization
measure("sse: direct 3-chunk cycle (new)", () => {
  serializeStartChunk("gpt-4");
  serializeContentChunk("gpt-4", "Hello");
  serializeFinishChunk("gpt-4", "stop");
});

// ---------------------------------------------------------------------------
// 2. Cache Key Generation — SHA-256 vs FNV-1a
// ---------------------------------------------------------------------------

console.log("\n\x1b[1m── Cache Key Generation ──\x1b[0m");

const testMessages = [
  { role: "system" as const, content: "You are a helpful assistant." },
  { role: "user" as const, content: "What is the capital of France?" },
  { role: "assistant" as const, content: "The capital of France is Paris." },
  { role: "user" as const, content: "Tell me more about its history." },
];
const testParams = { temperature: 0.7, max_tokens: 500, top_p: 1.0, frequency_penalty: 0.0 };

measure("sha256 create+digest baseline", () => {
  createHash("sha256").update("test").digest("hex");
});

measure("sha256 generateKey (current)", () => {
  const h = createHash("sha256");
  h.update("gpt-4");
  h.update(JSON.stringify(testMessages));
  h.update(JSON.stringify(testParams));
  h.digest("hex");
});

measure("sha256 large messages", () => {
  const big = Array.from({ length: 50 }, (_, i) => ({
    role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
    content: `Message number ${i} with some padding text to make the content longer.`,
  }));
  const h = createHash("sha256");
  h.update("gpt-4");
  h.update(JSON.stringify(big));
  h.digest("hex");
});

// FNV-1a hash
function fnv1a(str: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

measure("fnv1a hash with input (proposed)", () => {
  fnv1a("gpt-4-" + JSON.stringify(testMessages) + "-" + JSON.stringify(testParams));
});

measure("fnv1a large messages (proposed)", () => {
  const big = Array.from({ length: 50 }, (_, i) => ({
    role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
    content: `Message number ${i} with some padding text to make the content longer.`,
  }));
  fnv1a("gpt-4-" + JSON.stringify(big));
});

measure("JSON.stringify messages", () => {
  JSON.stringify(testMessages);
});

measure("JSON.stringify params", () => {
  JSON.stringify(testParams);
});

// New: incremental SHA-256 with smart message sampling
// Only hashes role + content length + first 16 chars per message
measure("sha256 incremental (optimized)", () => {
  const h = createHash("sha256");
  h.update("gpt-4");
  h.update("|");
  h.update(String(testMessages.length));
  h.update("|");
  for (const msg of testMessages) {
    h.update(msg.role);
    h.update(":");
    h.update(String(msg.content.length));
    h.update(":");
    h.update(msg.content.slice(0, 16));
    h.update("|");
  }
  h.update("|params:");
  for (const k of Object.keys(testParams)) {
    h.update(k);
    h.update("=");
    h.update(String((testParams as Record<string, unknown>)[k]));
    h.update(";");
  }
  h.digest("hex").slice(0, 24);
});

measure("sha256 incremental large (optimized)", () => {
  const big = Array.from({ length: 50 }, (_, i) => ({
    role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
    content: `Message number ${i} with some padding text to make the content longer.`,
  }));
  const h = createHash("sha256");
  h.update("gpt-4|");
  h.update(String(big.length));
  h.update("|");
  for (const msg of big) {
    h.update(msg.role);
    h.update(":" + msg.content.length + ":" + msg.content.slice(0, 16) + "|");
  }
  h.digest("hex").slice(0, 24);
});

// Hybrid approach: full JSON.stringify for small (<5 msgs), sampling for large
measure("sha256 hybrid small (optimized)", () => {
  const h = createHash("sha256");
  h.update("gpt-4|4|" + JSON.stringify(testMessages));
  h.update("|p:");
  for (const k of Object.keys(testParams)) {
    h.update(k + "=" + String((testParams as Record<string, unknown>)[k]) + ";");
  }
  h.digest("hex").slice(0, 24);
});

measure("sha256 hybrid large (optimized)", () => {
  const big = Array.from({ length: 50 }, (_, i) => ({
    role: (i % 2 === 0 ? "user" : "assistant") as "user" | "assistant",
    content: `Message number ${i} with some padding text to make the content longer.`,
  }));
  const h = createHash("sha256");
  let totalLen = 0;
  for (let i = 0; i < 3; i++) totalLen += big[i]!.content.length;
  h.update("gpt-4|50|" + totalLen + "|");
  for (let i = 0; i < 3; i++) h.update(JSON.stringify(big[i]!) + "|");
  for (let i = 48; i < 50; i++) h.update(JSON.stringify(big[i]!) + "|");
  h.digest("hex").slice(0, 24);
});

// ---------------------------------------------------------------------------
// 3. Date/Timestamp operations
// ---------------------------------------------------------------------------

console.log("\n\x1b[1m── Date/Timestamp Operations ──\x1b[0m");

measure("new Date()", () => {
  new Date();
});

measure("Date.now()", () => {
  Date.now();
});

measure("new Date().toISOString()", () => {
  new Date().toISOString();
});

// ---------------------------------------------------------------------------
// 4. Object & Spread overhead
// ---------------------------------------------------------------------------

console.log("\n\x1b[1m── Object Operations ──\x1b[0m");

const baseCtx = { requestId: "req-123", timestamp: "2024-01-01T00:00:00Z", stream: false, model: "gpt-4" };

measure("simple object literal", () => {
  ({ a: 1, b: "hello", c: true });
});

measure("spread one property", () => {
  ({ ...baseCtx, provider: "openai" });
});

measure("conditional spread (2 optional fields)", () => {
  ({ ...baseCtx, ...(true ? { provider: "openai" } : {}), ...(false ? { account: "acc-1" } : {}) });
});

// ---------------------------------------------------------------------------
// 5. Event publishing overhead
// ---------------------------------------------------------------------------

console.log("\n\x1b[1m── Event Publishing Overhead ──\x1b[0m");

measure("randomUUID() alone", () => {
  randomUUID();
});

measure("randomUUID().slice(0,12)", () => {
  randomUUID().slice(0, 12);
});

measure("create event object (UUID + Date)", () => {
  ({
    id: randomUUID(),
    name: "CircuitSuccessRecorded",
    occurredAt: new Date(),
    payload: { accountId: "acc-1", successCount: 1, consecutiveSuccesses: 1 },
  });
});

// Optimized: no event publishing for happy path
measure("inline inc (no event): +1", () => {
  let count = 0;
  count++;
  let successes = 1;
  successes > 1 ? null : null; // condition
});

// Cost of Date.now() on happy path
measure("Date.now() in recordSuccess", () => {
  const now = Date.now();
  (() => { const _ = now; })();
});

// ---------------------------------------------------------------------------
// 6. JSON parse / stringify hot path
// ---------------------------------------------------------------------------

console.log("\n\x1b[1m── JSON Operations ──\x1b[0m");

const cachedResponse = JSON.stringify({
  id: "chatcmpl-abc123",
  object: "chat.completion",
  created: 1234567890,
  model: "gpt-4",
  choices: [{ index: 0, message: { role: "assistant", content: "Hello, world!" }, finish_reason: "stop" }],
  usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
});

measure("JSON.parse cached response", () => {
  JSON.parse(cachedResponse);
});

measure("JSON.stringify cached response", () => {
  JSON.stringify(cachedResponse);
});

// ---------------------------------------------------------------------------
// 7. InMemoryCache baseline (if available)
// ---------------------------------------------------------------------------

console.log("\n\x1b[1m── InMemory Cache (via dist) ──\x1b[0m");

async function benchmarkCache(): Promise<void> {
  const cache = new InMemoryCache<string>(10_000, 300_000);

  // Pre-populate 1000 entries
  for (let i = 0; i < 1000; i++) {
    await cache.set(`key:${i}`, `value:${i}`, { ttlMs: 300_000 });
  }

  const getCount = 100_000;
  const start = performance.now();
  for (let i = 0; i < getCount; i++) {
    await cache.get(`key:${i % 1000}`);
  }
  const elapsed = performance.now() - start;
  console.log(`  cache.get (hit, 1K pool, ${getCount} ops):  ${elapsed.toFixed(1)}ms  →  ${Math.round(getCount / (elapsed / 1000)).toLocaleString()} ops/sec`);

  const missStart = performance.now();
  for (let i = 0; i < getCount; i++) {
    await cache.get(`missing:${i}`);
  }
  const missElapsed = performance.now() - missStart;
  console.log(`  cache.get (miss, ${getCount} ops):  ${missElapsed.toFixed(1)}ms  →  ${Math.round(getCount / (missElapsed / 1000)).toLocaleString()} ops/sec`);

  // Set benchmark
  const setCount = 50_000;
  const setStart = performance.now();
  for (let i = 0; i < setCount; i++) {
    await cache.set(`new:${i}`, `value:${i}`, { ttlMs: 300_000 });
  }
  const setElapsed = performance.now() - setStart;
  console.log(`  cache.set (${setCount} ops):  ${setElapsed.toFixed(1)}ms  →  ${Math.round(setCount / (setElapsed / 1000)).toLocaleString()} ops/sec`);

  await cache.clear();
}

// ---------------------------------------------------------------------------
// Run
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  await benchmarkCache();
  printSummary();
}

main().catch(console.error);
