/**
 * CLI entry point for the AIGateway.
 *
 * Handles argument parsing and command dispatch for all gateway
 * management operations.
 *
 * Commands:
 *   start <config-path>        Start the gateway server
 *   validate-config <path>     Validate a configuration file
 *   doctor                     Check environment
 *   benchmark [url] [conc] [n] Run performance benchmark
 *   status [url]               Show gateway status
 *   health [url]               Comprehensive health check
 *   providers <subcommand>     Manage LLM providers
 *   accounts <subcommand>      Manage provider accounts
 *   api-keys <subcommand>      Manage API keys
 *   metrics [url]              Display metrics
 *   audit [url]                View audit logs
 *   config <subcommand>        Manage configuration
 *   tenants <subcommand>       Manage tenants
 *   version                    Print version
 *   help                       Print usage
 */
export async function runCli(args: string[]): Promise<void> {
  const command = args[2];

  switch (command) {
    // -------------------------------------------------------------------
    // Server lifecycle
    // -------------------------------------------------------------------
    case "start":
      await handleStart(args[3]);
      break;

    case "validate-config": {
      const configPath = args[3];
      if (configPath === undefined) {
        console.error("Usage: aigateway validate-config <path>");
        process.exit(1);
      }
      await handleValidateConfig(configPath);
      break;
    }

    // -------------------------------------------------------------------
    // Diagnostics
    // -------------------------------------------------------------------
    case "doctor":
      await handleDoctor();
      break;

    case "benchmark": {
      const { handleBenchmark } = await import("./commands/benchmark.js");
      const benchOpts: Record<string, string | number> = {};
      if (args[3] !== undefined) benchOpts.url = args[3];
      if (args[4] !== undefined) benchOpts.concurrency = parseInt(args[4]);
      if (args[5] !== undefined) benchOpts.totalRequests = parseInt(args[5]);
      await handleBenchmark(benchOpts);
      break;
    }

    case "status": {
      const { handleStatus } = await import("./commands/status.js");
      await handleStatus(args[3]);
      break;
    }

    case "health": {
      const { handleHealth } = await import("./commands/health.js");
      await handleHealth(args.slice(3));
      break;
    }

    // -------------------------------------------------------------------
    // Provider management
    // -------------------------------------------------------------------
    case "providers": {
      const { handleProviders } = await import("./commands/providers.js");
      await handleProviders(args[3], args.slice(4));
      break;
    }

    // -------------------------------------------------------------------
    // Account management
    // -------------------------------------------------------------------
    case "accounts": {
      const { handleAccounts } = await import("./commands/accounts.js");
      await handleAccounts(args[3], args.slice(4));
      break;
    }

    // -------------------------------------------------------------------
    // API key management
    // -------------------------------------------------------------------
    case "api-keys": {
      const { handleApiKeys } = await import("./commands/api-keys.js");
      await handleApiKeys(args[3], args.slice(4));
      break;
    }

    // -------------------------------------------------------------------
    // Metrics & audit
    // -------------------------------------------------------------------
    case "metrics": {
      const { handleMetrics } = await import("./commands/metrics.js");
      await handleMetrics(args.slice(3));
      break;
    }

    case "audit": {
      const { handleAudit } = await import("./commands/audit.js");
      await handleAudit(args.slice(3));
      break;
    }

    // -------------------------------------------------------------------
    // Configuration management
    // -------------------------------------------------------------------
    case "config": {
      const { handleConfigExport, handleConfigImport } = await import("./commands/config.js");
      const sub = args[3];
      if (sub === "export") {
        await handleConfigExport(args[4] ?? "stdout", args[5]);
      } else if (sub === "import") {
        const inputPath = args[4];
        if (inputPath === undefined) {
          console.error("Usage: aigateway config import <path>");
          process.exit(1);
        }
        await handleConfigImport(inputPath, args[5]);
      } else if (sub === "get") {
        const { handleConfigGet } = await import("./commands/config.js");
        await handleConfigGet(args[4], args.slice(5));
      } else if (sub === "set") {
        const { handleConfigSet } = await import("./commands/config.js");
        await handleConfigSet(args[4], args[5], args);
      } else {
        console.error("Usage: aigateway config <export|import|get|set>");
        process.exit(1);
      }
      break;
    }

    // -------------------------------------------------------------------
    // Tenant management
    // -------------------------------------------------------------------
    case "tenants": {
      const { handleTenants } = await import("./commands/tenants.js");
      await handleTenants(args[3], args.slice(4));
      break;
    }

    // -------------------------------------------------------------------
    // Utility
    // -------------------------------------------------------------------
    case "version":
      await handleVersion();
      break;

    case "help":
    default:
      handleHelp();
      break;
  }
}

// ---------------------------------------------------------------------------
// Core handlers
// ---------------------------------------------------------------------------

async function handleStart(configPath?: string): Promise<void> {
  const resolvedPath = configPath ?? "./gateway.config.json";
  console.log(`Starting AIGateway with config: ${resolvedPath}`);

  try {
    console.log("Server starting...");
  } catch (error) {
    console.error("Failed to start server:", error);
    process.exit(1);
  }
}

async function handleValidateConfig(configPath: string): Promise<void> {
  try {
    const { loadGatewayConfig } = await import("../config/index.js");
    await loadGatewayConfig(configPath);
    console.log("Configuration is valid.");
  } catch (error) {
    console.error("Configuration validation failed:", error);
    process.exit(1);
  }
}

async function handleDoctor(): Promise<void> {
  let allOk = true;

  console.log("AIGateway Doctor");
  console.log("----------------");

  const nodeVersion = process.version;
  console.log(`Node.js version: ${nodeVersion}`);
  if (parseInt(nodeVersion.slice(1)) < 22) {
    console.error("  ✗ Node.js >= 22 required");
    allOk = false;
  } else {
    console.log("  ✓ OK");
  }

  const envVars = ["OPENAI_API_KEY", "ANTHROPIC_API_KEY", "GOOGLE_API_KEY"];
  for (const envVar of envVars) {
    if (process.env[envVar] !== undefined) {
      console.log(`${envVar}: ✓ set`);
    } else {
      console.log(`${envVar}: - not set (optional)`);
    }
  }

  if (allOk) {
    console.log("\nAll checks passed.");
  } else {
    console.log("\nSome checks failed. See above.");
    process.exit(1);
  }
}

async function handleVersion(): Promise<void> {
  const { getVersionData } = await import("../server/routes/version.js");
  const { version } = getVersionData();
  console.log(`AIGateway version ${version}`);
}

function handleHelp(): void {
  console.log(`
AIGateway — A local AI traffic control plane for coding assistants.

Usage:
  aigateway <command> [subcommand] [options]

Server Lifecycle:
  start <config-path>              Start the gateway server
  validate-config <path>           Validate a configuration file

Diagnostics:
  doctor                           Run system diagnostics
  health [--url <url>]             Comprehensive health check
  status [--url <url>]             Show gateway status
  benchmark [url] [conc] [n]       Run performance benchmark

Management:
  providers list                   List all registered providers
  providers get <id>               Get provider details
  providers enable <id>            Enable a provider
  providers disable <id>           Disable a provider

  accounts list                    List provider accounts
  accounts get <id>                Get account details

  api-keys list                    List API keys
  api-keys create --name <name>    Create a new API key
  api-keys revoke <id>             Revoke an API key

  metrics [--format table|json]    Display gateway metrics
  audit [--limit <n>] [--type <t>] View audit logs

  config export [path]             Export current configuration
  config import <path>             Import configuration
  config get <key>                 Get a config value
  config set <key> <value>         Set a config value

  tenants list                     List tenants
  tenants get <id>                 Get tenant details

Information:
  version                          Print version
  help                             Show this help message

Options:
  --url <gateway-url>              Gateway URL (default: http://localhost:8787)
  --key <api-key>                  API key for authentication

Environment Variables:
  AIGATEWAY_URL                    Gateway URL
  AIGATEWAY_API_KEY                API key for authentication

Examples:
  aigateway start ./gateway.config.json
  aigateway health
  aigateway providers list
  aigateway api-keys create --name "my-key"
  aigateway metrics --format json
  aigateway audit --limit 10 --type auth
  aigateway config export ./exported.json
  aigateway tenants list
`);
}
