import { createConfigService } from "./config/index.js";
import { bootstrap } from "./bootstrap/index.js";
import { runCli } from "./cli/index.js";
import { validateStartup } from "./startup/index.js";
import { createGracefulShutdown } from "./server/graceful-shutdown.js";

/**
 * AIGateway — main entry point.
 *
 * Parses command-line arguments, loads configuration, bootstraps
 * all dependencies, and starts the server.
 */
async function main(): Promise<void> {
  const args = process.argv.slice(2);

  // If no arguments or help flag, show usage
  if (args.length === 0 || args[0] === "help" || args[0] === "--help") {
    await runCli(["node", "main.js", "help"]);
    process.exit(0);
  }

  // start command
  if (args[0] === "start") {
    const configPath = args[1] ?? "./gateway.config.json";

    // Load configuration
    const configService = createConfigService({ configPath });
    const config = await configService.load();

    // Validate startup conditions
    const validation = await validateStartup({
      configPath,
      host: config.server.host,
      port: config.server.port,
      providers: config.providers as Record<string, unknown>,
    });

    if (!validation.ok) {
      console.error(`Startup validation failed: ${validation.fatal}`);
      process.exit(1);
    }

    for (const warning of validation.warnings) {
      console.warn(`[startup] Warning: ${warning}`);
    }

    // Bootstrap all dependencies
    const result = await bootstrap(config, configPath);

    // Create graceful shutdown handler with drain timeout
    const drainTimeoutMs = Number(process.env.AIGATEWAY_DRAIN_TIMEOUT_MS) || 30_000;
    const gracefulShutdown = createGracefulShutdown(
      {
        eventBus: result.eventBus,
        dashboardState: { cleanup: () => result.server.getDashboardState().cleanup() },
        metricsCleanup: () => result.server.getMetricsCleanup(),
        fastify: result.server.getFastify(),
        configService,
      },
      {
        drainTimeoutMs,
        log: { info: console.log, error: console.error },
      }
    );

    // Start file watching
    configService.watch();

    // Start the server
    await result.server.start();

    console.log(`AIGateway running on http://${config.server.host}:${config.server.port}`);

    // Handle graceful shutdown
    const shutdown = async (signal: string) => {
      console.log(`\nReceived ${signal}. Shutting down...`);
      await gracefulShutdown.shutdown();
      process.exit(0);
    };

    process.on("SIGINT", () => void shutdown("SIGINT"));
    process.on("SIGTERM", () => void shutdown("SIGTERM"));

    return;
  }

  // All other commands delegate to CLI
  await runCli(["node", "main.js", ...args]);
}

main().catch((error) => {
  console.error("Fatal error:", error);
  process.exit(1);
});
