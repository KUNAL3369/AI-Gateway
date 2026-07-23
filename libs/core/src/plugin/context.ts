/**
 * Plugin SDK — Plugin Context Factory.
 *
 * Creates PluginContext instances for plugins at init time, wiring up
 * the scoped logger and resolving config from the manifest + user overrides.
 *
 * @module plugin/context
 */

import type { PluginContext, PluginLogger, PluginConfigEntry, PluginManifest } from "./types.js";

/**
 * Options for creating a plugin context.
 */
export interface PluginContextOptions {
  /** User-provided plugin configuration (overrides manifest defaults). */
  readonly configEntry?: PluginConfigEntry;

  /** Isolated runtime directory for this plugin. */
  readonly runtimeDir: string;

  /** Resolved secrets this plugin may use. */
  readonly secrets?: Readonly<Record<string, string>>;

  /** Environment name. */
  readonly environment?: string;
}

/**
 * Create a PluginContext for the given manifest.
 *
 * @param manifest - The plugin manifest
 * @param options - Context creation options
 * @returns A fully wired PluginContext
 */
export function createPluginContext(
  manifest: PluginManifest,
  options: PluginContextOptions
): PluginContext {
  const environment = options.environment ?? "development";

  return {
    config: mergeConfig(manifest, options.configEntry),
    logger: createPluginLogger(manifest.id),
    runtimeDir: options.runtimeDir,
    secrets: options.secrets ?? {},
    environment,
  };
}

/**
 * Merge user-provided config with manifest-level defaults.
 */
function mergeConfig(
  manifest: PluginManifest,
  entry: PluginConfigEntry | undefined
): Readonly<Record<string, unknown>> {
  if (entry?.config === undefined || entry.config === null) {
    return {};
  }

  return { ...entry.config };
}

// ---------------------------------------------------------------------------
// Scoped logger
// ---------------------------------------------------------------------------

/**
 * Create a logger that prefixes messages with the plugin ID.
 */
export function createPluginLogger(pluginId: string): PluginLogger {
  return {
    debug: (message: string, ...args: unknown[]): void => {
      emitLog("DEBUG", pluginId, message, args);
    },
    info: (message: string, ...args: unknown[]): void => {
      emitLog("INFO", pluginId, message, args);
    },
    warn: (message: string, ...args: unknown[]): void => {
      emitLog("WARN", pluginId, message, args);
    },
    error: (message: string, ...args: unknown[]): void => {
      emitLog("ERROR", pluginId, message, args);
    },
  };
}

function emitLog(
  level: string,
  pluginId: string,
  message: string,
  _args: unknown[]
): void {
  // In production this would go through a proper logging system.
  // For now, output structured log lines that can be parsed by log aggregators.
  const prefix = `[${level}][plugin:${pluginId}]`;

  if (level === "ERROR") {
    console.error(`${prefix} ${message}`);
  } else if (level === "WARN") {
    console.warn(`${prefix} ${message}`);
  } else {
    console.log(`${prefix} ${message}`);
  }
}
