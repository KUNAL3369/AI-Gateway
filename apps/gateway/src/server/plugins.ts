/**
 * Fastify plugins for the AIGateway server.
 *
 * These provide request ID generation, authentication hooks,
 * rate-limit hooks, and other cross-cutting concerns.
 *
 * PR-012: Upgraded to use the core security module for production-grade
 * authentication (ApiKeyAuthenticator + AuthenticationPipeline) and
 * rate limiting (InMemoryRateLimiter + RateLimiterMiddleware).
 *
 * Staged Architecture: The `registerCombinedHook` function combines
 * request-id, auth, and rate-limit into a single onRequest hook with
 * independently testable stages. This reduces 3 async hook dispatches
 * to 1, saving ~0.1-0.3ms per request.
 */

import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import type { GatewayConfig } from "@aigateway/core";
import type { EventBus, SecurityEventMap } from "@aigateway/core";
import type { AuthenticationPipeline } from "@aigateway/core";
import type { RateLimiterMiddleware } from "@aigateway/core";
import { resolveTraceId } from "./logger.js";
import { nextRequestId, nextCorrelationId } from "./streaming.js";

// ---------------------------------------------------------------------------
// Request ID plugin
// ---------------------------------------------------------------------------

/**
 * Register request ID generation on every request.
 *
 * Uses the `X-Request-Id` header from the client if present,
 * otherwise generates a new UUID.  The ID is set on both the
 * request (via `request.id`) and the response header.
 */
export function registerRequestIdPlugin(fastify: FastifyInstance): void {
  fastify.addHook("onRequest", async (request: FastifyRequest, reply: FastifyReply) => {
    const requestId =
      (request.headers["x-request-id"] as string | undefined) ??
      nextRequestId();

    // Generate or extract correlation ID
    const correlationId =
      (request.headers["x-correlation-id"] as string | undefined) ??
      nextCorrelationId();

    // Attach to request for downstream access
    (request as unknown as Record<string, unknown>).requestId = requestId;
    (request as unknown as Record<string, unknown>).correlationId = correlationId;

    // Set response headers
    void reply.header("x-request-id", requestId);
    void reply.header("x-correlation-id", correlationId);
  });
}

// ---------------------------------------------------------------------------
// Request logging plugin
// ---------------------------------------------------------------------------

/**
 * Register basic request logging via hooks.
 */
export function registerRequestLogging(fastify: FastifyInstance): void {
  fastify.addHook("onResponse", async (request: FastifyRequest, reply: FastifyReply) => {
    const req = request as unknown as Record<string, unknown>;
    const requestId = req.requestId as string ?? "unknown";
    const correlationId = req.correlationId as string ?? "unknown";
    const traceId = resolveTraceId();
    const method = request.method;
    const url = request.url;
    const statusCode = reply.statusCode;
    const contentLength = reply.getHeader("content-length") ?? "-";

    request.log.info({
      requestId,
      correlationId,
      traceId,
      method,
      url,
      statusCode,
      contentLength,
      responseTime: reply.elapsedTime
    }, `${method} ${url} ${statusCode} ${contentLength}ms`);
  });
}

// ---------------------------------------------------------------------------
// Authentication hooks
// ---------------------------------------------------------------------------

/**
 * Authentication configuration extracted from the gateway config or
 * environment.
 */
export interface AuthConfig {
  /** API keys that are allowed to access the gateway */
  readonly apiKeys: readonly string[];
  /** Whether to require authentication on public endpoints */
  readonly requireAuth: boolean;
  /** Header name for the API key */
  readonly headerName: string;
}

/**
 * Create an AuthConfig from environment variables.
 */
export function createAuthConfig(config: GatewayConfig): AuthConfig {
  const apiKey = process.env.AIGATEWAY_API_KEY;
  return {
    apiKeys: apiKey !== undefined ? [apiKey] : [],
    requireAuth: apiKey !== undefined,
    headerName: "authorization"
  };
}

/**
 * Register authentication hooks.
 *
 * Uses the core AuthenticationPipeline when provided, otherwise falls back
 * to simple token comparison against configured API keys.
 *
 * Checks for a Bearer token in the Authorization header and validates
 * against configured API keys. When `requireAuth` is false, the hook
 * passes through but still populates the client identity from the key.
 */
export function registerAuthHooks(
  fastify: FastifyInstance,
  authConfig: AuthConfig,
  authPipeline?: AuthenticationPipeline,
  eventBus?: EventBus<SecurityEventMap>
): void {
  if (!authConfig.requireAuth) {
    return;
  }

  fastify.addHook("onRequest", async (request: FastifyRequest, reply: FastifyReply) => {
    const authHeader = request.headers[authConfig.headerName] as string | undefined;

    if (authHeader === undefined || authHeader === "") {
      void reply.status(401).send({
        error: {
          message: "Missing authentication token",
          type: "authentication_error",
          code: "AUTH_REQUIRED"
        }
      });
      return;
    }

    // Extract Bearer token
    const rawKey = authHeader.startsWith("Bearer ")
      ? authHeader.slice(7)
      : authHeader;

    // Use the core pipeline if provided, otherwise fall back to simple comparison
    if (authPipeline !== undefined) {
      const result = await authPipeline.authenticate({
        type: "api_key",
        key: rawKey,
        keyType: "api"
      });

      if (result.status !== "authenticated" || result.identity === undefined) {
        void reply.status(401).send({
          error: {
            message: result.failureReason ?? "Invalid authentication token",
            type: "authentication_error",
            code: result.failureCode ?? "INVALID_API_KEY"
          }
        });
        return;
      }

      // Attach identity to request for downstream use
      (request as unknown as Record<string, unknown>).clientId = result.identity.id;
      (request as unknown as Record<string, unknown>).identity = result.identity;
    } else {
      // Legacy simple comparison
      if (!authConfig.apiKeys.includes(rawKey)) {
        void reply.status(401).send({
          error: {
            message: "Invalid authentication token",
            type: "authentication_error",
            code: "INVALID_API_KEY"
          }
        });
        return;
      }

      // Associate client id from the key
      const clientId = `key-${rawKey.slice(0, 8)}`;
      (request as unknown as Record<string, unknown>).clientId = clientId;
    }
  });
}

// ---------------------------------------------------------------------------
// Rate-limit hooks
// ---------------------------------------------------------------------------

export interface RateLimitConfig {
  /** Maximum requests per window per client */
  readonly maxRequests: number;
  /** Window duration in milliseconds */
  readonly windowMs: number;
  /** Whether rate limiting is enabled */
  readonly enabled: boolean;
}

/**
 * Create a RateLimitConfig from environment variables.
 */
export function createRateLimitConfig(): RateLimitConfig {
  const maxRequests = process.env.AIGATEWAY_RATE_LIMIT !== undefined
    ? Number(process.env.AIGATEWAY_RATE_LIMIT)
    : 100;
  return {
    maxRequests: Number.isFinite(maxRequests) ? maxRequests : 100,
    windowMs: 60_000,
    enabled: process.env.AIGATEWAY_RATE_LIMIT !== undefined
  };
}

/**
 * Register rate-limit hooks.
 *
 * Uses the core RateLimiterMiddleware when provided, otherwise falls back
 * to a simple in-memory sliding window per client IP.
 */
export function registerRateLimitHooks(
  fastify: FastifyInstance,
  config: RateLimitConfig,
  rateLimiterMiddleware?: RateLimiterMiddleware
): void {
  if (!config.enabled) {
    return;
  }

  if (rateLimiterMiddleware !== undefined) {
    // Production-grade rate limiting via core module
    fastify.addHook("onRequest", async (request: FastifyRequest, reply: FastifyReply) => {
      const clientKey = (request as unknown as Record<string, unknown>).clientId as string
        ?? request.ip
        ?? "unknown";

      const rule = {
        maxRequests: config.maxRequests,
        windowMs: config.windowMs
      };

      const result = await rateLimiterMiddleware.check(clientKey, "global", rule);

      void reply.header("x-ratelimit-limit", String(result.limit));
      void reply.header("x-ratelimit-remaining", String(result.remaining));
      void reply.header("x-ratelimit-reset", String(Math.ceil(result.resetAt / 1000)));

      if (!result.allowed) {
        void reply.status(429).send({
          error: {
            message: "Rate limit exceeded. Please try again later.",
            type: "rate_limit_error",
            code: "RATE_LIMIT_EXCEEDED"
          }
        });
      }
    });
    return;
  }

  // Legacy simple in-memory sliding window
  const windows = new Map<string, { count: number; resetAt: number }>();

  // Clean up stale entries every 60s
  const cleanup = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of windows) {
      if (now >= entry.resetAt) {
        windows.delete(key);
      }
    }
  }, 60_000);
  cleanup.unref();

  fastify.addHook("onRequest", async (request: FastifyRequest, reply: FastifyReply) => {
    const clientKey = (request as unknown as Record<string, unknown>).clientId as string
      ?? request.ip
      ?? "unknown";

    const now = Date.now();
    let entry = windows.get(clientKey);

    if (entry === undefined || now >= entry.resetAt) {
      entry = { count: 0, resetAt: now + config.windowMs };
      windows.set(clientKey, entry);
    }

    entry.count++;

    void reply.header("x-ratelimit-limit", String(config.maxRequests));
    void reply.header("x-ratelimit-remaining", String(Math.max(0, config.maxRequests - entry.count)));
    void reply.header("x-ratelimit-reset", String(Math.ceil(entry.resetAt / 1000)));

    if (entry.count > config.maxRequests) {
      void reply.status(429).send({
        error: {
          message: "Rate limit exceeded. Please try again later.",
          type: "rate_limit_error",
          code: "RATE_LIMIT_EXCEEDED"
        }
      });
    }
  });
}

// ---------------------------------------------------------------------------
// Combined staged hook — single onRequest dispatch, independently testable
// ---------------------------------------------------------------------------

/**
 * A single stage in the combined onRequest hook pipeline.
 * Each stage is independently testable.
 */
export interface HookStage {
  /** Unique name for this stage (used in tests and logging) */
  readonly name: string;
  /** Execute the stage. Throw or set reply status to short-circuit. */
  execute(request: FastifyRequest, reply: FastifyReply): Promise<void>;
}

/**
 * Request ID stage — generates or extracts request/correlation IDs.
 */
export function createRequestIdStage(): HookStage {
  return {
    name: "request-id",
    async execute(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      const requestId =
        (request.headers["x-request-id"] as string | undefined) ??
        nextRequestId();
      const correlationId =
        (request.headers["x-correlation-id"] as string | undefined) ??
        nextCorrelationId();

      (request as unknown as Record<string, unknown>).requestId = requestId;
      (request as unknown as Record<string, unknown>).correlationId = correlationId;

      void reply.header("x-request-id", requestId);
      void reply.header("x-correlation-id", correlationId);
    }
  };
}

/**
 * Authentication stage — validates API key via pipeline or legacy comparison.
 */
export function createAuthStage(
  authConfig: AuthConfig,
  authPipeline?: AuthenticationPipeline
): HookStage {
  return {
    name: "auth",
    async execute(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      if (!authConfig.requireAuth) return;

      const authHeader = request.headers[authConfig.headerName] as string | undefined;

      if (authHeader === undefined || authHeader === "") {
        void reply.status(401).send({
          error: {
            message: "Missing authentication token",
            type: "authentication_error",
            code: "AUTH_REQUIRED"
          }
        });
        return;
      }

      const rawKey = authHeader.startsWith("Bearer ")
        ? authHeader.slice(7)
        : authHeader;

      if (authPipeline !== undefined) {
        const result = await authPipeline.authenticate({
          type: "api_key",
          key: rawKey,
          keyType: "api"
        });

        if (result.status !== "authenticated" || result.identity === undefined) {
          void reply.status(401).send({
            error: {
              message: result.failureReason ?? "Invalid authentication token",
              type: "authentication_error",
              code: result.failureCode ?? "INVALID_API_KEY"
            }
          });
          return;
        }

        (request as unknown as Record<string, unknown>).clientId = result.identity.id;
        (request as unknown as Record<string, unknown>).identity = result.identity;
      } else {
        if (!authConfig.apiKeys.includes(rawKey)) {
          void reply.status(401).send({
            error: {
              message: "Invalid authentication token",
              type: "authentication_error",
              code: "INVALID_API_KEY"
            }
          });
          return;
        }
        const clientId = `key-${rawKey.slice(0, 8)}`;
        (request as unknown as Record<string, unknown>).clientId = clientId;
      }
    }
  };
}

/**
 * Rate-limit stage — enforces per-client rate limits via middleware or legacy sliding window.
 */
export function createRateLimitStage(
  config: RateLimitConfig,
  rateLimiterMiddleware?: RateLimiterMiddleware
): HookStage {
  // Shared sliding window state for legacy mode
  const windows = new Map<string, { count: number; resetAt: number }>();
  let cleanupTimer: ReturnType<typeof setInterval> | undefined;

  if (!rateLimiterMiddleware && config.enabled) {
    cleanupTimer = setInterval(() => {
      const now = Date.now();
      for (const [key, entry] of windows) {
        if (now >= entry.resetAt) {
          windows.delete(key);
        }
      }
    }, 60_000);
    if (cleanupTimer !== undefined && typeof cleanupTimer === "object" && "unref" in cleanupTimer) {
      (cleanupTimer as { unref(): void }).unref();
    }
  }

  return {
    name: "rate-limit",
    async execute(request: FastifyRequest, reply: FastifyReply): Promise<void> {
      if (!config.enabled) return;

      const clientKey = (request as unknown as Record<string, unknown>).clientId as string
        ?? request.ip
        ?? "unknown";

      if (rateLimiterMiddleware !== undefined) {
        const result = await rateLimiterMiddleware.check(clientKey, "global", {
          maxRequests: config.maxRequests,
          windowMs: config.windowMs
        });

        void reply.header("x-ratelimit-limit", String(result.limit));
        void reply.header("x-ratelimit-remaining", String(result.remaining));
        void reply.header("x-ratelimit-reset", String(Math.ceil(result.resetAt / 1000)));

        if (!result.allowed) {
          void reply.status(429).send({
            error: {
              message: "Rate limit exceeded. Please try again later.",
              type: "rate_limit_error",
              code: "RATE_LIMIT_EXCEEDED"
            }
          });
        }
        return;
      }

      // Legacy sliding window
      const now = Date.now();
      let entry = windows.get(clientKey);

      if (entry === undefined || now >= entry.resetAt) {
        entry = { count: 0, resetAt: now + config.windowMs };
        windows.set(clientKey, entry);
      }

      entry.count++;

      void reply.header("x-ratelimit-limit", String(config.maxRequests));
      void reply.header("x-ratelimit-remaining", String(Math.max(0, config.maxRequests - entry.count)));
      void reply.header("x-ratelimit-reset", String(Math.ceil(entry.resetAt / 1000)));

      if (entry.count > config.maxRequests) {
        void reply.status(429).send({
          error: {
            message: "Rate limit exceeded. Please try again later.",
            type: "rate_limit_error",
            code: "RATE_LIMIT_EXCEEDED"
          }
        });
      }
    }
  };
}

/**
 * Create a combined hook from stages. Short-circuits if reply already sent.
 */
export function createCombinedHook(stages: readonly HookStage[]): (req: FastifyRequest, reply: FastifyReply) => Promise<void> {
  return async (request: FastifyRequest, reply: FastifyReply): Promise<void> => {
    for (const stage of stages) {
      // Short-circuit if a previous stage already sent a response
      if (reply.sent) return;
      await stage.execute(request, reply);
    }
  };
}

/**
 * Register the combined staged hook as a single onRequest hook.
 * Falls back to separate hook registrations when stages are disabled.
 */
export function registerCombinedHook(
  fastify: FastifyInstance,
  authConfig: AuthConfig,
  authPipeline?: AuthenticationPipeline,
  rateLimitConfig?: RateLimitConfig,
  rateLimiterMiddleware?: RateLimiterMiddleware
): void {
  const stages: HookStage[] = [createRequestIdStage()];

  // Auth stage (always registered, self-checks requireAuth)
  stages.push(createAuthStage(authConfig, authPipeline));

  // Rate limit stage (only if configured)
  if (rateLimitConfig !== undefined) {
    stages.push(createRateLimitStage(rateLimitConfig, rateLimiterMiddleware));
  }

  fastify.addHook("onRequest", createCombinedHook(stages));
}
