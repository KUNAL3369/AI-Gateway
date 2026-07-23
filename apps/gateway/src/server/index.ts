/**
 * GatewayServer — Fastify-based HTTP server.
 *
 * Responsibilities:
 * - Registers Fastify plugins (request-id, auth, rate-limit, logging)
 * - Mounts public OpenAI-compatible API routes
 * - Mounts local/admin management routes
 * - Wires observability (metrics via OTel)
 * - Provides graceful start/stop lifecycle
 *
 * PR-012: Wires core security modules (AuthenticationPipeline,
 * InMemoryRateLimiter) into the HTTP layer.
 *
 * PR-013: Wires OpenTelemetry metrics with Prometheus export.
 */

import { createHash } from "node:crypto";
import Fastify from "fastify";
import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import type { EventBus, GatewayEventMap, GatewayConfig, ApiKeyStore, MetricsStore, ProviderStateStore, ConfigurationStore } from "@aigateway/core";
import type { DefaultProviderRegistry } from "@aigateway/provider";
import type { GatewayOrchestrator } from "../orchestrator/index.js";
import { registerPublicRoutes, registerLocalRoutes, registerApiRoutes } from "./routes/index.js";
import { registerEnterpriseRoutes } from "./routes/enterprise.js";
import { registerKubernetesHealthRoutes } from "./routes/health.js";
import { InMemoryDashboardState, InMemoryApiKeyStore } from "./dashboard-state.js";
import type { DashboardStateProvider } from "./dashboard-state.js";
import {
  registerRequestLogging,
  createAuthConfig,
  createRateLimitConfig,
  registerCombinedHook
} from "./plugins.js";
import type { AuthConfig } from "./plugins.js";
import type { RateLimitConfig } from "./plugins.js";
import {
  ApiKeyAuthenticator,
  AuthenticationPipeline,
  InMemoryRateLimiter,
  RateLimiterMiddleware,
  type SecurityEventMap
} from "@aigateway/core";
import {
  createMetricsSubsystem,
  type OTelMetricsRegistry
} from "./metrics.js";
import {
  compressBody,
  shouldCompress,
  createCompressionConfig,
  type CompressionConfig
} from "./compression.js";
import { PluginIntegration } from "./plugin-integration.js";
import type { PluginIntegrationConfig } from "./plugin-integration.js";
import { registerPluginRoutes } from "./routes/plugins.js";

/**
 * Options for GatewayServer construction.
 */
export interface GatewayServerOptions {
  readonly host: string;
  readonly port: number;
  readonly eventBus: EventBus<GatewayEventMap>;
  readonly config: GatewayConfig;
  readonly orchestrator: GatewayOrchestrator;
  readonly registry: DefaultProviderRegistry;
  readonly metricsEnabled?: boolean;
  readonly serviceName?: string;
  readonly serviceVersion?: string;
  readonly apiKeyStore?: ApiKeyStore;
  readonly metricsStore?: MetricsStore;
  readonly providerStateStore?: ProviderStateStore;
  readonly configurationStore?: ConfigurationStore;
  readonly storageCleanup?: () => Promise<void>;
  readonly compression?: CompressionConfig;
  readonly pluginConfig?: PluginIntegrationConfig;
}

/**
 * GatewayServer — Fastify-based HTTP server.
 *
 * Routes:
 * - Public: GET /v1/models, POST /v1/chat/completions, POST /v1/embeddings,
 *           POST /v1/responses, GET /openapi.json
 * - Local: GET /health, GET /ready, GET /version, GET /status, GET /metrics,
 *          GET /accounts, GET /providers, GET /routes, GET /config, POST /reload
 */
export class GatewayServer {
  private readonly fastify: FastifyInstance;
  private readonly host: string;
  private readonly port: number;
  private readonly eventBus: EventBus<GatewayEventMap>;
  private readonly dashboardState: DashboardStateProvider;
  private started = false;
  private readonly metricsCleanup: () => void;
  private readonly storageCleanup: (() => Promise<void>) | undefined;
  private readonly pluginIntegration: PluginIntegration | undefined;

  public constructor(options: GatewayServerOptions) {
    this.host = options.host;
    this.port = options.port;
    this.eventBus = options.eventBus;

    this.fastify = Fastify({
      logger: {
        level: process.env.AIGATEWAY_LOG_LEVEL ?? "info"
      }
    });

    // Decorate with orchestrator
    this.fastify.decorate("orchestrator", options.orchestrator);

    // -----------------------------------------------------------------------
    // Register cross-cutting plugins
    // -----------------------------------------------------------------------
    registerRequestLogging(this.fastify);

    // -----------------------------------------------------------------------
    // Security headers (CSP, X-Frame-Options, etc.)
    // -----------------------------------------------------------------------
    this.fastify.addHook("onSend", async (_request, reply) => {
      reply.header("X-Content-Type-Options", "nosniff");
      reply.header("X-Frame-Options", "DENY");
      reply.header("X-XSS-Protection", "1; mode=block");
      reply.header("Referrer-Policy", "strict-origin-when-cross-origin");
      reply.header(
        "Content-Security-Policy",
        "default-src 'self'; script-src 'self' 'unsafe-inline' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'"
      );
      // Session timeout header (30 minutes)
      reply.header("Cache-Control", "no-store, no-cache, must-revalidate");
    });

    // -----------------------------------------------------------------------
    // Response compression (opt-in, skips SSE/WebSocket)
    // -----------------------------------------------------------------------
    const compressionConfig = options.compression ?? createCompressionConfig();

    if (compressionConfig.enabled) {
      this.fastify.addHook("onSend", async (_request, reply, payload) => {
        const contentType = reply.getHeader("content-type") as string | undefined;
        const contentEncoding = reply.getHeader("content-encoding") as string | undefined;
        const acceptEncoding = _request.headers["accept-encoding"] as string | undefined;

        // Check if this response should be compressed
        if (!shouldCompress(contentType, contentEncoding, false)) return;

        // Get the raw payload
        if (payload === undefined || payload === null) return;

        const body = typeof payload === "string"
          ? Buffer.from(payload)
          : Buffer.isBuffer(payload)
            ? payload
            : undefined;

        if (body === undefined || body.length < compressionConfig.thresholdBytes) return;

        const result = await compressBody(body, compressionConfig, acceptEncoding);
        if (result !== undefined) {
          reply.header("content-encoding", result.encoding);
          reply.header("content-length", String(result.data.length));
          reply.send(result.data);
        }
      });
    }

    // Build and register security plugins from config / env
    const authConfig = createAuthConfig(options.config);
    const authPipeline = buildAuthPipeline(authConfig, this.eventBus);
    const rateLimitConfig = createRateLimitConfig();
    const rateLimiterMiddleware = buildRateLimiter(rateLimitConfig, this.eventBus);

    // Combined staged hook: request-id + auth + rate-limit in a single onRequest dispatch
    registerCombinedHook(this.fastify, authConfig, authPipeline, rateLimitConfig, rateLimiterMiddleware);

    // -----------------------------------------------------------------------
    // Set up metrics (OTel + Prometheus)
    // -----------------------------------------------------------------------
    const metricsEnabled = options.metricsEnabled ?? process.env.AIGATEWAY_METRICS_ENABLED !== "false";

    const securityBus = this.eventBus as unknown as EventBus<SecurityEventMap>;
    const metrics = createMetricsSubsystem(this.eventBus, securityBus, {
      enabled: metricsEnabled,
      serviceName: options.serviceName ?? "aigateway",
      ...(options.serviceVersion !== undefined ? { serviceVersion: options.serviceVersion } : {})
    });
    this.metricsCleanup = metrics.cleanup;
    this.storageCleanup = options.storageCleanup;

    // Register /metrics route using the Prometheus handler
    this.fastify.get("/metrics", async (request: FastifyRequest, reply: FastifyReply) => {
      await metrics.metricsHandler(request, reply);
    });

    // -----------------------------------------------------------------------
    // Dashboard real-time state (subscribes to specific events, no wildcards)
    // -----------------------------------------------------------------------
    const apiKeyStore = options.apiKeyStore ?? new InMemoryApiKeyStore();
    this.dashboardState = new InMemoryDashboardState({
      gatewayBus: this.eventBus,
      securityBus: this.eventBus as unknown as EventBus<SecurityEventMap>,
      apiKeyStore,
      ...(options.metricsStore !== undefined ? { metricsStore: options.metricsStore } : {})
    });

    // -----------------------------------------------------------------------
    // Register routes
    // -----------------------------------------------------------------------
    registerPublicRoutes(this.fastify, options.orchestrator, options.config);
    registerLocalRoutes(this.fastify);
    registerApiRoutes(
      this.fastify,
      options.config,
      this.eventBus,
      this.dashboardState,
      options.registry
    );

    // -----------------------------------------------------------------------
    // Enterprise API routes (Phase 1-9)
    // -----------------------------------------------------------------------
    const enterpriseState = {
      alerts: [] as Array<{
        readonly id: string;
        readonly name: string;
        readonly type: string;
        readonly severity: "critical" | "warning" | "info";
        readonly enabled: boolean;
        readonly condition: string;
        readonly threshold: number;
      }>,
      alertHistory: [] as Array<{
        readonly id: string;
        readonly ruleId: string;
        readonly ruleName: string;
        readonly severity: "critical" | "warning" | "info";
        readonly message: string;
        readonly timestamp: string;
        readonly acknowledged: boolean;
        readonly suppressed: boolean;
        readonly source: string;
      }>,
      configVersions: [] as Array<{
        readonly id: string;
        readonly timestamp: string;
        readonly snapshot: Record<string, unknown>;
        readonly description: string;
        readonly appliedBy: string;
      }>,
      providerHealth: new Map<string, {
        lastSuccessAt: string | undefined;
        lastFailureAt: string | undefined;
        consecutiveFailures: number;
        consecutiveSuccesses: number;
        totalRequests: number;
        totalErrors: number;
        totalLatencyMs: number;
        p50Latency: number;
        p95Latency: number;
        p99Latency: number;
        recentLatencies: number[];
        circuitState: string;
        retryCount: number;
      }>(),
      recentRequests: new Map<string, Record<string, unknown>>()
    };

    registerEnterpriseRoutes(
      this.fastify,
      options.config,
      this.dashboardState,
      options.registry,
      enterpriseState
    );

    // -----------------------------------------------------------------------
    // Kubernetes health probe routes
    // -----------------------------------------------------------------------
    const registryList = options.registry.list();
    registerKubernetesHealthRoutes(this.fastify, {
      isStarted: () => this.started,
      isReady: () => this.started && registryList.length > 0,
      registeredProviderCount: () => registryList.length,
      configLoaded: () => true,
    });

    // -----------------------------------------------------------------------
    // Plugin system integration
    // -----------------------------------------------------------------------
    if (options.pluginConfig !== undefined) {
      this.pluginIntegration = new PluginIntegration(options.pluginConfig);
      registerPluginRoutes(this.fastify, this.pluginIntegration);
    }
  }

  /**
   * Start the HTTP server.
   */
  public async start(): Promise<void> {
    if (this.started) {
      return;
    }

    // Start plugin system before HTTP server
    if (this.pluginIntegration !== undefined) {
      await this.pluginIntegration.startup();
    }

    this.started = true;
    await this.fastify.listen({ host: this.host, port: this.port });
  }

  /**
   * Stop the HTTP server.
   */
  public async stop(): Promise<void> {
    if (!this.started) {
      return;
    }

    this.started = false;

    // Shut down plugins before closing HTTP server
    if (this.pluginIntegration !== undefined) {
      await this.pluginIntegration.shutdown();
    }

    this.dashboardState.cleanup();
    this.metricsCleanup();
    if (this.storageCleanup !== undefined) {
      await this.storageCleanup();
    }
    await this.fastify.close();
  }

  /**
   * Get the underlying Fastify instance (for testing).
   */
  public getFastify(): FastifyInstance {
    return this.fastify;
  }

  /**
   * Get the dashboard state provider (for graceful shutdown).
   */
  public getDashboardState(): DashboardStateProvider {
    return this.dashboardState;
  }

  /**
   * Get the metrics cleanup function (for graceful shutdown).
   */
  public getMetricsCleanup(): () => void {
    return this.metricsCleanup;
  }

  /**
   * Get the plugin integration manager (if configured).
   */
  public getPluginIntegration(): PluginIntegration | undefined {
    return this.pluginIntegration;
  }
}

// ---------------------------------------------------------------------------
// Security helper: build auth pipeline from config
// ---------------------------------------------------------------------------

function buildAuthPipeline(
  authConfig: AuthConfig,
  eventBus: EventBus<GatewayEventMap>
): AuthenticationPipeline | undefined {
  if (!authConfig.requireAuth || authConfig.apiKeys.length === 0) {
    return undefined;
  }

  const apiKeyConfig = {
    enabled: true,
    keys: authConfig.apiKeys.map((key, index) => ({
      id: `cfg-key-${index}`,
      keyHash: createHash("sha256").update(key).digest("hex"),
      keyType: "api" as const,
      roles: ["developer"] as const,
      enabled: true
    }))
  };

  const authenticator = new ApiKeyAuthenticator(
    apiKeyConfig,
    eventBus as unknown as EventBus<SecurityEventMap>
  );

  return new AuthenticationPipeline([authenticator]);
}

// ---------------------------------------------------------------------------
// Security helper: build rate limiter from config
// ---------------------------------------------------------------------------

function buildRateLimiter(
  config: RateLimitConfig,
  eventBus: EventBus<GatewayEventMap>
): RateLimiterMiddleware | undefined {
  if (!config.enabled) {
    return undefined;
  }

  const limiter = new InMemoryRateLimiter();
  const limitingConfig = {
    enabled: true,
    strategy: "sliding_window" as const,
    global: {
      maxRequests: config.maxRequests,
      windowMs: config.windowMs
    }
  };

  return new RateLimiterMiddleware(
    limiter,
    limitingConfig,
    eventBus as unknown as EventBus<SecurityEventMap>
  );
}

// Augment fastify module to include orchestrator
declare module "fastify" {
  interface FastifyInstance {
    readonly orchestrator: GatewayOrchestrator;
  }
}
