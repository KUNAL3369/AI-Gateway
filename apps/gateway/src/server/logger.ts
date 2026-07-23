/**
 * Structured logger configuration for AIGateway.
 *
 * Provides:
 * - JSON-formatted Pino logger with service metadata
 * - Secret redaction to prevent API key leakage
 * - Request context logger with correlation ID and trace ID
 * - Consistent log fields across all components
 */

import { randomUUID } from "node:crypto";
import type { FastifyInstance, FastifyRequest } from "fastify";
import pino from "pino";

// ---------------------------------------------------------------------------
// Gateway logger configuration
// ---------------------------------------------------------------------------

export interface GatewayLoggerOptions {
  /** Log level (default: from AIGATEWAY_LOG_LEVEL env or "info") */
  readonly level?: string;
  /** Service name (default: "aigateway") */
  readonly serviceName?: string;
  /** Additional field paths to redact */
  readonly redactionPaths?: readonly string[];
}

/**
 * Create a Pino logger configuration for Fastify.
 *
 * Features:
 * - JSON format (default Pino behavior)
 * - Base fields: service name, version
 * - Secret redaction: API keys, authorization headers, key hashes
 * - String level labels for readability
 */
export function createGatewayLogger(
  options?: GatewayLoggerOptions
): pino.LoggerOptions {
  const level = options?.level ?? process.env.AIGATEWAY_LOG_LEVEL ?? "info";
  const serviceName = options?.serviceName ?? "aigateway";

  const defaultRedactions = [
    "*.apiKey",
    "*.api_key",
    "*.keyHash",
    "*.key_hash",
    "*.authorization",
    "*.token",
    "*.secret",
  ];

  const redactions = options?.redactionPaths !== undefined
    ? [...defaultRedactions, ...options.redactionPaths]
    : defaultRedactions;

  return {
    level,
    base: {
      service: serviceName,
    },
    redact: {
      paths: redactions,
      censor: "[REDACTED]",
    },
    formatters: {
      level: (label: string) => ({ level: label }),
    },
    timestamp: pino.stdTimeFunctions.isoTime,
  };
}

// ---------------------------------------------------------------------------
// Request context logger
// ---------------------------------------------------------------------------

/**
 * Create a child logger enriched with request context fields.
 *
 * Fields added:
 * - requestId: from Fastify request ID plugin
 * - correlationId: from X-Correlation-Id header or auto-generated
 * - traceId: from OTel active span (if available)
 * - clientIp: remote address
 */
export function createRequestContextLogger(
  request: FastifyRequest,
  _fastify: FastifyInstance
): pino.Logger {
  const requestId = extractRequestId(request);
  const correlationId = extractCorrelationId(request);
  const traceId = extractTraceId();
  const clientIp = request.ip;

  return request.log.child({
    requestId,
    correlationId,
    traceId,
    clientIp,
  }) as unknown as pino.Logger;
}

// ---------------------------------------------------------------------------
// Field extractors
// ---------------------------------------------------------------------------

function extractRequestId(request: FastifyRequest): string {
  // Fastify request-id plugin attaches this
  const req = request as unknown as Record<string, unknown>;
  return (req.requestId as string) ?? "unknown";
}

function extractCorrelationId(request: FastifyRequest): string {
  // Read from header or generate
  const header = request.headers["x-correlation-id"];
  if (typeof header === "string" && header.length > 0) {
    return header;
  }
  return `corr-${randomUUID().slice(0, 12)}`;
}

function extractTraceId(): string | undefined {
  // Try to read from OTel context if available
  try {
    // Dynamic import to avoid hard dependency when OTel is not configured
    const { trace } = require("@opentelemetry/api") as {
      trace: { getActiveSpan: () => { spanContext: () => { traceId: string } } | undefined };
    };
    const span = trace.getActiveSpan();
    if (span !== undefined) {
      return span.spanContext().traceId;
    }
  } catch {
    // OTel not available — return undefined
  }
  return undefined;
}

// ---------------------------------------------------------------------------
// Correlation ID helpers (for use in plugins)
// ---------------------------------------------------------------------------

/**
 * Extract or generate a correlation ID from request headers.
 * Used by the request ID plugin to attach to the request object.
 */
export function resolveCorrelationId(request: FastifyRequest): string {
  const header = request.headers["x-correlation-id"];
  if (typeof header === "string" && header.length > 0) {
    return header;
  }
  return `corr-${randomUUID().slice(0, 12)}`;
}

/**
 * Extract trace ID from the current OTel span context.
 * Returns undefined if OTel is not configured or no span is active.
 */
export function resolveTraceId(): string | undefined {
  return extractTraceId();
}
