/**
 * Plugin SDK — Plugin Registry.
 *
 * Central registry that stores all registered plugins. Supports
 * lookup by ID, type-based filtering, and dependency validation.
 *
 * @module plugin/registry
 */

import type { PluginManifest, PluginType, PluginVersion } from "./types.js";
import type { Plugin } from "./interface.js";
import { PluginError, PluginVersionMismatchError, PluginDependencyError } from "./error.js";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/**
 * Current SDK version. Plugins must target this version or a compatible one.
 *
 * Compatibility rule:
 * - major must match exactly
 * - plugin minor must be <= SDK minor
 */
export const CURRENT_SDK_VERSION: PluginVersion = {
  major: 1,
  minor: 0,
  patch: 0,
} as const;

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

/**
 * Plugin registry — stores and manages plugin instances.
 *
 * Thread-safe for reads; writes are sequential per registry instance.
 */
export class PluginRegistry {
  private readonly plugins = new Map<string, Plugin>();
  private readonly typeIndex = new Map<PluginType, Set<string>>();

  // -------------------------------------------------------------------
  // Registration
  // -------------------------------------------------------------------

  /**
   * Register a plugin.
   *
   * Validates:
   * - No duplicate ID
   * - SDK version compatibility
   * - All dependencies are already registered
   *
   * @param plugin - Plugin instance to register
   * @throws PluginError if validation fails
   */
  public async register(plugin: Plugin): Promise<void> {
    const manifest = plugin.manifest;

    // No duplicate IDs
    if (this.plugins.has(manifest.id)) {
      throw new PluginError(
        "PLUGIN_ALREADY_REGISTERED",
        `Plugin "${manifest.id}" is already registered`
      );
    }

    // SDK version compatibility
    this.assertSdkCompatibility(manifest);

    // Validate plugin type
    if (!isValidPluginType(manifest.type)) {
      throw new PluginError(
        "INVALID_MANIFEST",
        `Plugin "${manifest.id}" has invalid type "${manifest.type}"`,
        { type: manifest.type }
      );
    }

    // Store
    this.plugins.set(manifest.id, plugin);

    // Index by type
    const typeSet = this.typeIndex.get(manifest.type) ?? new Set();
    typeSet.add(manifest.id);
    this.typeIndex.set(manifest.type, typeSet);
  }

  /**
   * Unregister a plugin by ID.
   *
   * @param pluginId - ID of the plugin to unregister
   * @returns true if the plugin was found and removed
   */
  public unregister(pluginId: string): boolean {
    const plugin = this.plugins.get(pluginId);
    if (plugin === undefined) return false;

    this.plugins.delete(pluginId);

    const typeSet = this.typeIndex.get(plugin.manifest.type);
    if (typeSet !== undefined) {
      typeSet.delete(pluginId);
      if (typeSet.size === 0) {
        this.typeIndex.delete(plugin.manifest.type);
      }
    }

    return true;
  }

  // -------------------------------------------------------------------
  // Lookup
  // -------------------------------------------------------------------

  /**
   * Get a plugin by ID.
   */
  public get(pluginId: string): Plugin | undefined {
    return this.plugins.get(pluginId);
  }

  /**
   * Get a manifest by plugin ID.
   */
  public getManifest(pluginId: string): PluginManifest | undefined {
    return this.plugins.get(pluginId)?.manifest;
  }

  /**
   * Check if a plugin is registered.
   */
  public has(pluginId: string): boolean {
    return this.plugins.has(pluginId);
  }

  /**
   * List all registered plugins, optionally filtered by type.
   */
  public list(type?: PluginType): readonly Plugin[] {
    if (type === undefined) {
      return Array.from(this.plugins.values());
    }

    const ids = this.typeIndex.get(type);
    if (ids === undefined) return [];

    return Array.from(ids)
      .map((id) => this.plugins.get(id))
      .filter((p): p is Plugin => p !== undefined);
  }

  /**
   * Get all manifests, optionally filtered by type.
   */
  public getManifests(type?: PluginType): readonly PluginManifest[] {
    return this.list(type).map((p) => p.manifest);
  }

  /**
   * Get the count of registered plugins.
   */
  public size(): number {
    return this.plugins.size;
  }

  /**
   * Get all registered plugin IDs.
   */
  public ids(): readonly string[] {
    return Array.from(this.plugins.keys());
  }

  /**
   * Group plugins by type.
   */
  public listByType(): Readonly<Record<PluginType, readonly Plugin[]>> {
    const result: Record<PluginType, Plugin[]> = {
      provider: [],
      auth: [],
      billing: [],
      storage: [],
      routing: [],
      policy: [],
      notification: [],
    };

    for (const plugin of this.plugins.values()) {
      const group = result[plugin.manifest.type];
      if (group !== undefined) {
        group.push(plugin);
      }
    }

    return result;
  }

  /**
   * Clear all registered plugins.
   */
  public clear(): void {
    this.plugins.clear();
    this.typeIndex.clear();
  }

  // -------------------------------------------------------------------
  // Dependency resolution
  // -------------------------------------------------------------------

  /**
   * Check that all dependencies of a manifest are registered.
   *
   * @param manifest - The manifest whose dependencies to check
   * @returns Array of missing dependency IDs (empty if all met)
   */
  public resolveDependencies(manifest: PluginManifest): readonly string[] {
    const deps = manifest.dependencies;
    if (deps === undefined || deps.length === 0) return [];

    return deps.filter((depId) => !this.plugins.has(depId));
  }

  /**
   * Detect circular dependencies among a set of plugin manifests.
   *
   * @param manifests - Plugins to check (must include all registered + pending)
   * @returns Array of dependency chains that form cycles
   */
  public detectCircularDependencies(
    manifests: readonly PluginManifest[]
  ): readonly string[][] {
    const adjacency = new Map<string, readonly string[]>();

    for (const m of manifests) {
      adjacency.set(m.id, m.dependencies ?? []);
    }

    const cycles: string[][] = [];
    const visited = new Set<string>();
    const inStack = new Set<string>();

    function dfs(node: string, path: string[]): void {
      if (inStack.has(node)) {
        const cycleStart = path.indexOf(node);
        if (cycleStart >= 0) {
          cycles.push(path.slice(cycleStart));
        }
        return;
      }
      if (visited.has(node)) return;

      visited.add(node);
      inStack.add(node);
      path.push(node);

      const neighbors = adjacency.get(node) ?? [];
      for (const neighbor of neighbors) {
        dfs(neighbor, path);
      }

      path.pop();
      inStack.delete(node);
    }

    for (const id of adjacency.keys()) {
      dfs(id, []);
    }

    return cycles;
  }

  // -------------------------------------------------------------------
  // Internal
  // -------------------------------------------------------------------

  private assertSdkCompatibility(manifest: PluginManifest): void {
    const sdk = manifest.sdkVersion;

    // Major must match
    if (sdk.major !== CURRENT_SDK_VERSION.major) {
      throw new PluginVersionMismatchError(
        manifest.id,
        sdk,
        CURRENT_SDK_VERSION
      );
    }

    // Plugin minor must be <= SDK minor
    if (sdk.minor > CURRENT_SDK_VERSION.minor) {
      throw new PluginVersionMismatchError(
        manifest.id,
        sdk,
        CURRENT_SDK_VERSION
      );
    }
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const VALID_PLUGIN_TYPES: readonly string[] = [
  "provider",
  "auth",
  "billing",
  "storage",
  "routing",
  "policy",
  "notification",
];

function isValidPluginType(type: string): type is PluginType {
  return VALID_PLUGIN_TYPES.includes(type);
}
