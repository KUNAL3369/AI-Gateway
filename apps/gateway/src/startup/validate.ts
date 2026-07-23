/**
 * Startup validation — runs critical checks before the server starts.
 *
 * Checks: config file exists, Node.js version, port availability,
 * provider API key presence.
 */

import { access } from "node:fs/promises";
import { createConnection } from "node:net";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type StartupValidationResult =
  | { readonly ok: true; readonly warnings: readonly string[] }
  | { readonly ok: false; readonly fatal: string; readonly warnings: readonly string[] };

// ---------------------------------------------------------------------------
// Provider → environment variable mapping
// ---------------------------------------------------------------------------

const PROVIDER_ENV_MAP: Record<string, string> = {
  openai: "OPENAI_API_KEY",
  anthropic: "ANTHROPIC_API_KEY",
  google: "GOOGLE_API_KEY",
  gemini: "GOOGLE_API_KEY",
  openrouter: "OPENROUTER_API_KEY",
  deepseek: "DEEPSEEK_API_KEY",
  mistral: "MISTRAL_API_KEY",
};

// ---------------------------------------------------------------------------
// Validation checks
// ---------------------------------------------------------------------------

async function checkConfigFile(configPath: string): Promise<string | null> {
  try {
    await access(configPath);
    return null; // no error
  } catch {
    return `Configuration file not found: ${configPath}`;
  }
}

function checkNodeVersion(): string | null {
  const major = parseInt(process.version.slice(1), 10);
  if (major < 22) {
    return `Node.js >= 22.0.0 required, found ${process.version}`;
  }
  return null;
}

function checkPortAvailability(host: string, port: number): Promise<string | null> {
  if (port < 1 || port > 65535) {
    return Promise.resolve(`Invalid port number: ${port}`);
  }

  return new Promise((resolve) => {
    const socket = createConnection({ host, port, timeout: 2000 });

    socket.on("connect", () => {
      socket.destroy();
      resolve(`Port ${port} on ${host} is already in use`);
    });

    socket.on("error", (err: NodeJS.ErrnoException) => {
      socket.destroy();
      if (err.code === "ECONNREFUSED") {
        resolve(null); // port is free
      } else {
        resolve(null); // other errors — assume available
      }
    });

    socket.on("timeout", () => {
      socket.destroy();
      resolve(`Port ${port} check timed out`);
    });

    // Safety timeout
    setTimeout(() => {
      socket.destroy();
      resolve(null);
    }, 2500);
  });
}

function checkProviderKeys(providers: Record<string, unknown>): string | null {
  const warnings: string[] = [];

  for (const [id, providerConfig] of Object.entries(providers)) {
    const config = providerConfig as { enabled?: boolean };
    if (config.enabled === false) {
      continue;
    }

    const envVar = PROVIDER_ENV_MAP[id];
    if (envVar === undefined) {
      continue; // unknown provider type, skip
    }

    if (!process.env[envVar]) {
      warnings.push(`Provider "${id}" enabled but ${envVar} is not set`);
    }
  }

  if (warnings.length > 0) {
    return warnings.join("; ");
  }
  return null;
}

// ---------------------------------------------------------------------------
// Main validation function
// ---------------------------------------------------------------------------

export interface StartupValidationInput {
  readonly configPath: string;
  readonly host?: string;
  readonly port?: number;
  readonly providers?: Record<string, unknown>;
}

export async function validateStartup(
  input: StartupValidationInput
): Promise<StartupValidationResult> {
  const warnings: string[] = [];

  // 1. Config file exists (fatal)
  const configFileError = await checkConfigFile(input.configPath);
  if (configFileError !== null) {
    return { ok: false, fatal: configFileError, warnings };
  }

  // 2. Node.js version (fatal)
  const versionError = checkNodeVersion();
  if (versionError !== null) {
    return { ok: false, fatal: versionError, warnings };
  }

  // 3. Port availability (warning)
  const host = input.host ?? "127.0.0.1";
  const port = input.port ?? 8787;
  const portWarning = await checkPortAvailability(host, port);
  if (portWarning !== null) {
    warnings.push(portWarning);
  }

  // 4. Provider API keys (warning)
  if (input.providers !== undefined) {
    const keyWarning = checkProviderKeys(input.providers);
    if (keyWarning !== null) {
      warnings.push(keyWarning);
    }
  }

  return { ok: true, warnings };
}
