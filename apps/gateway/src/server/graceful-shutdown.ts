/**
 * Graceful shutdown orchestrator for AIGateway.
 *
 * Manages orderly component teardown with configurable drain timeout.
 * Ensures in-flight requests complete before shutting down dependencies.
 *
 * Shutdown order:
 * 1. Stop accepting new connections (fastify.close)
 * 2. Wait for in-flight requests to complete (with drain timeout)
 * 3. Clear event bus listeners
 * 4. Clean up dashboard state
 * 5. Flush metrics
 * 6. Close config file watcher
 */

import type { FastifyInstance } from "fastify";
import type { EventBus, GatewayEventMap } from "@aigateway/core";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface GracefulShutdownComponents {
  readonly eventBus: EventBus<GatewayEventMap>;
  readonly dashboardState: { cleanup(): void };
  readonly metricsCleanup: () => void;
  readonly fastify: FastifyInstance;
  readonly configService?: { close(): Promise<void> };
}

export interface GracefulShutdownOptions {
  /** Maximum time to wait for in-flight requests (ms). Default: 30000 */
  readonly drainTimeoutMs?: number;
  /** Logger instance for shutdown progress messages */
  readonly log?: { info(msg: string): void; error(msg: string, err?: unknown): void };
}

export interface GracefulShutdownHandle {
  /** Execute the shutdown sequence */
  shutdown(): Promise<void>;
}

// ---------------------------------------------------------------------------
// Factory
// ---------------------------------------------------------------------------

/**
 * Create a graceful shutdown handler.
 *
 * @param components - All components that need cleanup during shutdown
 * @param options - Configuration for drain timeout and logging
 * @returns A handle with a `shutdown()` method to call on SIGTERM/SIGINT
 */
export function createGracefulShutdown(
  components: GracefulShutdownComponents,
  options?: GracefulShutdownOptions
): GracefulShutdownHandle {
  const drainTimeoutMs = options?.drainTimeoutMs ?? 30_000;
  const log = options?.log;

  return {
    async shutdown(): Promise<void> {
      log?.info(`Graceful shutdown initiated (drain timeout: ${drainTimeoutMs}ms)`);

      // Step 1: Stop accepting new connections and drain in-flight requests
      await drainFastify(components.fastify, drainTimeoutMs, log);

      // Step 2: Clear event bus (no new events after connections closed)
      await safeStep("event bus cleanup", async () => {
        components.eventBus.clear();
      }, log);

      // Step 3: Clean up dashboard state
      await safeStep("dashboard state cleanup", async () => {
        components.dashboardState.cleanup();
      }, log);

      // Step 4: Flush metrics
      await safeStep("metrics flush", async () => {
        components.metricsCleanup();
      }, log);

      // Step 5: Close config file watcher
      if (components.configService !== undefined) {
        await safeStep("config service close", async () => {
          await components.configService!.close();
        }, log);
      }

      log?.info("Graceful shutdown complete");
    },
  };
}

// ---------------------------------------------------------------------------
// Internal helpers
// ---------------------------------------------------------------------------

/**
 * Drain Fastify: close the server with a timeout.
 * If the drain exceeds the timeout, log a warning but continue.
 */
async function drainFastify(
  fastify: FastifyInstance,
  timeoutMs: number,
  log?: { info(msg: string): void; error(msg: string, err?: unknown): void }
): Promise<void> {
  const drainPromise = fastify.close();

  const timeoutPromise = new Promise<void>((resolve) => {
    setTimeout(() => {
      log?.error(`Drain timeout exceeded after ${timeoutMs}ms — forcing shutdown`);
      resolve();
    }, timeoutMs);
  });

  await Promise.race([drainPromise, timeoutPromise]);
}

/**
 * Execute a shutdown step with error isolation.
 * If the step fails, log the error and continue with the next step.
 */
async function safeStep(
  stepName: string,
  fn: () => Promise<void>,
  log?: { info(msg: string): void; error(msg: string, err?: unknown): void }
): Promise<void> {
  try {
    await fn();
    log?.info(`  ✓ ${stepName}`);
  } catch (err) {
    log?.error(`  ✗ ${stepName} failed`, err);
  }
}
