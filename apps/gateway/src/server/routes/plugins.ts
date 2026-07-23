/**
 * Plugin Management REST API.
 *
 * Provides endpoints for viewing plugin status, health, and performing
 * management operations (reload, remove).
 *
 * Routes:
 * - GET  /plugins              — List all plugins
 * - GET  /plugins/:id          — Get plugin status
 * - GET  /plugins/:id/health   — Get plugin health
 * - POST /plugins/:id/reload   — Hot-reload a plugin
 * - DELETE /plugins/:id        — Remove a plugin
 *
 * @module server/routes/plugins
 */

import type { FastifyInstance, FastifyRequest, FastifyReply } from "fastify";
import type { PluginIntegration } from "../plugin-integration.js";

// ---------------------------------------------------------------------------
// Route registration
// ---------------------------------------------------------------------------

/**
 * Register plugin management routes.
 */
export function registerPluginRoutes(
  fastify: FastifyInstance,
  pluginIntegration: PluginIntegration
): void {
  // GET /plugins — list all registered plugins
  fastify.get("/plugins", async (_request: FastifyRequest, reply: FastifyReply) => {
    const plugins = pluginIntegration.listPlugins();
    return reply.status(200).send({
      ok: true,
      value: {
        plugins,
        total: plugins.length,
        sdkVersion: pluginIntegration.getSDKVersion(),
      },
    });
  });

  // GET /plugins/:id — get single plugin status
  fastify.get<{
    Params: { id: string };
  }>("/plugins/:id", async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as { id: string };
    const status = pluginIntegration.getPluginStatus(id);

    if (status === undefined) {
      return reply.status(404).send({
        ok: false,
        error: `Plugin "${id}" not found`,
      });
    }

    return reply.status(200).send({
      ok: true,
      value: status,
    });
  });

  // GET /plugins/:id/health — plugin health check
  fastify.get<{
    Params: { id: string };
  }>("/plugins/:id/health", async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as { id: string };
    const health = pluginIntegration.getPluginHealth(id);

    if (health === undefined) {
      return reply.status(404).send({
        ok: false,
        error: `Plugin "${id}" not found`,
      });
    }

    const statusCode = health.healthy ? 200 : 503;
    return reply.status(statusCode).send({
      ok: health.healthy,
      value: health,
    });
  });

  // POST /plugins/:id/reload — hot-reload a plugin
  fastify.post<{
    Params: { id: string };
  }>("/plugins/:id/reload", async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as { id: string };

    const result = await pluginIntegration.reloadPlugin(id);

    if (!result.success) {
      return reply.status(400).send({
        ok: false,
        error: result.error ?? "Reload failed",
      });
    }

    return reply.status(200).send({
      ok: true,
      value: {
        pluginId: result.pluginId,
        newState: result.newState,
      },
    });
  });

  // DELETE /plugins/:id — remove a plugin
  fastify.delete<{
    Params: { id: string };
  }>("/plugins/:id", async (request: FastifyRequest, reply: FastifyReply) => {
    const { id } = request.params as { id: string };

    const removed = await pluginIntegration.removePlugin(id);

    if (!removed) {
      return reply.status(404).send({
        ok: false,
        error: `Plugin "${id}" not found`,
      });
    }

    return reply.status(200).send({
      ok: true,
      value: { pluginId: id, removed: true },
    });
  });
}
