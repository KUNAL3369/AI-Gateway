/**
 * Gateway Plugin Integration.
 *
 * Wires the core PluginRegistry, PluginLifecycleManager, and PluginLoader
 * into the GatewayServer startup/shutdown lifecycle. Provides plugin
 * management methods for the REST API and health monitoring.
 *
 * @module server/plugin-integration
 */

import { join } from "node:path";
import {
  PluginRegistry,
  PluginLifecycleManager,
  PluginLoader,
  CURRENT_SDK_VERSION,
} from "@aigateway/core";
import type { PluginType, PluginEventMap, PluginConfigEntry } from "@aigateway/core";

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export interface PluginIntegrationConfig {
  /** Base directory for plugin manifests. Default: "./plugins". */
  readonly pluginDir?: string;

  /** Base directory for plugin runtime data. Default: "./run/plugins". */
  readonly runtimeBaseDir?: string;

  /** Enable hot-reload file watching. Default: false. */
  readonly watch?: boolean;

  /** File watch interval in ms. Default: 5000. */
  readonly watchIntervalMs?: number;

  /** Auto-start plugins after loading. Default: true. */
  readonly autoStart?: boolean;

  /** Per-operation timeout in ms. Default: 30000. */
  readonly operationTimeoutMs?: number;

  /** Environment name. Default: "development". */
  readonly environment?: string;

  /** User-provided plugin config entries. */
  readonly configEntries?: readonly PluginConfigEntry[];

  /** Event callback for lifecycle events. */
  readonly onEvent?: <TName extends keyof PluginEventMap>(
    name: TName,
    payload: PluginEventMap[TName]
  ) => void;
}

// ---------------------------------------------------------------------------
// Plugin status summary (for REST API)
// ---------------------------------------------------------------------------

export interface PluginStatusSummary {
  readonly id: string;
  readonly name: string;
  readonly type: PluginType;
  readonly version: string;
  readonly state: string;
  readonly uptime: number | undefined;
  readonly lastError: string | undefined;
}

export interface PluginHealthStatus {
  readonly pluginId: string;
  readonly healthy: boolean;
  readonly state: string;
  readonly checks: readonly PluginHealthCheck[];
}

export interface PluginHealthCheck {
  readonly name: string;
  readonly status: "ok" | "warning" | "error";
  readonly message: string;
}

// ---------------------------------------------------------------------------
// Integration
// ---------------------------------------------------------------------------

/**
 * Manages plugin lifecycle integration with the GatewayServer.
 *
 * Usage:
 * ```typescript
 * const pluginIntegration = new PluginIntegration({ pluginDir: "./plugins" });
 * await pluginIntegration.startup();
 * // ... server runs ...
 * await pluginIntegration.shutdown();
 * ```
 */
export class PluginIntegration {
  private readonly registry: PluginRegistry;
  private readonly lifecycle: PluginLifecycleManager;
  private readonly loader: PluginLoader;
  private readonly config: Required<PluginIntegrationConfig>;
  private readonly startedAt = new Map<string, number>();
  private readonly errors = new Map<string, string>();

  public constructor(config?: PluginIntegrationConfig) {
    this.config = {
      pluginDir: config?.pluginDir ?? "./plugins",
      runtimeBaseDir: config?.runtimeBaseDir ?? "./run/plugins",
      watch: config?.watch ?? false,
      watchIntervalMs: config?.watchIntervalMs ?? 5_000,
      autoStart: config?.autoStart ?? true,
      operationTimeoutMs: config?.operationTimeoutMs ?? 30_000,
      environment: config?.environment ?? "development",
      configEntries: config?.configEntries ?? [],
      onEvent: config?.onEvent ?? (() => {}),
    };

    this.registry = new PluginRegistry();
    this.lifecycle = new PluginLifecycleManager(this.registry, {
      operationTimeoutMs: this.config.operationTimeoutMs,
      runtimeBaseDir: this.config.runtimeBaseDir,
      environment: this.config.environment,
      onEvent: (name, payload) => {
        this.trackEvent(name, payload);
        this.config.onEvent(name, payload);
      },
    });
    this.loader = new PluginLoader(this.registry, this.lifecycle, {
      pluginDir: this.config.pluginDir,
      watch: false, // Watch started separately after load
      watchIntervalMs: this.config.watchIntervalMs,
      autoStart: false, // We control startup explicitly
      configEntries: this.config.configEntries,
    });
  }

  // -------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------

  /**
   * Load plugins from the plugin directory, initialize, and start them.
   */
  public async startup(): Promise<LoadResult> {
    const loadResult = await this.loader.loadDirectory();

    if (loadResult.loaded.length > 0) {
      // Initialize and start in dependency order
      await this.lifecycle.startAllPlugins();

      // Record startup times
      for (const plugin of this.registry.list()) {
        this.startedAt.set(plugin.manifest.id, Date.now());
      }
    }

    // Start file watching if configured
    if (this.config.watch) {
      this.loader.watch();
    }

    return {
      loaded: loadResult.loaded.length,
      failed: loadResult.failed.length,
      total: loadResult.total,
      plugins: this.registry.list().map((p) => ({
        id: p.manifest.id,
        name: p.manifest.name,
        type: p.manifest.type,
        state: p.getState(),
      })),
    };
  }

  /**
   * Stop watching, stop all plugins, and destroy them.
   */
  public async shutdown(): Promise<void> {
    this.loader.unwatch();
    await this.lifecycle.shutdownAllPlugins();
    this.startedAt.clear();
    this.errors.clear();
    this.registry.clear();
  }

  // -------------------------------------------------------------------
  // Plugin management
  // -------------------------------------------------------------------

  /**
   * List all registered plugins with status.
   */
  public listPlugins(type?: PluginType): readonly PluginStatusSummary[] {
    return this.registry.list(type).map((plugin) => ({
      id: plugin.manifest.id,
      name: plugin.manifest.name,
      type: plugin.manifest.type,
      version: formatVersion(plugin.manifest.version),
      state: plugin.getState(),
      uptime: this.startedAt.get(plugin.manifest.id) !== undefined
        ? Date.now() - (this.startedAt.get(plugin.manifest.id) ?? 0)
        : undefined,
      lastError: this.errors.get(plugin.manifest.id),
    }));
  }

  /**
   * Get status for a single plugin.
   */
  public getPluginStatus(pluginId: string): PluginStatusSummary | undefined {
    const plugin = this.registry.get(pluginId);
    if (plugin === undefined) return undefined;

    return {
      id: plugin.manifest.id,
      name: plugin.manifest.name,
      type: plugin.manifest.type,
      version: formatVersion(plugin.manifest.version),
      state: plugin.getState(),
      uptime: this.startedAt.get(pluginId) !== undefined
        ? Date.now() - (this.startedAt.get(pluginId) ?? 0)
        : undefined,
      lastError: this.errors.get(pluginId),
    };
  }

  /**
   * Get health status for a plugin.
   */
  public getPluginHealth(pluginId: string): PluginHealthStatus | undefined {
    const plugin = this.registry.get(pluginId);
    if (plugin === undefined) return undefined;

    const state = plugin.getState();
    const isHealthy = state === "active";

    const checks: PluginHealthCheck[] = [
      {
        name: "lifecycle",
        status: isHealthy ? "ok" : state === "error" ? "error" : "warning",
        message: `Plugin state: ${state}`,
      },
    ];

    // Check if plugin has been started
    if (this.startedAt.has(pluginId)) {
      checks.push({
        name: "uptime",
        status: "ok",
        message: `Running for ${Date.now() - (this.startedAt.get(pluginId) ?? 0)}ms`,
      });
    }

    // Check for errors
    const lastError = this.errors.get(pluginId);
    if (lastError !== undefined) {
      checks.push({
        name: "error",
        status: "error",
        message: lastError,
      });
    }

    return {
      pluginId,
      healthy: isHealthy && lastError === undefined,
      state,
      checks,
    };
  }

  /**
   * Reload a plugin by ID (hot-reload).
   */
  public async reloadPlugin(pluginId: string): Promise<PluginReloadResult> {
    const result = await this.loader.reload(pluginId);

    if (result.success) {
      this.startedAt.set(pluginId, Date.now());
      this.errors.delete(pluginId);
    }

    return {
      pluginId,
      success: result.success,
      error: result.error,
      newState: this.registry.get(pluginId)?.getState(),
    };
  }

  /**
   * Stop and destroy a plugin by ID.
   */
  public async removePlugin(pluginId: string): Promise<boolean> {
    const result = await this.loader.unload(pluginId);
    this.startedAt.delete(pluginId);
    this.errors.delete(pluginId);
    return result;
  }

  // -------------------------------------------------------------------
  // Accessors (for route wiring)
  // -------------------------------------------------------------------

  /** Expose the registry for external queries. */
  public getRegistry(): PluginRegistry {
    return this.registry;
  }

  /** Expose the lifecycle manager for external operations. */
  public getLifecycle(): PluginLifecycleManager {
    return this.lifecycle;
  }

  /** Expose the loader for external reload operations. */
  public getLoader(): PluginLoader {
    return this.loader;
  }

  /** Get total count of registered plugins. */
  public count(): number {
    return this.registry.size();
  }

  /** Get the SDK version. */
  public getSDKVersion(): string {
    return formatVersion(CURRENT_SDK_VERSION);
  }

  // -------------------------------------------------------------------
  // Internal
  // -------------------------------------------------------------------

  private trackEvent(
    name: keyof PluginEventMap,
    payload: Record<string, unknown>
  ): void {
    const pluginId = payload["pluginId"];
    if (typeof pluginId !== "string") return;

    if (name === "PluginError") {
      this.errors.set(pluginId, String(payload["error"] ?? "Unknown error"));
    } else if (name === "PluginStarted") {
      this.startedAt.set(pluginId, Date.now());
    } else if (name === "PluginStopped") {
      this.startedAt.delete(pluginId);
    } else if (name === "PluginDestroyed") {
      this.startedAt.delete(pluginId);
      this.errors.delete(pluginId);
    }
  }
}

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface LoadResult {
  readonly loaded: number;
  readonly failed: number;
  readonly total: number;
  readonly plugins: readonly {
    readonly id: string;
    readonly name: string;
    readonly type: PluginType;
    readonly state: string;
  }[];
}

export interface PluginReloadResult {
  readonly pluginId: string;
  readonly success: boolean;
  readonly error?: string | undefined;
  readonly newState?: string | undefined;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function formatVersion(version: { major: number; minor: number; patch: number }): string {
  return `${version.major}.${version.minor}.${version.patch}`;
}
