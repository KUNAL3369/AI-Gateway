import { request as undiciRequest } from "undici";
import { uptime } from "node:os";

interface GatewayStatus {
  readonly healthy: boolean;
  readonly uptime: string;
  readonly version: string;
  readonly requestCount?: number;
  readonly activeConnections?: number;
  readonly memoryUsage?: string;
}

/**
 * Enhanced status command — richer output with uptime, metrics, and memory.
 */
export async function handleStatus(url?: string): Promise<void> {
  const baseUrl = url ?? "http://localhost:8787";

  console.log("\n📊 AIGateway Status\n");
  console.log("─".repeat(50));

  // Check health
  const health = await fetchHealth(baseUrl);
  if (health !== null) {
    console.log(`Status:    ${health.healthy ? "✅ Healthy" : "❌ Unhealthy"}`);
    console.log(`Version:   ${health.version}`);
    console.log(`Uptime:    ${health.uptime}`);
  } else {
    console.log("Status:    ❌ Cannot connect to gateway");
    console.log(`URL:       ${baseUrl}`);
    console.log("");
    console.log("The gateway may not be running. Start it with:");
    console.log("  aigateway start <config-path>");
    process.exit(1);
  }

  // System info
  const memUsage = process.memoryUsage();
  const heapUsedMB = (memUsage.heapUsed / 1024 / 1024).toFixed(1);
  const heapTotalMB = (memUsage.heapTotal / 1024 / 1024).toFixed(1);
  const rssUsedMB = (memUsage.rss / 1024 / 1024).toFixed(1);

  console.log("");
  console.log("System:");
  console.log(`  Node.js:   ${process.version}`);
  console.log(`  Platform:  ${process.platform}/${process.arch}`);
  console.log(`  Uptime:    ${formatDuration(uptime())}`);
  console.log("");
  console.log("Memory:");
  console.log(`  Heap:      ${heapUsedMB}MB / ${heapTotalMB}MB`);
  console.log(`  RSS:       ${rssUsedMB}MB`);
  console.log("─".repeat(50));
}

async function fetchHealth(baseUrl: string): Promise<GatewayStatus | null> {
  try {
    const response = await undiciRequest(`${baseUrl}/health`, {
      method: "GET",
      signal: AbortSignal.timeout(5_000)
    });

    if (response.statusCode !== 200) return null;

    const body = (await response.body.json()) as Record<string, unknown>;

    return {
      healthy: true,
      version: String(body.version ?? "unknown"),
      uptime: String(body.uptime ?? "unknown")
    };
  } catch {
    return null;
  }
}

function formatDuration(seconds: number): string {
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);

  const parts: string[] = [];
  if (days > 0) parts.push(`${days}d`);
  if (hours > 0) parts.push(`${hours}h`);
  if (minutes > 0) parts.push(`${minutes}m`);
  parts.push(`${secs}s`);

  return parts.join(" ");
}
