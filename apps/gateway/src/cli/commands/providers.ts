/**
 * CLI Command: providers
 *
 * Manage LLM providers registered in the gateway.
 *
 * Usage:
 *   aigateway providers list [--url <gateway-url>]
 *   aigateway providers get <provider-id> [--url <gateway-url>]
 *   aigateway providers enable <provider-id> [--url <gateway-url>]
 *   aigateway providers disable <provider-id> [--url <gateway-url>]
 */

import {
  apiGet,
  apiPost,
  resolveGatewayUrl,
  resolveApiKey,
  printTable,
  printSuccess,
  printError,
  printJson,
} from "./http-client.js";

export async function handleProviders(
  subcommand: string | undefined,
  args: string[]
): Promise<void> {
  const url = resolveGatewayUrl(extractArg(args, "--url"));
  const apiKey = resolveApiKey(extractArg(args, "--key"));

  switch (subcommand) {
    case "list":
      await listProviders(url, apiKey);
      break;
    case "get":
      await getProvider(url, apiKey, args[0]);
      break;
    case "enable":
      await toggleProvider(url, apiKey, args[0], true);
      break;
    case "disable":
      await toggleProvider(url, apiKey, args[0], false);
      break;
    default:
      printError(
        `Unknown subcommand "${subcommand ?? ""}". Use: list, get, enable, disable`
      );
  }
}

async function listProviders(url: string, apiKey?: string): Promise<void> {
  const response = await apiGet<{ providers: Array<Record<string, unknown>> }>(
    { baseUrl: url, apiKey },
    "/providers"
  );

  if (!response.ok) {
    printError(response.error ?? "Failed to list providers");
  }

  const providers = response.value?.providers ?? [];
  console.log("\n📋 Registered Providers\n");

  printTable(
    providers.map((p) => ({
      id: String(p["id"] ?? ""),
      name: String(p["name"] ?? ""),
      type: String(p["type"] ?? ""),
      enabled: p["enabled"] === true ? "✅" : "❌",
      baseUrl: String(p["baseUrl"] ?? "").slice(0, 40),
    })),
    [
      { key: "id", header: "ID", width: 20 },
      { key: "name", header: "Name", width: 25 },
      { key: "type", header: "Type", width: 15 },
      { key: "enabled", header: "Status", width: 8 },
      { key: "baseUrl", header: "Base URL", width: 40 },
    ]
  );
  console.log(`\n  Total: ${providers.length}\n`);
}

async function getProvider(
  url: string,
  apiKey: string | undefined,
  providerId: string | undefined
): Promise<void> {
  if (providerId === undefined) {
    printError("Usage: aigateway providers get <provider-id>");
  }

  const response = await apiGet(
    { baseUrl: url, apiKey },
    `/providers/${providerId}`
  );

  if (!response.ok) {
    printError(response.error ?? `Provider "${providerId}" not found`);
  }

  printJson(response.value);
}

async function toggleProvider(
  url: string,
  apiKey: string | undefined,
  providerId: string | undefined,
  enabled: boolean
): Promise<void> {
  if (providerId === undefined) {
    printError(
      `Usage: aigateway providers ${enabled ? "enable" : "disable"} <provider-id>`
    );
  }

  const response = await apiPost(
    { baseUrl: url, apiKey },
    `/providers/${providerId}/${enabled ? "enable" : "disable"}`
  );

  if (!response.ok) {
    printError(response.error ?? `Failed to ${enabled ? "enable" : "disable"} provider`);
  }

  printSuccess(
    `Provider "${providerId}" ${enabled ? "enabled" : "disabled"} successfully`
  );
}

function extractArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}
