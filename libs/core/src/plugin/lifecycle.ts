/**
 * Plugin SDK — Lifecycle Manager.
 *
 * Orchestrates the init → start → stop → destroy lifecycle for all
 * registered plugins. Supports ordered initialisation by dependency
 * graph, timeout protection, and error isolation (one failing plugin
 * does not prevent others from proceeding).
 *
 * @module plugin/lifecycle
 */

import type { PluginType, PluginVersion, PluginEventMap } from "./types.js";
import type { Plugin } from "./interface.js";
import { PluginRegistry } from "./registry.js";
import { PluginError, PluginTimeoutError } from "./error.js";
import { createPluginContext, type PluginContextOptions } from "./context.js";

// ---------------------------------------------------------------------------
// Options
// ---------------------------------------------------------------------------

export interface PluginLifecycleOptions {
  /** Per-operation timeout in ms. Default: 30_000 (30s). */
  readonly operationTimeoutMs?: number;

  /** Base runtime directory for plugin isolation. Default: "./run/plugins". */
  readonly runtimeBaseDir?: string;

  /** Environment name. Default: "development". */
  readonly environment?: string;

  /** Event emitter for lifecycle events (optional). */
  readonly onEvent?: <TName extends keyof PluginEventMap>(
    name: TName,
    payload: PluginEventMap[TName]
  ) => void;
}

// ---------------------------------------------------------------------------
// Lifecycle Manager
// ---------------------------------------------------------------------------

/**
 * Manages plugin lifecycle transitions with dependency ordering.
 */
export class PluginLifecycleManager {
  private readonly registry: PluginRegistry;
  private readonly options: Required<PluginLifecycleOptions>;

  public constructor(
    registry: PluginRegistry,
    options?: PluginLifecycleOptions
  ) {
    this.registry = registry;
    this.options = {
      operationTimeoutMs: options?.operationTimeoutMs ?? 30_000,
      runtimeBaseDir: options?.runtimeBaseDir ?? "./run/plugins",
      environment: options?.environment ?? "development",
      onEvent: options?.onEvent ?? (() => {}),
    };
  }

  // -------------------------------------------------------------------
  // Single-plugin lifecycle
  // -------------------------------------------------------------------

  /**
   * Initialise a single plugin.
   *
   * Validates dependencies first, then calls plugin.init() with a
   * fully wired context.
   */
  public async initialize(pluginId: string): Promise<void> {
    const plugin = this.resolvePlugin(pluginId);

    // Validate dependencies
    const missing = this.registry.resolveDependencies(plugin.manifest);
    if (missing.length > 0) {
      throw new PluginError(
        "DEPENDENCY_NOT_FOUND",
        `Plugin "${pluginId}" has missing dependencies: ${missing.join(", ")}`
      );
    }

    // Check all dependencies are active
    for (const depId of plugin.manifest.dependencies ?? []) {
      const dep = this.registry.get(depId);
      if (dep === undefined) {
        // Already caught above, but guard for consistency
        continue;
      }
      if (dep.state !== "active") {
        throw new PluginError(
          "DEPENDENCY_NOT_ACTIVE",
          `Plugin "${pluginId}" dependency "${depId}" is in state "${dep.state}", expected "active"`
        );
      }
    }

    const context = createPluginContext(plugin.manifest, {
      runtimeDir: `${this.options.runtimeBaseDir}/${pluginId}`,
      environment: this.options.environment,
    });

    await this.timebox(
      pluginId,
      "init",
      () => plugin.init(context)
    );

    this.emit("PluginInitialized", {
      pluginId,
      type: plugin.manifest.type,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Start a single plugin.
   */
  public async start(pluginId: string): Promise<void> {
    const plugin = this.resolvePlugin(pluginId);

    await this.timebox(
      pluginId,
      "start",
      () => plugin.start()
    );

    this.emit("PluginStarted", {
      pluginId,
      type: plugin.manifest.type,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Stop a single plugin.
   */
  public async stop(pluginId: string): Promise<void> {
    const plugin = this.resolvePlugin(pluginId);

    await this.timebox(
      pluginId,
      "stop",
      () => plugin.stop()
    );

    this.emit("PluginStopped", {
      pluginId,
      type: plugin.manifest.type,
      timestamp: new Date().toISOString(),
    });
  }

  /**
   * Destroy a single plugin (terminal cleanup).
   */
  public async destroy(pluginId: string): Promise<void> {
    const plugin = this.resolvePlugin(pluginId);

    try {
      await this.timebox(
        pluginId,
        "destroy",
        () => plugin.destroy()
      );
    } finally {
      this.registry.unregister(pluginId);
    }

    this.emit("PluginDestroyed", {
      pluginId,
      type: plugin.manifest.type,
      timestamp: new Date().toISOString(),
    });
  }

  // -------------------------------------------------------------------
  // Bulk operations
  // -------------------------------------------------------------------

  /**
   * Initialise all registered plugins in dependency order.
   *
   * Uses topological sort so that dependencies initialise before
   * the plugins that depend on them.
   */
  public async initializeAll(): Promise<void> {
    const ordered = this.topologicalSort();

    for (const pluginId of ordered) {
      const plugin = this.registry.get(pluginId);
      if (plugin === undefined) continue;
      if (plugin.state !== "installed") continue;

      try {
        await this.initialize(pluginId);
      } catch (error) {
        plugin.setError(error);
        this.emit("PluginError", {
          pluginId,
          type: plugin.manifest.type,
          state: plugin.state,
          error: error instanceof Error ? error.message : String(error),
          timestamp: new Date().toISOString(),
        });
      }
    }
  }

  /**
   * Start all initialised plugins.
   */
  public async startAll(): Promise<void> {
    const plugins = this.registry.list();

    for (const plugin of plugins) {
      if (plugin.state !== "active") continue;

      try {
        await this.start(plugin.manifest.id);
      } catch (error) {
        plugin.setError(error);
        this.emit("PluginError", {
          pluginId: plugin.manifest.id,
          type: plugin.manifest.type,
          state: plugin.state,
          error: error instanceof Error ? error.message : String(error),
          timestamp: new Date().toISOString(),
        });
      }
    }
  }

  /**
   * Stop all active plugins (reverse dependency order).
   */
  public async stopAll(): Promise<void> {
    const ordered = [...this.topologicalSort()].reverse();

    for (const pluginId of ordered) {
      const plugin = this.registry.get(pluginId);
      if (plugin === undefined) continue;
      if (plugin.state !== "active") continue;

      try {
        await this.stop(pluginId);
      } catch (error) {
        plugin.setError(error);
        this.emit("PluginError", {
          pluginId: plugin.manifest.id,
          type: plugin.manifest.type,
          state: plugin.state,
          error: error instanceof Error ? error.message : String(error),
          timestamp: new Date().toISOString(),
        });
      }
    }
  }

  /**
   * Destroy all plugins (reverse dependency order).
   */
  public async destroyAll(): Promise<void> {
    const ordered = [...this.topologicalSort()].reverse();

    for (const pluginId of ordered) {
      const plugin = this.registry.get(pluginId);
      if (plugin === undefined) continue;

      try {
        await this.destroy(pluginId);
      } catch {
        // Destroy is best-effort — continue regardless
      }
    }
  }

  /**
   * Full lifecycle: initialise + start all plugins in dependency order.
   */
  public async startAllPlugins(): Promise<void> {
    await this.initializeAll();
    await this.startAll();
  }

  /**
   * Full shutdown: stop + destroy all plugins in reverse order.
   */
  public async shutdownAllPlugins(): Promise<void> {
    await this.stopAll();
    await this.destroyAll();
  }

  // -------------------------------------------------------------------
  // Internal
  // -------------------------------------------------------------------

  /**
   * Resolve a plugin by ID or throw.
   */
  private resolvePlugin(pluginId: string): Plugin {
    const plugin = this.registry.get(pluginId);
    if (plugin === undefined) {
      throw new PluginError(
        "PLUGIN_NOT_FOUND",
        `Plugin "${pluginId}" is not registered`
      );
    }
    return plugin;
  }

  /**
   * Execute an operation with a timeout guard.
   */
  private async timebox(
    pluginId: string,
    operation: string,
    fn: () => Promise<void>
  ): Promise<void> {
    const timeoutMs = this.options.operationTimeoutMs;

    const result = await Promise.race([
      fn(),
      new Promise<never>((_, reject) =>
        setTimeout(
          () =>
            reject(
              new PluginTimeoutError(pluginId, operation, timeoutMs)
            ),
          timeoutMs
        )
      ),
    ]);

    return result;
  }

  /**
   * Topological sort of registered plugins by their dependency graph.
   *
   * Uses Kahn's algorithm. Plugins with no dependencies come first.
   */
  private topologicalSort(): readonly string[] {
    const manifests = this.registry.getManifests();
    const inDegree = new Map<string, number>();
    const adjacency = new Map<string, string[]>(); // dependent → dependencies
    const reverseAdj = new Map<string, string[]>(); // dependency → dependents

    for (const m of manifests) {
      inDegree.set(m.id, 0);
      adjacency.set(m.id, []);
      reverseAdj.set(m.id, []);
    }

    for (const m of manifests) {
      for (const depId of m.dependencies ?? []) {
        adjacency.get(m.id)?.push(depId);
        reverseAdj.get(depId)?.push(m.id);
        inDegree.set(m.id, (inDegree.get(m.id) ?? 0) + 1);
      }
    }

    // Start with nodes that have no dependencies
    const queue: string[] = [];
    for (const [id, degree] of inDegree) {
      if (degree === 0) queue.push(id);
    }

    const sorted: string[] = [];
    while (queue.length > 0) {
      const node = queue.shift()!;
      sorted.push(node);

      const dependents = reverseAdj.get(node) ?? [];
      for (const dependent of dependents) {
        const newDegree = (inDegree.get(dependent) ?? 1) - 1;
        inDegree.set(dependent, newDegree);
        if (newDegree === 0) {
          queue.push(dependent);
        }
      }
    }

    return sorted;
  }

  private emit<TName extends keyof PluginEventMap>(
    name: TName,
    payload: PluginEventMap[TName]
  ): void {
    this.options.onEvent(name, payload);
  }
}
