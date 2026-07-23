/**
 * Plugin SDK — Error types.
 *
 * @module plugin/error
 */

import type { PluginState, PluginType, PluginVersion } from "./types.js";

/**
 * Error codes for plugin system failures.
 */
export type PluginErrorCode =
  | "INVALID_MANIFEST"
  | "INCOMPATIBLE_SDK_VERSION"
  | "PLUGIN_NOT_FOUND"
  | "PLUGIN_ALREADY_REGISTERED"
  | "PLUGIN_NOT_REGISTERED"
  | "INVALID_STATE"
  | "INVALID_STATE_TRANSITION"
  | "INIT_FAILED"
  | "START_FAILED"
  | "STOP_FAILED"
  | "DESTROY_FAILED"
  | "LOAD_FAILED"
  | "HOT_RELOAD_FAILED"
  | "DEPENDENCY_NOT_FOUND"
  | "DEPENDENCY_NOT_ACTIVE"
  | "CIRCULAR_DEPENDENCY"
  | "PERMISSION_DENIED"
  | "CONFIG_VALIDATION_FAILED"
  | "TYPE_MISMATCH";

/**
 * Structured error for the plugin system.
 */
export class PluginError extends Error {
  public readonly code: PluginErrorCode;
  public readonly details: Record<string, unknown> | undefined;

  public constructor(
    code: PluginErrorCode,
    message: string,
    details?: Record<string, unknown> | undefined
  ) {
    super(`[${code}] ${message}`);
    this.name = "PluginError";
    this.code = code;
    this.details = details;
  }
}

/**
 * Error thrown when a plugin operation times out.
 */
export class PluginTimeoutError extends PluginError {
  public constructor(
    pluginId: string,
    operation: string,
    timeoutMs: number
  ) {
    super(
      "INIT_FAILED",
      `Plugin "${pluginId}" timed out during "${operation}" after ${timeoutMs}ms`,
      { pluginId, operation, timeoutMs }
    );
    this.name = "PluginTimeoutError";
  }
}

/**
 * Error thrown when a dependency cannot be resolved.
 */
export class PluginDependencyError extends PluginError {
  public constructor(
    pluginId: string,
    dependencyId: string,
    reason: string
  ) {
    super(
      "DEPENDENCY_NOT_FOUND",
      `Plugin "${pluginId}" has unmet dependency "${dependencyId}": ${reason}`,
      { pluginId, dependencyId, reason }
    );
    this.name = "PluginDependencyError";
  }
}

/**
 * Error thrown when a plugin's declared SDK version is incompatible
 * with the runtime SDK version.
 */
export class PluginVersionMismatchError extends PluginError {
  public readonly pluginVersion: PluginVersion;
  public readonly sdkVersion: PluginVersion;

  public constructor(
    pluginId: string,
    pluginVersion: PluginVersion,
    sdkVersion: PluginVersion
  ) {
    super(
      "INCOMPATIBLE_SDK_VERSION",
      `Plugin "${pluginId}" targets SDK ${formatVersion(pluginVersion)} but runtime is ${formatVersion(sdkVersion)}`,
      { pluginId, pluginVersion, sdkVersion }
    );
    this.name = "PluginVersionMismatchError";
    this.pluginVersion = pluginVersion;
    this.sdkVersion = sdkVersion;
  }
}

function formatVersion(v: PluginVersion): string {
  return `${v.major}.${v.minor}.${v.patch}`;
}
