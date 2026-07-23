/**
 * API route handlers for the AIGateway server.
 *
 * Public routes: OpenAI-compatible API endpoints
 * Local routes: health, status, metrics, and management endpoints
 * Dashboard routes: /api/* management endpoints backed by live runtime state
 */

import type { FastifyInstance } from "fastify";
import type { GatewayOrchestrator } from "../../orchestrator/index.js";
import type { RequestContext } from "@aigateway/core";
import { createRequestContext } from "@aigateway/core";
import type { EventBus, GatewayEventMap, GatewayConfig } from "@aigateway/core";
import type { DefaultProviderRegistry } from "@aigateway/provider";
import type { DashboardStateProvider } from "../dashboard-state.js";
import {
  chatCompletionRequestSchema,
  embeddingRequestSchema,
  responsesRequestSchema
} from "../schemas.js";
import {
  createErrorChunk,
  DONE_MARKER,
  setSSEHeaders,
  resetSSECounter,
  nextRequestId,
  nextCorrelationId,
  getSSECreated,
  nextSSEId
} from "../streaming.js";
import { buildOpenAPISpec } from "../openapi.js";
import { getVersionData } from "./version.js";

// ---------------------------------------------------------------------------
// Route path lists
// ---------------------------------------------------------------------------

export const publicRoutePaths = [
  "GET /v1/models",
  "POST /v1/chat/completions",
  "POST /v1/embeddings",
  "POST /v1/responses",
  "GET /openapi.json"
] as const;

export const localRoutePaths = [
  "GET /health",
  "GET /ready",
  "GET /version",
  "GET /status",
  "GET /metrics",
  "GET /accounts",
  "GET /providers",
  "GET /routes",
  "GET /config",
  "POST /reload"
] as const;

// ---------------------------------------------------------------------------
// Public routes
// ---------------------------------------------------------------------------

/**
 * Register public-facing API routes on a Fastify instance.
 */
export function registerPublicRoutes(
  fastify: FastifyInstance,
  orchestrator: GatewayOrchestrator,
  config: GatewayConfig
): void {
  // -----------------------------------------------------------------------
  // GET /openapi.json — OpenAPI spec
  // -----------------------------------------------------------------------
  fastify.get("/openapi.json", async (_request, reply) => {
    const spec = buildOpenAPISpec(config);
    return reply.send(spec);
  });

  // -----------------------------------------------------------------------
  // GET /v1/models — list available models
  // -----------------------------------------------------------------------
  fastify.get("/v1/models", async (_request, _reply) => {
    return {
      object: "list",
      data: [
        { id: "gpt-4", object: "model", created: 1686935002, owned_by: "openai" },
        { id: "gpt-4-turbo", object: "model", created: 1686935002, owned_by: "openai" },
        { id: "claude-sonnet-5", object: "model", created: 1686935002, owned_by: "anthropic" },
        { id: "claude-opus-4-8", object: "model", created: 1686935002, owned_by: "anthropic" },
        { id: "gemini-2.0-flash", object: "model", created: 1686935002, owned_by: "google" }
      ]
    };
  });

  // -----------------------------------------------------------------------
  // POST /v1/chat/completions — chat completion (streaming + non-streaming)
  // -----------------------------------------------------------------------
  fastify.post("/v1/chat/completions", {
    schema: {
      body: chatCompletionRequestSchema
    }
  }, async (request, reply) => {
    const body = request.body as Record<string, unknown> | undefined;
    const model = typeof body?.model === "string" ? body.model : "gpt-4";
    const stream = body?.stream === true;

    const context: RequestContext = createRequestContext({
      requestId: nextRequestId(),
      timestamp: new Date().toISOString(),
      stream,
      model
    });

    if (stream) {
      // --- SSE streaming passthrough ---
      // Directly pipe provider SSE chunks to the client without buffering
      resetSSECounter();
      const headers = setSSEHeaders({});
      reply.raw.writeHead(200, headers);

      try {
        const result = await orchestrator.handleChatStream(
          { model, stream: true, body: request.body ?? {} },
          context
        );

        if (result.ok) {
          const streamId = nextSSEId();
          const created = getSSECreated();

          // Write the start chunk (role: "assistant")
          reply.raw.write(
            `data: {"id":"${streamId}","object":"chat.completion.chunk","created":${created},"model":"${model}","choices":[{"index":0,"delta":{"role":"assistant","content":""},"finish_reason":null}]}\n\n`
          );

          // Pipe SSE lines directly from the provider stream
          for await (const line of result.value.stream) {
            if (line.done) {
              break;
            }

            // Forward the raw SSE line — already formatted as `data: {...}`
            const text = line.text;
            if (text.length > 0) {
              const output = text.endsWith("\n\n") ? text : text + "\n\n";
              reply.raw.write(output);
            }
          }
        } else {
          const errorPayload = createErrorChunk(result.error.message, result.error.code);
          reply.raw.write(`data: ${errorPayload}\n\n`);
        }
      } catch (error: unknown) {
        const msg = error instanceof Error ? error.message : "Streaming error";
        const errorPayload = createErrorChunk(msg);
        reply.raw.write(`data: ${errorPayload}\n\n`);
      } finally {
        reply.raw.write(DONE_MARKER);
        reply.raw.end();
      }
    } else {
      // --- Non-streaming ---
      const result = await orchestrator.handleChat(
        { model, stream: false, body: request.body ?? {} },
        context
      );

      if (result.ok) {
        return reply.send(result.value.body);
      }

      return reply.status(502).send({
        error: {
          message: result.error.message,
          code: result.error.code
        }
      });
    }
  });

  // -----------------------------------------------------------------------
  // POST /v1/embeddings — embeddings
  // -----------------------------------------------------------------------
  fastify.post("/v1/embeddings", {
    schema: {
      body: embeddingRequestSchema
    }
  }, async (request, reply) => {
    const body = request.body as Record<string, unknown> | undefined;
    const model = typeof body?.model === "string" ? body.model : "text-embedding-3-small";

    const context: RequestContext = createRequestContext({
      requestId: nextRequestId(),
      timestamp: new Date().toISOString(),
      stream: false,
      model
    });

    const result = await orchestrator.handleEmbeddings(
      { model, body: request.body ?? {} },
      context
    );

    if (result.ok) {
      return reply.send(result.value.body);
    }

    return reply.status(502).send({
      error: {
        message: result.error.message,
        code: result.error.code
      }
    });
  });

  // -----------------------------------------------------------------------
  // POST /v1/responses — Responses API
  // -----------------------------------------------------------------------
  fastify.post("/v1/responses", {
    schema: {
      body: responsesRequestSchema
    }
  }, async (request, reply) => {
    const body = request.body as Record<string, unknown> | undefined;
    const model = typeof body?.model === "string" ? body.model : "gpt-4";

    const context: RequestContext = createRequestContext({
      requestId: nextRequestId(),
      timestamp: new Date().toISOString(),
      stream: false,
      model
    });

    // Responses API delegates to chat completion internally
    const result = await orchestrator.handleChat(
      { model, stream: false, body: request.body ?? {} },
      context
    );

    if (result.ok) {
      const responseBody = result.value.body as Record<string, unknown> | undefined;
      const choices = responseBody?.choices as Array<Record<string, unknown>> | undefined;
      const firstChoice = Array.isArray(choices) && choices.length > 0
        ? (choices[0] as Record<string, unknown>)
        : undefined;
      const message = firstChoice?.message as Record<string, unknown> | undefined;
      const content = typeof message?.content === "string" ? message.content : "";

      return reply.send({
        id: `resp-${nextRequestId().slice(4)}`, // strip "req-" prefix
        object: "response",
        created: Math.floor(Date.now() / 1000),
        model,
        output: content
      });
    }

    return reply.status(502).send({
      error: {
        message: result.error.message,
        code: result.error.code
      }
    });
  });
}

// ---------------------------------------------------------------------------
// Local / management routes
// ---------------------------------------------------------------------------

/**
 * Register local/admin routes on a Fastify instance.
 */
export function registerLocalRoutes(fastify: FastifyInstance): void {
  // GET /health — basic health check
  fastify.get("/health", async (_request, reply) => {
    return reply.send({ status: "ok", timestamp: new Date().toISOString() });
  });

  // GET /ready — readiness check
  fastify.get("/ready", async (_request, reply) => {
    return reply.send({ status: "ready", timestamp: new Date().toISOString() });
  });

  // GET /version — version information
  fastify.get("/version", async (_request, reply) => {
    const data = getVersionData();
    return reply.send(data);
  });

  // GET /status — server status
  fastify.get("/status", async (_request, reply) => {
    return reply.send({
      status: "running",
      version: getVersionData().version,
      uptime: process.uptime()
    });
  });
}

// ---------------------------------------------------------------------------
// Dashboard /api/* management routes
// ---------------------------------------------------------------------------

/**
 * Register /api/* prefixed management routes for the dashboard frontend.
 *
 * These routes return data from live runtime state: DefaultProviderRegistry,
 * EventBus-driven audit log and metrics, in-memory API key store, and
 * SSE-streamed live request events.
 */
export function registerApiRoutes(
  fastify: FastifyInstance,
  config: GatewayConfig,
  _eventBus: EventBus<GatewayEventMap>,
  dashboardState: DashboardStateProvider,
  registry: DefaultProviderRegistry
): void {
  // -----------------------------------------------------------------------
  // GET /api/providers — live providers from registry + config
  // -----------------------------------------------------------------------
  fastify.get("/api/providers", async (_request, reply) => {
    const registeredPlugins = registry.list();
    const registeredNames = new Set(registeredPlugins.map((p: { name: () => string }) => p.name()));

    const providers = Object.entries(config.providers).map(
      ([id, providerConfig]: [string, { type?: string; enabled?: boolean }]) => ({
        id,
        type: providerConfig.type ?? "unknown",
        enabled: providerConfig.enabled ?? false,
        healthy: (providerConfig.enabled ?? false) && registeredNames.has(id),
        models: [] as readonly string[],
        accountCount: config.accounts.filter(
          (a: { providerId: string }) => a.providerId === id
        ).length
      })
    );
    return reply.send({ providers });
  });

  // -----------------------------------------------------------------------
  // GET /api/accounts — live accounts from config
  // -----------------------------------------------------------------------
  fastify.get("/api/accounts", async (_request, reply) => {
    const accounts = config.accounts.map((account: { id: string; providerId: string; enabled: boolean; status: string }) => ({
      id: account.id,
      provider: account.providerId,
      enabled: account.enabled,
      status: account.status.toLowerCase(),
      requestCount: 0,
      errorCount: 0,
      lastUsed: undefined as string | undefined
    }));
    return reply.send({ accounts });
  });

  // -----------------------------------------------------------------------
  // GET /api/config — return the full gateway configuration
  // -----------------------------------------------------------------------
  fastify.get("/api/config", async (_request, reply) => {
    return reply.send(config);
  });

  // -----------------------------------------------------------------------
  // PUT /api/config — read-only validation (does not modify running config)
  //
  // TODO: Wire into RuntimeState.setConfiguration() with rollback support
  // before enabling actual config changes. Currently validates schema only
  // and returns a clear indication that changes are not applied.
  // -----------------------------------------------------------------------
  fastify.put("/api/config", async (request, reply) => {
    const body = request.body as Record<string, unknown> | undefined;
    if (body === undefined || typeof body !== "object") {
      return reply.status(400).send({
        error: { message: "Request body must be a JSON object", code: "INVALID_BODY" }
      });
    }
    // Validate required top-level keys exist
    const requiredKeys = ["server", "providers"] as const;
    for (const key of requiredKeys) {
      if (!(key in body)) {
        return reply.status(400).send({
          error: { message: `Missing required key: ${key}`, code: "INVALID_CONFIG" }
        });
      }
    }
    // Returns validation result — config is NOT applied to the running instance.
    return reply.send({
      ok: true,
      applied: false,
      message: "Configuration validated but not applied. PUT /api/config is currently read-only. Use config file + POST /reload to apply changes."
    });
  });

  // -----------------------------------------------------------------------
  // GET /api/metrics/summary — live metrics from event-driven ring buffer
  // -----------------------------------------------------------------------
  fastify.get("/api/metrics/summary", async (_request, reply) => {
    const providerIds = Object.keys(config.providers);
    const summary = dashboardState.getMetricsSummary(providerIds);
    return reply.send(summary);
  });

  // -----------------------------------------------------------------------
  // GET /api/audit — audit log entries (event-driven ring buffer)
  // -----------------------------------------------------------------------
  fastify.get("/api/audit", async (_request, reply) => {
    const entries = dashboardState.getAuditEntries();
    return reply.send({ entries });
  });

  // -----------------------------------------------------------------------
  // GET /api/keys — API keys list (in-memory store)
  // -----------------------------------------------------------------------
  fastify.get("/api/keys", async (_request, reply) => {
    const keys = dashboardState.listApiKeys();
    return reply.send({ keys });
  });

  // -----------------------------------------------------------------------
  // POST /api/keys — create a new API key
  // -----------------------------------------------------------------------
  fastify.post("/api/keys", async (request, reply) => {
    const body = request.body as Record<string, unknown> | undefined;
    const name = typeof body?.name === "string" ? body.name : `Key ${Date.now()}`;
    const roles = Array.isArray(body?.roles) ? body.roles as readonly string[] : ["developer"];

    const result = dashboardState.createApiKey(name, roles);
    return reply.status(201).send({
      id: result.id,
      key: result.rawKey,
      name,
      message: "Store this key securely — it will not be shown again"
    });
  });

  // -----------------------------------------------------------------------
  // DELETE /api/keys/:id — delete an API key
  // -----------------------------------------------------------------------
  fastify.delete("/api/keys/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const deleted = dashboardState.deleteApiKey(id);
    if (!deleted) {
      return reply.status(404).send({
        error: { message: `API key not found: ${id}`, code: "NOT_FOUND" }
      });
    }
    return reply.send({ ok: true });
  });

  // -----------------------------------------------------------------------
  // GET /api/health — gateway subsystem health status
  // -----------------------------------------------------------------------
  fastify.get("/api/health", async (_request, reply) => {
    const versionData = getVersionData();
    const registeredProviders = registry.list();
    const providerIds = Object.keys(config.providers);

    const subsystems = [
      {
        name: "Gateway Server",
        status: "healthy" as const,
        message: "Fastify HTTP server is running",
        uptime: Math.round(process.uptime())
      },
      {
        name: "Provider Registry",
        status: registeredProviders.length > 0 ? ("healthy" as const) : ("degraded" as const),
        message: `${registeredProviders.length} provider(s) registered (${providerIds.join(", ")})`
      },
      {
        name: "Event Bus",
        status: "healthy" as const,
        message: "In-process event bus active"
      },
      {
        name: "Metrics",
        status: process.env.AIGATEWAY_METRICS_ENABLED !== "false" ? ("healthy" as const) : ("degraded" as const),
        message: process.env.AIGATEWAY_METRICS_ENABLED !== "false"
          ? "OTel metrics collection enabled"
          : "Metrics collection disabled"
      },
      {
        name: "Configuration",
        status: "healthy" as const,
        message: `Loaded from config — ${Object.keys(config.providers).length} provider(s), ${config.accounts.length} account(s)`
      }
    ];

    return reply.send({
      status: "ok",
      version: versionData.version,
      uptime: Math.round(process.uptime()),
      subsystems,
      memory: {
        heapUsed: Math.round(process.memoryUsage().heapUsed / 1024 / 1024),
        heapTotal: Math.round(process.memoryUsage().heapTotal / 1024 / 1024),
        rss: Math.round(process.memoryUsage().rss / 1024 / 1024)
      }
    });
  });

  // -----------------------------------------------------------------------
  // GET /api/events/stream — SSE stream of gateway + security events
  // -----------------------------------------------------------------------
  fastify.get("/api/events/stream", async (request, reply) => {
    reply.raw.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive",
      "X-Accel-Buffering": "no"
    });

    // Send initial connection event
    reply.raw.write(`data: ${JSON.stringify({
      type: "connected",
      timestamp: new Date().toISOString(),
      message: "SSE connection established"
    })}\n\n`);

    // Keepalive ping every 15s to prevent proxy/browser timeout
    const keepalive = setInterval(() => {
      try {
        reply.raw.write(`: keepalive ${Date.now()}\n\n`);
      } catch {
        clearInterval(keepalive);
      }
    }, 15_000);

    // Subscribe to specific gateway + security events (explicit, no wildcard)
    const unsubscribeEvents = dashboardState.subscribeForSSE(
      (eventName: string, event: Record<string, unknown>) => {
        try {
          const occurredAt = (event as { occurredAt?: { toISOString?: () => string } }).occurredAt;
          const payload = {
            type: "gateway",
            eventName,
            timestamp: occurredAt?.toISOString?.() ?? new Date().toISOString(),
            payload: (event as { payload?: unknown }).payload
          };
          reply.raw.write(`data: ${JSON.stringify(payload)}\n\n`);
        } catch {
          // Client disconnected
        }
      }
    );

    // Cleanup on disconnect
    request.raw.on("close", () => {
      clearInterval(keepalive);
      unsubscribeEvents();
    });
  });
}
