/**
 * Plugin SDK — Plugin Loader with Hot Reload Support.
 *
 * Loads plugins from the filesystem by manifest path, supports
 * hot reloading via file watching, and validates plugins before
 * registration.
 *
 * @module plugin/loader
 */

import { promises as fs } from "node:fs";
import { watch } from "node:fs";
import * as path from "node:path";
import { randomUUID, createHash } from "node:crypto";

import type { PluginManifest, PluginVersion, PluginConfigEntry } from "./types.js";
import type { Plugin } from "./interface.js";
import { PluginRegistry, CURRENT_SDK_VERSION } from "./registry.js";
import { PluginLifecycleManager } from "./lifecycle.js";
import { PluginError, PluginVersionMismatchError } from "./error.js";

// ---------------------------------------------------------------------------
// Plugin Loader
// ---------------------------------------------------------------------------

export interface PluginLoaderOptions {
  /**
   * Directory to scan for plugin manifests.
   * Default: "./plugins"
   */
  readonly pluginDir?: string;

  /**
   * Whether to enable hot-reload file watching.
   * Default: false
   */
  readonly watch?: boolean;

  /**
   * Poll interval for file watching in ms.
   * Default: 5_000 (5s)
   */
  readonly watchIntervalMs?: number;

  /**
   * Whether to auto-start plugins after loading.
   * Default: true
   */
  readonly autoStart?: boolean;

  /**
   * User-provided config entries for plugins.
   */
  readonly configEntries?: readonly PluginConfigEntry[];
}

/**
 * Result of loading a single plugin.
 */
export interface LoadPluginResult {
  readonly pluginId: string;
  readonly success: boolean;
  readonly error?: string;
}

/**
 * Result of a full load operation.
 */
export interface LoadDirectoryResult {
  readonly loaded: readonly LoadPluginResult[];
  readonly failed: readonly LoadPluginResult[];
  readonly total: number;
}

/**
 * Loads plugins from the filesystem.
 *
 * Supports:
 * - Loading from manifest files (JSON or JS/TS modules)
 * - Hot reload via file watcher
 * - Dynamic import of plugin entrypoints
 */
export class PluginLoader {
  private readonly registry: PluginRegistry;
  private readonly lifecycle: PluginLifecycleManager;
  private readonly options: Required<PluginLoaderOptions>;
  private watcherHandle: ReturnType<typeof watch> | undefined;
  private readonly fileHashes = new Map<string, string>();

  public constructor(
    registry: PluginRegistry,
    lifecycle: PluginLifecycleManager,
    options?: PluginLoaderOptions
  ) {
    this.registry = registry;
    this.lifecycle = lifecycle;
    this.options = {
      pluginDir: options?.pluginDir ?? "./plugins",
      watch: options?.watch ?? false,
      watchIntervalMs: options?.watchIntervalMs ?? 5_000,
      autoStart: options?.autoStart ?? true,
      configEntries: options?.configEntries ?? [],
    };
  }

  // -------------------------------------------------------------------
  // Loading
  // -------------------------------------------------------------------

  /**
   * Load a single plugin from its manifest file.
   *
   * @param manifestPath - Path to the manifest file (JSON or module)
   * @returns Result indicating success or failure
   */
  public async load(manifestPath: string): Promise<LoadPluginResult> {
    try {
      const manifest = await this.loadManifest(manifestPath);
      const entrypoint = this.resolveEntrypoint(manifestPath, manifest.entrypoint);

      // Dynamic import the plugin module
      const moduleExports = await this.importPluginModule(entrypoint);

      // Extract the plugin class (must be a default or named export "Plugin")
      const PluginClass = moduleExports.default ?? moduleExports.Plugin;
      if (PluginClass === undefined || typeof PluginClass !== "function") {
        return {
          pluginId: manifest.id,
          success: false,
          error: `Plugin module "${entrypoint}" must export a default class extending Plugin`,
        };
      }

      // Instantiate
      const plugin: Plugin = new PluginClass() as Plugin;

      // Verify manifest matches
      if (plugin.manifest.id !== manifest.id) {
        return {
          pluginId: manifest.id,
          success: false,
          error: `Manifest id mismatch: file says "${manifest.id}", class says "${plugin.manifest.id}"`,
        };
      }

      // Register
      await this.registry.register(plugin);

      // Auto-start
      if (this.options.autoStart) {
        await this.lifecycle.initialize(manifest.id);
        await this.lifecycle.start(manifest.id);
      }

      return { pluginId: manifest.id, success: true };
    } catch (error) {
      return {
        pluginId: path.basename(manifestPath),
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Load all plugins from a directory.
   *
   * Scans for:
   * - `plugin.json` files (one per plugin)
   * - `*.plugin.json` files
   * - `plugin.js` / `plugin.ts` files with embedded manifests
   *
   * @param dirPath - Directory to scan (defaults to options.pluginDir)
   * @returns Summary of loaded and failed plugins
   */
  public async loadDirectory(
    dirPath?: string
  ): Promise<LoadDirectoryResult> {
    const scanDir = dirPath ?? this.options.pluginDir;
    const results: LoadPluginResult[] = [];

    // Discover manifest files
    const manifestFiles = await this.discoverManifests(scanDir);

    // Load each
    for (const manifestFile of manifestFiles) {
      const result = await this.load(manifestFile);
      results.push(result);
    }

    return {
      loaded: results.filter((r) => r.success),
      failed: results.filter((r) => !r.success),
      total: results.length,
    };
  }

  /**
   * Unload a plugin — stops, destroys, and unregisters it.
   */
  public async unload(pluginId: string): Promise<boolean> {
    if (!this.registry.has(pluginId)) return false;

    await this.lifecycle.destroy(pluginId);
    return true;
  }

  /**
   * Hot-reload a single plugin by ID.
   *
   * 1. Looks up the current plugin's manifest to get the entrypoint
   * 2. Stops and destroys the current instance
   * 3. Clears the module from the import cache
   * 4. Re-imports and registers a fresh instance
   * 5. Initialises and starts the new instance
   */
  public async reload(pluginId: string): Promise<LoadPluginResult> {
    const current = this.registry.get(pluginId);
    if (current === undefined) {
      return {
        pluginId,
        success: false,
        error: `Plugin "${pluginId}" is not registered, cannot reload`,
      };
    }

    const manifest = current.manifest;
    const entrypoint = manifest.entrypoint;

    // Capture old version for the event
    const fromVersion: PluginVersion = {
      major: manifest.version.major,
      minor: manifest.version.minor,
      patch: manifest.version.patch,
    };

    try {
      // Stop and destroy current instance
      await this.lifecycle.stop(pluginId);
      await this.lifecycle.destroy(pluginId);

      // Clear from import cache
      this.clearModuleCache(entrypoint);

      // Re-load
      return await this.load(entrypoint);
    } catch (error) {
      return {
        pluginId,
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  // -------------------------------------------------------------------
  // File watching (hot reload)
  // -------------------------------------------------------------------

  /**
   * Start watching the plugin directory for changes.
   *
   * When a manifest or entrypoint file changes, the corresponding plugin
   * is hot-reloaded automatically.
   */
  public watch(): void {
    if (this.watcherHandle !== undefined) return;

    const dir = this.options.pluginDir;

    this.watcherHandle = watch(dir, async (eventType, filename) => {
      if (filename === null) return;
      if (eventType !== "change") return;

      const fullPath = path.resolve(dir, filename);

      // Debounce: check file hash to avoid duplicate events
      try {
        const content = await fs.readFile(fullPath, "utf-8");
        const newHash = this.hashContent(content);
        const oldHash = this.fileHashes.get(fullPath);

        if (newHash === oldHash) return; // No real change
        this.fileHashes.set(fullPath, newHash);
      } catch {
        // File may have been deleted
        return;
      }

      // Try to find and reload the affected plugin
      for (const plugin of this.registry.list()) {
        if (fullPath.endsWith(plugin.manifest.entrypoint) || fullPath.endsWith(`${plugin.manifest.id}.json`)) {
          await this.reload(plugin.manifest.id);
          break;
        }
      }
    });
  }

  /**
   * Stop watching.
   */
  public unwatch(): void {
    if (this.watcherHandle !== undefined) {
      this.watcherHandle.close();
      this.watcherHandle = undefined;
    }
  }

  // -------------------------------------------------------------------
  // Internal
  // -------------------------------------------------------------------

  /**
   * Load and parse a plugin manifest.
   */
  private async loadManifest(manifestPath: string): Promise<PluginManifest> {
    const content = await fs.readFile(manifestPath, "utf-8");
    const raw = JSON.parse(content) as Record<string, unknown>;

    this.validateManifestShape(raw, manifestPath);

    const manifest = {
      id: String(raw.id),
      name: String(raw.name ?? raw.id),
      type: String(raw.type) as PluginManifest["type"],
      version: raw.version as PluginVersion,
      description: String(raw.description ?? ""),
      entrypoint: String(raw.entrypoint),
      sdkVersion: raw.sdkVersion as PluginVersion,
      ...(raw.author !== undefined ? { author: String(raw.author) } : {}),
      ...(raw.dependencies !== undefined ? { dependencies: raw.dependencies as readonly string[] } : {}),
      ...(raw.configSchema !== undefined ? { configSchema: raw.configSchema as Record<string, unknown> } : {}),
      ...(raw.permissions !== undefined ? { permissions: raw.permissions as PluginManifest["permissions"] } : {}),
    } as PluginManifest;

    return manifest;
  }

  private validateManifestShape(
    raw: Record<string, unknown>,
    manifestPath: string
  ): void {
    const required = ["id", "type", "version", "entrypoint", "sdkVersion"];
    const missing = required.filter((r) => raw[r] === undefined);

    if (missing.length > 0) {
      throw new PluginError(
        "INVALID_MANIFEST",
        `Manifest at "${manifestPath}" is missing required fields: ${missing.join(", ")}`
      );
    }
  }

  /**
   * Resolve the entrypoint path relative to the manifest directory.
   */
  private resolveEntrypoint(
    manifestPath: string,
    entrypoint: string
  ): string {
    const manifestDir = path.dirname(path.resolve(manifestPath));
    return path.resolve(manifestDir, entrypoint);
  }

  /**
   * Dynamically import a plugin module.
   */
  private async importPluginModule(
    entrypoint: string
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  ): Promise<Record<string, any>> {
    try {
      return await import(entrypoint);
    } catch (error) {
      throw new PluginError(
        "LOAD_FAILED",
        `Failed to import plugin module "${entrypoint}": ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  /**
   * Clear Node's module import cache for a given path.
   */
  private clearModuleCache(entrypoint: string): void {
    const resolved = path.resolve(entrypoint);
    delete require.cache[resolved];

    // Also clear any path variants
    for (const key of Object.keys(require.cache)) {
      if (key.includes(resolved)) {
        delete require.cache[key];
      }
    }
  }

  /**
   * Discover all plugin manifest files in a directory.
   */
  private async discoverManifests(dir: string): Promise<string[]> {
    try {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      const manifests: string[] = [];

      for (const entry of entries) {
        if (entry.isFile() && entry.name.endsWith(".json")) {
          manifests.push(path.resolve(dir, entry.name));
        }
      }

      return manifests;
    } catch {
      // Directory may not exist yet
      return [];
    }
  }

  private hashContent(content: string): string {
    return createHash("sha256").update(content).digest("hex");
  }
}
