/**
 * CLI Command: health
 *
 * Comprehensive health check for the gateway and all providers.
 *
 * Usage:
 *   aigateway health [--url <gateway-url>]
 */

import {
  apiGet,
  resolveGatewayUrl,
  resolveApiKey,
  printSuccess,
  printError,
} from "./http-client.js";

export async function handleHealth(args: string[]): Promise<void> {
  const url = resolveGatewayUrl(extractArg(args, "--url"));
  const apiKey = resolveApiKey(extractArg(args, "--key"));

  console.log("\n🏥 AIGateway Health Check\n");
  console.log("─".repeat(50));

  // Gateway health
  const gatewayHealth = await apiGet<GatewayHealth>(
    { baseUrl: url, apiKey },
    "/healthz"
  );

  if (gatewayHealth.ok) {
    printSuccess("Gateway is healthy");
    const h = gatewayHealth.value;
    if (h?.version !== undefined) {
      console.log(`  Version:  ${h.version}`);
    }
    if (h?.uptime !== undefined) {
      console.log(`  Uptime:   ${h.uptime}`);
    }
  } else {
    printError(`Gateway is unhealthy: ${gatewayHealth.error ?? "unknown"}`);
  }

  // Readiness check
  const readyCheck = await apiGet(
    { baseUrl: url, apiKey },
    "/readyz"
  );
  if (readyCheck.ok) {
    printSuccess("Gateway is ready to accept traffic");
  } else {
    console.log("  ⚠️  Gateway is not ready (still starting up)");
  }

  // Provider health
  console.log("\n  Provider Health:");
  const providers = await apiGet<{ providers: Array<Record<string, unknown>> }>(
    { baseUrl: url, apiKey },
    "/providers"
  );

  if (providers.ok && providers.value?.providers !== undefined) {
    for (const p of providers.value.providers) {
      const id = String(p["id"] ?? "");
      const enabled = p["enabled"] === true;
      const status = enabled ? "✅ enabled" : "❌ disabled";
      console.log(`    ${id}: ${status}`);
    }
  }

  console.log("─".repeat(50));
  console.log("");
}

interface GatewayHealth {
  readonly version?: string;
  readonly uptime?: string;
}

function extractArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}
