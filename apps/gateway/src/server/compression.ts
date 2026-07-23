/**
 * PR-024: Opt-in response compression for non-streaming JSON responses.
 *
 * Skips compression for:
 * - SSE streams (text/event-stream)
 * - WebSockets
 * - Already-compressed payloads (Content-Encoding set)
 * - Responses below the threshold size
 *
 * Supports gzip and brotli algorithms.
 * Configurable via environment variables:
 *   AIGATEWAY_COMPRESSION_ENABLED=true
 *   AIGATEWAY_COMPRESSION_THRESHOLD=1024
 *   AIGATEWAY_COMPRESSION_ALGORITHM=gzip
 *   AIGATEWAY_COMPRESSION_LEVEL=6
 */

import { gzip, brotliCompress, constants } from "node:zlib";
import { promisify } from "node:util";

const gzipAsync = promisify(gzip);
const brotliAsync = promisify(brotliCompress);

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export interface CompressionConfig {
  /** Enable compression. Default: false */
  readonly enabled: boolean;
  /** Minimum response body size in bytes to trigger compression. Default: 1024 */
  readonly thresholdBytes: number;
  /** Algorithms to try in preference order. Default: ["gzip"] */
  readonly algorithms: readonly ("gzip" | "br")[];
  /** Gzip compression level 1-9. Default: 6 */
  readonly gzipLevel: number;
  /** Brotli compression level 0-11. Default: 4 */
  readonly brotliLevel: number;
}

/**
 * Create CompressionConfig from environment variables.
 */
export function createCompressionConfig(): CompressionConfig {
  const enabled = process.env.AIGATEWAY_COMPRESSION_ENABLED === "true";
  const threshold = Number(process.env.AIGATEWAY_COMPRESSION_THRESHOLD);
  const level = Number(process.env.AIGATEWAY_COMPRESSION_LEVEL);

  const algoStr = process.env.AIGATEWAY_COMPRESSION_ALGORITHM ?? "gzip";
  const algorithms: ("gzip" | "br")[] = [];
  if (algoStr.includes("br")) algorithms.push("br");
  if (algoStr.includes("gzip")) algorithms.push("gzip");
  if (algorithms.length === 0) algorithms.push("gzip");

  return {
    enabled,
    thresholdBytes: Number.isFinite(threshold) && threshold > 0 ? threshold : 1024,
    algorithms,
    gzipLevel: Number.isFinite(level) && level >= 1 && level <= 9 ? level : 6,
    brotliLevel: Number.isFinite(level) && level >= 0 && level <= 11 ? level : 4,
  };
}

// ---------------------------------------------------------------------------
// Compression logic
// ---------------------------------------------------------------------------

/**
 * Compress a buffer using the first supported algorithm.
 * Returns the compressed buffer and the encoding name, or undefined
 * if compression failed or wasn't needed.
 */
export async function compressBody(
  body: Buffer,
  config: CompressionConfig,
  acceptEncoding?: string
): Promise<{ data: Buffer; encoding: string } | undefined> {
  if (!config.enabled) return undefined;
  if (body.length < config.thresholdBytes) return undefined;

  // Determine which algorithm the client supports
  const preferred = selectAlgorithm(acceptEncoding, config.algorithms);
  if (preferred === undefined) return undefined;

  try {
    if (preferred === "br") {
      const compressed = await brotliAsync(body, { params: { [constants.BROTLI_PARAM_QUALITY]: config.brotliLevel } });
      return { data: compressed, encoding: "br" };
    }

    // Default: gzip
    const compressed = await gzipAsync(body, { level: config.gzipLevel });
    return { data: compressed, encoding: "gzip" };
  } catch {
    // Compression failed — return undefined to send uncompressed
    return undefined;
  }
}

/**
 * Select the best algorithm based on client Accept-Encoding.
 */
function selectAlgorithm(
  acceptEncoding: string | undefined,
  supported: readonly ("gzip" | "br")[]
): "gzip" | "br" | undefined {
  if (acceptEncoding === undefined) return undefined;

  const accepted = acceptEncoding.toLowerCase();

  // Check in preference order
  for (const algo of supported) {
    if (accepted.includes(algo)) {
      return algo;
    }
  }

  return undefined;
}

/**
 * Check if a response should be compressed.
 * Returns false for SSE, WebSocket, already-compressed, etc.
 */
export function shouldCompress(
  contentType: string | undefined,
  contentEncoding: string | undefined,
  isStream: boolean
): boolean {
  // Skip if already compressed
  if (contentEncoding !== undefined && contentEncoding !== "") return false;

  // Skip SSE streams
  if (isStream) return false;
  if (contentType !== undefined && contentType.includes("text/event-stream")) return false;

  // Only compress JSON and text responses
  if (contentType === undefined) return true; // unknown content type — try compressing
  if (contentType.includes("application/json")) return true;
  if (contentType.includes("text/")) return true;

  return false;
}
