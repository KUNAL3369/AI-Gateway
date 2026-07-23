/**
 * Plugin SDK — Test Utilities.
 *
 * Helpers for writing plugin tests: mock contexts, fake registries,
 * and lifecycle helpers.
 *
 * @module plugin/testing
 */

import { randomUUID } from "node:crypto";
import type { PluginContext, PluginLogger, PluginManifest } from "./types.js";
import { Plugin } from "./interface.js";
import { PluginRegistry } from "./registry.js";

// ---------------------------------------------------------------------------
// Mock Plugin Context
// ---------------------------------------------------------------------------

/**
 * Create a mock PluginContext for testing a plugin in isolation.
 */
export function createMockPluginContext(
  overrides?: Partial<PluginContext>
): PluginContext {
  return {
    config: {},
    logger: createMockLogger(),
    runtimeDir: "/tmp/plugins-test",
    secrets: {},
    environment: "test",
    ...overrides,
  };
}

// ---------------------------------------------------------------------------
// Mock Logger
// ---------------------------------------------------------------------------

/**
 * Create a mock logger that captures log entries for assertions.
 */
export function createMockLogger(): PluginLogger & {
  readonly entries: readonly LogEntry[];
  clear(): void;
} {
  const entries: LogEntry[] = [];

  return {
    entries,

    debug(message: string, ...args: unknown[]): void {
      entries.push({ level: "DEBUG", message, args });
    },
    info(message: string, ...args: unknown[]): void {
      entries.push({ level: "INFO", message, args });
    },
    warn(message: string, ...args: unknown[]): void {
      entries.push({ level: "WARN", message, args });
    },
    error(message: string, ...args: unknown[]): void {
      entries.push({ level: "ERROR", message, args });
    },

    clear(): void {
      entries.length = 0;
    },
  };
}

export interface LogEntry {
  readonly level: string;
  readonly message: string;
  readonly args: readonly unknown[];
}

// ---------------------------------------------------------------------------
// Test Plugin (concrete stub for testing the framework itself)
// ---------------------------------------------------------------------------

/**
 * A minimal concrete plugin for testing the SDK infrastructure.
 *
 * Override lifecycle methods to simulate specific behaviours
 * (success, failure, timeout).
 */
export class TestPlugin extends Plugin {
  public readonly manifest: PluginManifest;

  public initCalled = false;
  public startCalled = false;
  public stopCalled = false;
  public destroyCalled = false;

  public constructor(overrides?: Partial<PluginManifest>) {
    super();
    this.manifest = {
      id: overrides?.id ?? `test-plugin-${randomUUID().slice(0, 8)}`,
      name: overrides?.name ?? "Test Plugin",
      type: overrides?.type ?? "provider",
      version: overrides?.version ?? { major: 1, minor: 0, patch: 0 },
      description: overrides?.description ?? "Test plugin for SDK testing",
      entrypoint: overrides?.entrypoint ?? "./test-plugin.js",
      sdkVersion: overrides?.sdkVersion ?? { major: 1, minor: 0, patch: 0 },
      ...(overrides?.dependencies !== undefined ? { dependencies: overrides.dependencies } : {}),
      ...(overrides?.permissions !== undefined ? { permissions: overrides.permissions } : {}),
    };
  }

  public override async init(context: PluginContext): Promise<void> {
    await super.init(context);
    this.initCalled = true;
  }

  public override async start(): Promise<void> {
    await super.start();
    this.startCalled = true;
  }

  public override async stop(): Promise<void> {
    await super.stop();
    this.stopCalled = true;
  }

  public override async destroy(): Promise<void> {
    await super.destroy();
    this.destroyCalled = true;
  }

  /** Expose protected transitionTo for testing invalid transitions. */
  public testTransitionTo(target: Parameters<Plugin["transitionTo"]>[0]): void {
    this.transitionTo(target);
  }
}

// ---------------------------------------------------------------------------
// Fake Lifecycle (for integration tests without file system)
// ---------------------------------------------------------------------------

/**
 * Fully initialise and start a plugin using a real registry + lifecycle.
 *
 * Convenience wrapper for integration tests.
 */
export async function initAndStartPlugin(
  registry: PluginRegistry,
  plugin: Plugin
): Promise<void> {
  await registry.register(plugin);
  await plugin.init(createMockPluginContext());
  await plugin.start();
}

/**
 * Stop and destroy a plugin, cleaning up the registry.
 */
export async function stopAndDestroyPlugin(
  registry: PluginRegistry,
  pluginId: string
): Promise<void> {
  const plugin = registry.get(pluginId);
  if (plugin === undefined) return;

  await plugin.stop();
  await plugin.destroy();
  registry.unregister(pluginId);
}
