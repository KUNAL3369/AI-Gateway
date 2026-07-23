/**
 * CLI Command: tenants
 *
 * Manage multi-tenant configurations.
 *
 * Usage:
 *   aigateway tenants list [--url <gateway-url>]
 *   aigateway tenants get <tenant-id> [--url <gateway-url>]
 */

import {
  apiGet,
  resolveGatewayUrl,
  resolveApiKey,
  printTable,
  printError,
  printJson,
} from "./http-client.js";

export async function handleTenants(
  subcommand: string | undefined,
  args: string[]
): Promise<void> {
  const url = resolveGatewayUrl(extractArg(args, "--url"));
  const apiKey = resolveApiKey(extractArg(args, "--key"));

  switch (subcommand) {
    case "list":
      await listTenants(url, apiKey);
      break;
    case "get":
      await getTenant(url, apiKey, args[0]);
      break;
    default:
      printError(
        `Unknown subcommand "${subcommand ?? ""}". Use: list, get`
      );
  }
}

async function listTenants(url: string, apiKey?: string): Promise<void> {
  const response = await apiGet<{ tenants: Array<Record<string, unknown>> }>(
    { baseUrl: url, apiKey },
    "/tenants"
  );

  if (!response.ok) {
    printError(response.error ?? "Failed to list tenants");
  }

  const tenants = response.value?.tenants ?? [];
  console.log("\n🏢 Tenants\n");

  if (tenants.length === 0) {
    console.log("  (no tenants configured)");
    console.log("\n  Multi-tenancy is not configured. Set up tenants in your");
    console.log('  gateway.config.json under the "tenants" key.\n');
    return;
  }

  printTable(
    tenants.map((t) => ({
      id: String(t["id"] ?? ""),
      name: String(t["name"] ?? ""),
      enabled: t["enabled"] !== false ? "✅" : "❌",
      providerCount: String(Array.isArray(t["providers"]) ? t["providers"].length : 0),
      rateLimit: String(t["rateLimit"] ?? "unlimited"),
    })),
    [
      { key: "id", header: "ID", width: 20 },
      { key: "name", header: "Name", width: 25 },
      { key: "enabled", header: "Status", width: 8 },
      { key: "providerCount", header: "Providers", width: 12 },
      { key: "rateLimit", header: "Rate Limit", width: 15 },
    ]
  );
  console.log(`\n  Total: ${tenants.length}\n`);
}

async function getTenant(
  url: string,
  apiKey: string | undefined,
  tenantId: string | undefined
): Promise<void> {
  if (tenantId === undefined) {
    printError("Usage: aigateway tenants get <tenant-id>");
  }

  const response = await apiGet(
    { baseUrl: url, apiKey },
    `/tenants/${tenantId}`
  );

  if (!response.ok) {
    printError(response.error ?? `Tenant "${tenantId}" not found`);
  }

  printJson(response.value);
}

function extractArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}
