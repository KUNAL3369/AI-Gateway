/**
 * CLI HTTP Client — shared HTTP helpers for all CLI commands.
 *
 * Provides typed request/response helpers for communicating with
 * the AIGateway management API.
 */

import { request as undiciRequest } from "undici";

export interface ApiClientOptions {
  readonly baseUrl: string;
  readonly apiKey?: string | undefined;
  readonly timeoutMs?: number | undefined;
}

export interface ApiResponse<T = unknown> {
  readonly ok: boolean;
  readonly value?: T;
  readonly error?: string;
}

/**
 * Make a GET request to the gateway API.
 */
export async function apiGet<T = unknown>(
  options: ApiClientOptions,
  path: string
): Promise<ApiResponse<T>> {
  return apiRequest<T>(options, "GET", path);
}

/**
 * Make a POST request to the gateway API.
 */
export async function apiPost<T = unknown>(
  options: ApiClientOptions,
  path: string,
  body?: Record<string, unknown>
): Promise<ApiResponse<T>> {
  return apiRequest<T>(options, "POST", path, body);
}

/**
 * Make a DELETE request to the gateway API.
 */
export async function apiDelete<T = unknown>(
  options: ApiClientOptions,
  path: string
): Promise<ApiResponse<T>> {
  return apiRequest<T>(options, "DELETE", path);
}

/**
 * Make a PATCH request to the gateway API.
 */
export async function apiPatch<T = unknown>(
  options: ApiClientOptions,
  path: string,
  body?: Record<string, unknown>
): Promise<ApiResponse<T>> {
  return apiRequest<T>(options, "PATCH", path, body);
}

// ---------------------------------------------------------------------------
// Internal
// ---------------------------------------------------------------------------

async function apiRequest<T>(
  options: ApiClientOptions,
  method: string,
  path: string,
  body?: Record<string, unknown>
): Promise<ApiResponse<T>> {
  const url = `${options.baseUrl}${path}`;
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };

  if (options.apiKey !== undefined) {
    headers["authorization"] = `Bearer ${options.apiKey}`;
  }

  try {
    const response = await undiciRequest(url, {
      method: method as "GET" | "POST" | "DELETE" | "PATCH",
      headers,
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(options.timeoutMs ?? 10_000),
    });

    const responseBody = (await response.body.json()) as Record<string, unknown>;

    if (response.statusCode >= 200 && response.statusCode < 300) {
      return responseBody as unknown as ApiResponse<T>;
    }

    return {
      ok: false,
      error: String(responseBody["error"] ?? `HTTP ${response.statusCode}`),
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
}

/**
 * Resolve the gateway URL from args or environment.
 */
export function resolveGatewayUrl(url?: string): string {
  return url
    ?? process.env.AIGATEWAY_URL
    ?? process.env.AIGATEWAY_BASE_URL
    ?? "http://localhost:8787";
}

/**
 * Resolve the API key from args or environment.
 */
export function resolveApiKey(key?: string): string | undefined {
  return key
    ?? process.env.AIGATEWAY_API_KEY
    ?? process.env.AIGATEWAY_KEY;
}

/**
 * Print a formatted table of objects.
 */
export function printTable<T extends Record<string, unknown>>(
  data: readonly T[],
  columns: readonly { key: string; header: string; width?: number }[]
): void {
  if (data.length === 0) {
    console.log("  (no data)");
    return;
  }

  // Header
  const header = columns.map((c) => c.header.padEnd(c.width ?? 20)).join("  ");
  console.log(`  ${header}`);
  console.log(`  ${columns.map((c) => "─".repeat(c.width ?? 20)).join("  ")}`);

  // Rows
  for (const row of data) {
    const line = columns.map((c) => {
      const val = String(row[c.key] ?? "");
      return val.padEnd(c.width ?? 20);
    }).join("  ");
    console.log(`  ${line}`);
  }
}

/**
 * Print a success message.
 */
export function printSuccess(message: string): void {
  console.log(`  ✅ ${message}`);
}

/**
 * Print an error message and exit.
 */
export function printError(message: string): never {
  console.error(`  ❌ ${message}`);
  process.exit(1);
}

/**
 * Print a formatted JSON object.
 */
export function printJson(data: unknown): void {
  console.log(JSON.stringify(data, null, 2));
}
