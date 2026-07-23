/**
 * CLI Command: audit
 *
 * View audit logs for gateway operations.
 *
 * Usage:
 *   aigateway audit [--url <gateway-url>] [--limit <n>] [--type <event-type>]
 */

import {
  apiGet,
  resolveGatewayUrl,
  resolveApiKey,
  printTable,
  printError,
} from "./http-client.js";

export async function handleAudit(args: string[]): Promise<void> {
  const url = resolveGatewayUrl(extractArg(args, "--url"));
  const apiKey = resolveApiKey(extractArg(args, "--key"));
  const limit = extractArg(args, "--limit") ?? "50";
  const type = extractArg(args, "--type");

  let path = `/audit?limit=${limit}`;
  if (type !== undefined) {
    path += `&type=${type}`;
  }

  const response = await apiGet<{ entries: Array<Record<string, unknown>> }>(
    { baseUrl: url, apiKey },
    path
  );

  if (!response.ok) {
    printError(response.error ?? "Failed to fetch audit logs");
  }

  const entries = response.value?.entries ?? [];
  console.log("\n📝 Audit Log\n");

  if (entries.length === 0) {
    console.log("  (no audit entries)");
    console.log("");
    return;
  }

  printTable(
    entries.map((e) => ({
      timestamp: String(e["timestamp"] ?? "").slice(0, 19),
      type: String(e["type"] ?? ""),
      actor: String(e["actor"] ?? ""),
      action: String(e["action"] ?? ""),
      resource: String(e["resource"] ?? "").slice(0, 30),
      result: String(e["result"] ?? ""),
    })),
    [
      { key: "timestamp", header: "Timestamp", width: 20 },
      { key: "type", header: "Type", width: 18 },
      { key: "actor", header: "Actor", width: 15 },
      { key: "action", header: "Action", width: 20 },
      { key: "resource", header: "Resource", width: 30 },
      { key: "result", header: "Result", width: 10 },
    ]
  );
  console.log(`\n  Showing ${entries.length} entries\n`);
}

function extractArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}
