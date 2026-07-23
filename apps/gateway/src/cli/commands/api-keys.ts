/**
 * CLI Command: api-keys
 *
 * Manage API keys for gateway access.
 *
 * Usage:
 *   aigateway api-keys list [--url <gateway-url>]
 *   aigateway api-keys create --name <key-name> [--url <gateway-url>]
 *   aigateway api-keys revoke <key-id> [--url <gateway-url>]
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

export async function handleApiKeys(
  subcommand: string | undefined,
  args: string[]
): Promise<void> {
  const url = resolveGatewayUrl(extractArg(args, "--url"));
  const apiKey = resolveApiKey(extractArg(args, "--key"));

  switch (subcommand) {
    case "list":
      await listApiKeys(url, apiKey);
      break;
    case "create":
      await createApiKey(url, apiKey, extractArg(args, "--name"));
      break;
    case "revoke":
      await revokeApiKey(url, apiKey, args[0]);
      break;
    default:
      printError(
        `Unknown subcommand "${subcommand ?? ""}". Use: list, create, revoke`
      );
  }
}

async function listApiKeys(url: string, apiKey?: string): Promise<void> {
  const response = await apiGet<{ keys: Array<Record<string, unknown>> }>(
    { baseUrl: url, apiKey },
    "/api-keys"
  );

  if (!response.ok) {
    printError(response.error ?? "Failed to list API keys");
  }

  const keys = response.value?.keys ?? [];
  console.log("\n🔑 API Keys\n");

  printTable(
    keys.map((k) => ({
      id: String(k["id"] ?? ""),
      name: String(k["name"] ?? ""),
      keyType: String(k["keyType"] ?? "api"),
      enabled: k["enabled"] === true ? "✅" : "❌",
      created: String(k["createdAt"] ?? "").slice(0, 10),
    })),
    [
      { key: "id", header: "ID", width: 20 },
      { key: "name", header: "Name", width: 25 },
      { key: "keyType", header: "Type", width: 10 },
      { key: "enabled", header: "Status", width: 8 },
      { key: "created", header: "Created", width: 12 },
    ]
  );
  console.log(`\n  Total: ${keys.length}\n`);
}

async function createApiKey(
  url: string,
  apiKey: string | undefined,
  name: string | undefined
): Promise<void> {
  if (name === undefined) {
    printError("Usage: aigateway api-keys create --name <key-name>");
  }

  const response = await apiPost<{ key: string; id: string }>(
    { baseUrl: url, apiKey },
    "/api-keys",
    { name }
  );

  if (!response.ok) {
    printError(response.error ?? "Failed to create API key");
  }

  printSuccess(`API key created successfully`);
  if (response.value?.key !== undefined) {
    console.log(`\n  Key: ${response.value.key}`);
    console.log("  ⚠️  Save this key — it won't be shown again.\n");
  }
}

async function revokeApiKey(
  url: string,
  apiKey: string | undefined,
  keyId: string | undefined
): Promise<void> {
  if (keyId === undefined) {
    printError("Usage: aigateway api-keys revoke <key-id>");
  }

  const response = await apiPost(
    { baseUrl: url, apiKey },
    `/api-keys/${keyId}/revoke`
  );

  if (!response.ok) {
    printError(response.error ?? `Failed to revoke API key "${keyId}"`);
  }

  printSuccess(`API key "${keyId}" revoked successfully`);
}

function extractArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}
