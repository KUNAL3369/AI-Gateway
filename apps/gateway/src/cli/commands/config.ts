import { readFile, writeFile } from "node:fs/promises";
import { apiGet, resolveGatewayUrl, resolveApiKey, printError, printJson } from "./http-client.js";

/**
 * Config export — export running config to JSON/YAML.
 */
export async function handleConfigExport(
  outputPath: string,
  configPath?: string
): Promise<void> {
  const sourcePath = configPath ?? "./gateway.config.json";

  try {
    const content = await readFile(sourcePath, "utf-8");
    const config = JSON.parse(content) as Record<string, unknown>;

    // Pretty-print JSON output
    const output = JSON.stringify(config, null, 2);

    if (outputPath === "-" || outputPath === "stdout") {
      console.log(output);
    } else {
      await writeFile(outputPath, output, "utf-8");
      console.log(`✅ Config exported to ${outputPath}`);
    }
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`❌ Failed to export config: ${message}`);
    process.exit(1);
  }
}

/**
 * Config import — import and validate config from file.
 * Shows diff between current and imported config.
 */
export async function handleConfigImport(
  inputPath: string,
  currentConfigPath?: string
): Promise<void> {
  const currentPath = currentConfigPath ?? "./gateway.config.json";

  try {
    // Read new config
    const newContent = await readFile(inputPath, "utf-8");
    const newConfig = JSON.parse(newContent) as Record<string, unknown>;

    // Validate basic structure
    if (newConfig.providers === undefined) {
      console.error("❌ Invalid config: missing 'providers' field");
      process.exit(1);
    }

    if (newConfig.accounts === undefined) {
      console.error("❌ Invalid config: missing 'accounts' field");
      process.exit(1);
    }

    // Read current config for diff
    let currentConfig: Record<string, unknown> = {};
    try {
      const currentContent = await readFile(currentPath, "utf-8");
      currentConfig = JSON.parse(currentContent) as Record<string, unknown>;
    } catch {
      // No current config — first import
    }

    // Show diff summary
    console.log("\n📋 Config Diff Summary\n");

    const newKeys = Object.keys(newConfig);
    const currentKeys = Object.keys(currentConfig);

    const added = newKeys.filter((k) => !currentKeys.includes(k));
    const removed = currentKeys.filter((k) => !newKeys.includes(k));
    const modified = newKeys.filter(
      (k) =>
        currentKeys.includes(k) &&
        JSON.stringify(newConfig[k]) !== JSON.stringify(currentConfig[k])
    );

    if (added.length === 0 && removed.length === 0 && modified.length === 0) {
      console.log("No changes detected.");
      return;
    }

    if (added.length > 0) {
      console.log("Added fields:");
      for (const key of added) {
        console.log(`  + ${key}`);
      }
    }

    if (removed.length > 0) {
      console.log("Removed fields:");
      for (const key of removed) {
        console.log(`  - ${key}`);
      }
    }

    if (modified.length > 0) {
      console.log("Modified fields:");
      for (const key of modified) {
        console.log(`  ~ ${key}`);
      }
    }

    // Apply the import
    console.log(`\nApplying config from ${inputPath}...`);

    // We don't actually write — just validate and report
    // In production, this would call the config reload endpoint
    console.log("✅ Config validated successfully.");
    console.log("   To apply, use: POST /reload or restart the gateway.");
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`❌ Failed to import config: ${message}`);
    process.exit(1);
  }
}

/**
 * Config get — retrieve a specific configuration value.
 */
export async function handleConfigGet(
  key: string | undefined,
  args: string[]
): Promise<void> {
  if (key === undefined) {
    printError("Usage: aigateway config get <key>");
  }

  const url = resolveGatewayUrl(extractArg(args, "--url"));
  const apiKey = resolveApiKey(extractArg(args, "--key"));

  const response = await apiGet(
    { baseUrl: url, apiKey },
    `/config?key=${encodeURIComponent(key)}`
  );

  if (!response.ok) {
    printError(response.error ?? `Failed to get config key "${key}"`);
  }

  printJson(response.value);
}

/**
 * Config set — update a configuration value.
 */
export async function handleConfigSet(
  key: string | undefined,
  value: string | undefined,
  args: string[]
): Promise<void> {
  if (key === undefined || value === undefined) {
    printError("Usage: aigateway config set <key> <value>");
  }

  const url = resolveGatewayUrl(extractArg(args, "--url"));
  const apiKey = resolveApiKey(extractArg(args, "--key"));

  // Parse value as JSON if possible, otherwise treat as string
  let parsedValue: unknown = value;
  try {
    parsedValue = JSON.parse(value ?? "");
  } catch {
    // Keep as string
  }

  const response = await fetch(`${url}/config`, {
    method: "PATCH",
    headers: {
      "content-type": "application/json",
      ...(apiKey ? { authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({ [key ?? ""]: parsedValue }),
  });

  if (response.ok) {
    console.log(`  ✅ Config key "${key}" updated successfully`);
  } else {
    const body = await response.json() as Record<string, unknown>;
    printError(String(body["error"] ?? "Failed to update config"));
  }
}

function extractArg(args: string[], flag: string): string | undefined {
  const idx = args.indexOf(flag);
  if (idx === -1) return undefined;
  return args[idx + 1];
}
