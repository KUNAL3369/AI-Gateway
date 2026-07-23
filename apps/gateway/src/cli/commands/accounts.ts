/**
 * CLI Command: accounts
 *
 * Manage provider accounts (API key mappings).
 *
 * Usage:
 *   aigateway accounts list [--url <gateway-url>]
 *   aigateway accounts get <account-id> [--url <gateway-url>]
 */

import {
  apiGet,
  resolveGatewayUrl,
  resolveApiKey,
  printTable,
  printError,
  printJson,
} from "./http-client.js";

export async function handleAccounts(
  subcommand: string | undefined,
  args: string[]
): Promise<void> {
  const url = resolveGatewayUrl(extractArg(args, "--url"));
  const apiKey = resolveApiKey(extractArg(args, "--key"));

  switch (subcommand) {
    case "list":
      await listAccounts(url, apiKey);
      break;
    case "get":
      await getAccount(url, apiKey, args[0]);
      break;
    default:
      printError(
        `Unknown subcommand "${subcommand ?? ""}". Use: list, get`
      );
  }
}

async function listAccounts(url: string, apiKey?: string): Promise<void> {
  const response = await apiGet<{ accounts: Array<Record<string, unknown>> }>(
    { baseUrl: url, apiKey },
    "/accounts"
  );

  if (!response.ok) {
    printError(response.error ?? "Failed to list accounts");
  }

  const accounts = response.value?.accounts ?? [];
  console.log("\n📋 Provider Accounts\n");

  printTable(
    accounts.map((a) => ({
      id: String(a["id"] ?? ""),
      providerId: String(a["providerId"] ?? ""),
      enabled: a["enabled"] === true ? "✅" : "❌",
      status: String(a["status"] ?? "active"),
    })),
    [
      { key: "id", header: "Account ID", width: 20 },
      { key: "providerId", header: "Provider", width: 20 },
      { key: "enabled", header: "Status", width: 8 },
      { key: "status", header: "State", width: 15 },
    ]
  );
  console.log(`\n  Total: ${accounts.length}\n`);
}

async function getAccount(
  url: string,
  apiKey: string | undefined,
  accountId: string | undefined
): Promise<void> {
  if (accountId === undefined) {
    printError("Usage: aigateway accounts get <account-id>");
  }

  const response = await apiGet(
    { baseUrl: url, apiKey },
    `/accounts/${accountId}`
  );

  if (!response.ok) {
    printError(response.error ?? `Account "${accountId}" not found`);
  }

  printJson(response.value);
}

function extractArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}
