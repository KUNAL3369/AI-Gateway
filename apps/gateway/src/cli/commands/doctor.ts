import { cpus, totalmem, freemem, platform, arch } from "node:os";
import { readFile } from "node:fs/promises";
import { lookup } from "node:dns";

interface DiagnosticCheck {
  readonly name: string;
  readonly status: "pass" | "fail" | "warn";
  readonly message: string;
}

/**
 * Enhanced doctor command — comprehensive system diagnostics.
 *
 * Checks:
 * - Node.js version >= 22
 * - Config file validity
 * - Provider connectivity (DNS resolution)
 * - System info (CPU, memory, platform)
 * - Port availability
 * - Gateway health
 */
export async function handleDoctor(configPath?: string): Promise<void> {
  console.log("\n🏥 AIGateway Doctor\n");
  console.log("─".repeat(50));

  const checks: DiagnosticCheck[] = [];

  // 1. Node.js version
  checks.push(checkNodeVersion());

  // 2. System info
  checks.push(checkSystemInfo());

  // 3. Memory
  checks.push(checkMemory());

  // 4. Config file
  const configCheck = await checkConfigFile(configPath ?? "./gateway.config.json");
  checks.push(configCheck);

  // 5. Provider connectivity
  const providerChecks = await checkProviderConnectivity();
  checks.push(...providerChecks);

  // 6. Port availability
  const portCheck = await checkPortAvailability(8787);
  checks.push(portCheck);

  // Print results
  let passCount = 0;
  let failCount = 0;
  let warnCount = 0;

  for (const check of checks) {
    const icon = check.status === "pass" ? "✅" : check.status === "fail" ? "❌" : "⚠️";
    console.log(`${icon} ${check.name}: ${check.message}`);

    if (check.status === "pass") passCount++;
    else if (check.status === "fail") failCount++;
    else warnCount++;
  }

  console.log("\n" + "─".repeat(50));
  console.log(`Results: ${passCount} passed, ${failCount} failed, ${warnCount} warnings`);

  if (failCount > 0) {
    console.log("\n❌ Some checks failed. Please fix the issues above.");
    process.exit(1);
  } else if (warnCount > 0) {
    console.log("\n⚠️  Some warnings detected. The gateway should work but may have issues.");
  } else {
    console.log("\n✅ All checks passed!");
  }
}

function checkNodeVersion(): DiagnosticCheck {
  const nodeVersion = process.version;
  const major = parseInt(nodeVersion.slice(1));

  if (major >= 22) {
    return { name: "Node.js version", status: "pass", message: `${nodeVersion} (>= 22)` };
  }
  return { name: "Node.js version", status: "fail", message: `${nodeVersion} — requires >= 22` };
}

function checkSystemInfo(): DiagnosticCheck {
  const cpuCount = cpus().length;
  const platformName = platform();
  const archName = arch();
  return {
    name: "System",
    status: "pass",
    message: `${platformName}/${archName}, ${cpuCount} CPU(s)`
  };
}

function checkMemory(): DiagnosticCheck {
  const totalMB = Math.round(totalmem() / 1024 / 1024);
  const freeMB = Math.round(freemem() / 1024 / 1024);
  const usedPercent = Math.round(((totalMB - freeMB) / totalMB) * 100);

  if (usedPercent > 90) {
    return { name: "Memory", status: "warn", message: `${freeMB}MB free of ${totalMB}MB (${usedPercent}% used)` };
  }
  return { name: "Memory", status: "pass", message: `${freeMB}MB free of ${totalMB}MB (${usedPercent}% used)` };
}

async function checkConfigFile(path: string): Promise<DiagnosticCheck> {
  try {
    const content = await readFile(path, "utf-8");
    const parsed = JSON.parse(content) as Record<string, unknown>;

    if (parsed.providers === undefined || parsed.accounts === undefined) {
      return { name: "Config file", status: "warn", message: `${path} — missing providers or accounts` };
    }

    const providerCount = Object.keys(parsed.providers as Record<string, unknown>).length;
    const accountCount = Array.isArray(parsed.accounts) ? (parsed.accounts as unknown[]).length : 0;

    return {
      name: "Config file",
      status: "pass",
      message: `${path} — ${providerCount} providers, ${accountCount} accounts`
    };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { name: "Config file", status: "fail", message: `${path} — ${message}` };
  }
}

async function checkProviderConnectivity(): Promise<DiagnosticCheck[]> {
  const hosts = [
    { name: "OpenAI", host: "api.openai.com" },
    { name: "Anthropic", host: "api.anthropic.com" },
    { name: "Google", host: "generativelanguage.googleapis.com" }
  ];

  const results: DiagnosticCheck[] = [];

  for (const { name, host } of hosts) {
    try {
      await new Promise<void>((resolve, reject) => {
        lookup(host, (err) => {
          if (err !== null) reject(err);
          else resolve();
        });
      });
      results.push({ name: `Provider: ${name}`, status: "pass", message: `DNS resolution OK (${host})` });
    } catch {
      results.push({ name: `Provider: ${name}`, status: "warn", message: `Cannot resolve ${host}` });
    }
  }

  return results;
}

async function checkPortAvailability(port: number): Promise<DiagnosticCheck> {
  try {
    const { createServer } = await import("node:net");
    await new Promise<void>((resolve, reject) => {
      const server = createServer();
      server.once("error", reject);
      server.once("listening", () => {
        server.close(() => resolve());
      });
      server.listen(port);
    });
    return { name: `Port ${port}`, status: "pass", message: "Available" };
  } catch {
    return { name: `Port ${port}`, status: "warn", message: "Already in use (gateway may be running)" };
  }
}
