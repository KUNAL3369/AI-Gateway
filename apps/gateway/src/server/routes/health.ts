/**
 * Kubernetes-native health probe routes.
 *
 * Provides three endpoints for container orchestration:
 * - GET /health/live   — liveness probe (is the process alive?)
 * - GET /health/ready  — readiness probe (can it serve traffic?)
 * - GET /health/startup — startup probe (has bootstrap completed?)
 *
 * Existing GET /health and GET /ready remain untouched.
 */

import type { FastifyInstance } from "fastify";

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

export interface KubernetesHealthOptions {
  /** Returns true once the server has started listening */
  readonly isStarted: () => boolean;
  /** Returns true if the server is ready to serve traffic */
  readonly isReady: () => boolean;
  /** Returns the count of registered providers */
  readonly registeredProviderCount: () => number;
  /** Returns true if configuration was loaded successfully */
  readonly configLoaded: () => boolean;
}

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

export function registerKubernetesHealthRoutes(
  fastify: FastifyInstance,
  options: KubernetesHealthOptions
): void {
  // -----------------------------------------------------------------------
  // GET /health/live — Liveness probe
  // Returns 200 if the process is running. No dependency checks.
  // K8s restarts the pod if this returns non-200.
  // -----------------------------------------------------------------------
  fastify.get("/health/live", async (_request, reply) => {
    return reply.status(200).send({
      status: "alive",
      timestamp: new Date().toISOString(),
    });
  });

  // -----------------------------------------------------------------------
  // GET /health/ready — Readiness probe
  // Returns 200 only if the server is started AND at least one provider
  // is registered. Returns 503 if not ready (K8s removes from load balancer).
  // -----------------------------------------------------------------------
  fastify.get("/health/ready", async (_request, reply) => {
    const ready = options.isReady();

    if (!ready) {
      return reply.status(503).send({
        status: "not_ready",
        reason: !options.isStarted()
          ? "Server has not finished starting"
          : options.registeredProviderCount() === 0
            ? "No providers registered"
            : "Not ready",
        timestamp: new Date().toISOString(),
      });
    }

    return reply.status(200).send({
      status: "ready",
      timestamp: new Date().toISOString(),
      checks: {
        started: options.isStarted(),
        providers: options.registeredProviderCount(),
        config: options.configLoaded(),
      },
    });
  });

  // -----------------------------------------------------------------------
  // GET /health/startup — Startup probe
  // Returns 200 once bootstrap is complete. Returns 503 until then.
  // Prevents K8s from killing slow-starting pods during initialization.
  // -----------------------------------------------------------------------
  fastify.get("/health/startup", async (_request, reply) => {
    const started = options.isStarted();

    if (!started) {
      return reply.status(503).send({
        status: "starting",
        timestamp: new Date().toISOString(),
      });
    }

    return reply.status(200).send({
      status: "started",
      timestamp: new Date().toISOString(),
    });
  });
}
