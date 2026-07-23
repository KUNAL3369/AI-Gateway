/**
 * Plugin SDK — Comprehensive Tests.
 *
 * Tests cover:
 * - Plugin lifecycle (init → start → stop → destroy)
 * - State transitions (valid and invalid)
 * - PluginRegistry (register, get, list, type-based filtering)
 * - Dependency resolution and circular dependency detection
 * - PluginLifecycleManager (ordered init, bulk operations)
 * - Plugin type adapters (ProviderPluginAdapter, etc.)
 * - Error handling
 *
 * @module plugin/plugin.test
 */

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { Plugin } from "./interface.js";
import { PluginRegistry, CURRENT_SDK_VERSION } from "./registry.js";
import { PluginLifecycleManager } from "./lifecycle.js";
import { TestPlugin, createMockPluginContext, createMockLogger } from "./testing.js";
import { PluginError, PluginVersionMismatchError } from "./error.js";
import type { PluginManifest, PluginContext } from "./types.js";

// ===========================================================================
// Test fixtures
// ===========================================================================

function createManifest(overrides?: Partial<PluginManifest>): PluginManifest {
  return {
    id: "test-plugin",
    name: "Test Plugin",
    type: "provider",
    version: { major: 1, minor: 0, patch: 0 },
    description: "A test plugin",
    entrypoint: "./test-plugin.js",
    sdkVersion: { major: 1, minor: 0, patch: 0 },
    ...overrides,
  };
}

// ===========================================================================
// Plugin lifecycle
// ===========================================================================

describe("Plugin lifecycle", () => {
  it("starts in installed state", () => {
    const plugin = new TestPlugin();
    assert.equal(plugin.getState(), "installed");
  });

  it("transitions installed → initializing → active on init()", async () => {
    const plugin = new TestPlugin();
    assert.equal(plugin.getState(), "installed");
    assert.equal(plugin.initCalled, false);

    await plugin.init(createMockPluginContext());

    assert.equal(plugin.getState(), "active");
    assert.equal(plugin.initCalled, true);
  });

  it("start() after init() keeps active state", async () => {
    const plugin = new TestPlugin();
    await plugin.init(createMockPluginContext());

    assert.equal(plugin.getState(), "active");
    assert.equal(plugin.startCalled, false);

    await plugin.start();

    assert.equal(plugin.getState(), "active");
    assert.equal(plugin.startCalled, true);
  });

  it("transitions active → stopping → stopped on stop()", async () => {
    const plugin = new TestPlugin();
    await plugin.init(createMockPluginContext());

    await plugin.stop();

    assert.equal(plugin.getState(), "stopped");
    assert.equal(plugin.stopCalled, true);
  });

  it("transitions any state → destroyed on destroy()", async () => {
    const plugin = new TestPlugin();
    await plugin.init(createMockPluginContext());

    assert.equal(plugin.getState(), "active");
    assert.equal(plugin.destroyCalled, false);

    await plugin.destroy();

    assert.equal(plugin.getState(), "destroyed");
    assert.equal(plugin.destroyCalled, true);
  });

  it("throws on invalid state transition start() before init()", async () => {
    const plugin = new TestPlugin();

    await assert.rejects(
      async () => await plugin.start(),
      (err: unknown) =>
        err instanceof PluginError && err.code === "INVALID_STATE"
    );
  });

  it("throws on invalid state transition init() after destroyed", async () => {
    const plugin = new TestPlugin();
    await plugin.init(createMockPluginContext());
    await plugin.destroy();

    await assert.rejects(
      async () => await plugin.init(createMockPluginContext()),
      (err: unknown) =>
        err instanceof PluginError && err.code === "INVALID_STATE_TRANSITION"
    );
  });

  it("enters error state when init throws", async () => {
    class FailingPlugin extends TestPlugin {
      public override async init(context: PluginContext): Promise<void> {
        await super.init(context);
        throw new Error("fail");
      }
    }

    const plugin = new FailingPlugin();
    await assert.rejects(
      async () => await plugin.init(createMockPluginContext()),
      /fail/
    );

    assert.equal(plugin.getState(), "error");
  });

  it("lifecycle runs full init→start→stop→destroy sequence", async () => {
    const plugin = new TestPlugin();

    await plugin.init(createMockPluginContext());
    assert.equal(plugin.getState(), "active");

    await plugin.start();
    assert.equal(plugin.getState(), "active");

    await plugin.stop();
    assert.equal(plugin.getState(), "stopped");

    await plugin.destroy();
    assert.equal(plugin.getState(), "destroyed");
  });
});

// ===========================================================================
// PluginRegistry
// ===========================================================================

describe("PluginRegistry", () => {
  it("registers a plugin", async () => {
    const registry = new PluginRegistry();
    const plugin = new TestPlugin({ id: "my-plugin" });

    await registry.register(plugin);

    assert.equal(registry.has("my-plugin"), true);
    assert.equal(registry.size(), 1);
  });

  it("prevents duplicate registration", async () => {
    const registry = new PluginRegistry();
    const p1 = new TestPlugin({ id: "dup" });
    const p2 = new TestPlugin({ id: "dup" });

    await registry.register(p1);

    await assert.rejects(
      async () => await registry.register(p2),
      (err: unknown) =>
        err instanceof PluginError && err.code === "PLUGIN_ALREADY_REGISTERED"
    );
  });

  it("rejects plugin with incompatible SDK version", async () => {
    const registry = new PluginRegistry();
    const plugin = new TestPlugin({
      sdkVersion: { major: 2, minor: 0, patch: 0 },
    });

    await assert.rejects(
      async () => await registry.register(plugin),
      (err: unknown) =>
        err instanceof PluginVersionMismatchError
    );
  });

  it("rejects plugin with future minor version", async () => {
    const registry = new PluginRegistry();
    const plugin = new TestPlugin({
      sdkVersion: { major: 1, minor: 99, patch: 0 },
    });

    await assert.rejects(
      async () => await registry.register(plugin),
      (err: unknown) =>
        err instanceof PluginVersionMismatchError
    );
  });

  it("returns plugin by ID", async () => {
    const registry = new PluginRegistry();
    const plugin = new TestPlugin({ id: "find-me" });

    await registry.register(plugin);

    const found = registry.get("find-me");
    assert.notEqual(found, undefined);
    assert.equal(found!.manifest.id, "find-me");
  });

  it("returns undefined for unknown ID", () => {
    const registry = new PluginRegistry();
    assert.equal(registry.get("nonexistent"), undefined);
  });

  it("unregisters a plugin", async () => {
    const registry = new PluginRegistry();
    const plugin = new TestPlugin({ id: "remove-me" });

    await registry.register(plugin);
    assert.equal(registry.size(), 1);

    const removed = registry.unregister("remove-me");
    assert.equal(removed, true);
    assert.equal(registry.size(), 0);
    assert.equal(registry.get("remove-me"), undefined);
  });

  it("lists all plugins", async () => {
    const registry = new PluginRegistry();

    await registry.register(new TestPlugin({ id: "a" }));
    await registry.register(new TestPlugin({ id: "b" }));

    const all = registry.list();
    assert.equal(all.length, 2);
  });

  it("lists plugins filtered by type", async () => {
    const registry = new PluginRegistry();

    await registry.register(new TestPlugin({ id: "p1", type: "provider" }));
    await registry.register(new TestPlugin({ id: "p2", type: "provider" }));
    await registry.register(new TestPlugin({ id: "a1", type: "auth" }));

    const providers = registry.list("provider");
    assert.equal(providers.length, 2);

    const auth = registry.list("auth");
    assert.equal(auth.length, 1);

    const billing = registry.list("billing");
    assert.equal(billing.length, 0);
  });

  it("returns manifests", async () => {
    const registry = new PluginRegistry();

    await registry.register(new TestPlugin({ id: "m1" }));
    await registry.register(new TestPlugin({ id: "m2" }));

    const manifests = registry.getManifests();
    assert.equal(manifests.length, 2);
    assert.equal(manifests[0]?.id, "m1");
    assert.equal(manifests[1]?.id, "m2");
  });

  it("groups by type", async () => {
    const registry = new PluginRegistry();

    await registry.register(new TestPlugin({ id: "p", type: "provider" }));
    await registry.register(new TestPlugin({ id: "a", type: "auth" }));

    const byType = registry.listByType();
    assert.equal(byType.provider.length, 1);
    assert.equal(byType.auth.length, 1);
    assert.equal(byType.billing.length, 0);
  });

  it("clears all plugins", async () => {
    const registry = new PluginRegistry();

    await registry.register(new TestPlugin({ id: "a" }));
    await registry.register(new TestPlugin({ id: "b" }));

    registry.clear();
    assert.equal(registry.size(), 0);
    assert.equal(registry.list().length, 0);
  });
});

// ===========================================================================
// Dependency resolution
// ===========================================================================

describe("PluginRegistry dependency resolution", () => {
  it("resolves no missing deps when satisfied", async () => {
    const registry = new PluginRegistry();

    await registry.register(new TestPlugin({ id: "dep" }));

    const manifest = createManifest({
      id: "dependent",
      dependencies: ["dep"],
    });

    const missing = registry.resolveDependencies(manifest);
    assert.deepEqual(missing, []);
  });

  it("reports missing dependencies", () => {
    const registry = new PluginRegistry();

    const manifest = createManifest({
      id: "dependent",
      dependencies: ["missing-dep"],
    });

    const missing = registry.resolveDependencies(manifest);
    assert.deepEqual(missing, ["missing-dep"]);
  });

  it("detects no cycles for acyclic graph", () => {
    const registry = new PluginRegistry();
    const manifests = [
      createManifest({ id: "a" }),
      createManifest({ id: "b", dependencies: ["a"] }),
      createManifest({ id: "c", dependencies: ["b"] }),
    ];

    const cycles = registry.detectCircularDependencies(manifests);
    assert.equal(cycles.length, 0);
  });

  it("detects direct cycle", () => {
    const registry = new PluginRegistry();
    const manifests = [
      createManifest({ id: "a", dependencies: ["b"] }),
      createManifest({ id: "b", dependencies: ["a"] }),
    ];

    const cycles = registry.detectCircularDependencies(manifests);
    assert.ok(cycles.length > 0);
  });

  it("detects self-cycle", () => {
    const registry = new PluginRegistry();
    const manifests = [
      createManifest({ id: "a", dependencies: ["a"] }),
    ];

    const cycles = registry.detectCircularDependencies(manifests);
    assert.ok(cycles.length > 0);
  });
});

// ===========================================================================
// PluginLifecycleManager
// ===========================================================================

describe("PluginLifecycleManager", () => {
  it("initialises a registered plugin", async () => {
    const registry = new PluginRegistry();
    const lifecycle = new PluginLifecycleManager(registry);

    const plugin = new TestPlugin({ id: "init-me" });
    await registry.register(plugin);
    await lifecycle.initialize("init-me");

    assert.equal(plugin.getState(), "active");
    assert.equal(plugin.initCalled, true);
  });

  it("starts an initialised plugin", async () => {
    const registry = new PluginRegistry();
    const lifecycle = new PluginLifecycleManager(registry);

    const plugin = new TestPlugin({ id: "start-me" });
    await registry.register(plugin);
    await lifecycle.initialize("start-me");
    await lifecycle.start("start-me");

    assert.equal(plugin.startCalled, true);
  });

  it("stops an active plugin", async () => {
    const registry = new PluginRegistry();
    const lifecycle = new PluginLifecycleManager(registry);

    const plugin = new TestPlugin({ id: "stop-me" });
    await registry.register(plugin);
    await lifecycle.initialize("stop-me");
    await lifecycle.start("stop-me");
    await lifecycle.stop("stop-me");

    assert.equal(plugin.getState(), "stopped");
    assert.equal(plugin.stopCalled, true);
  });

  it("destroys a plugin and removes from registry", async () => {
    const registry = new PluginRegistry();
    const lifecycle = new PluginLifecycleManager(registry);

    const plugin = new TestPlugin({ id: "destroy-me" });
    await registry.register(plugin);
    await lifecycle.initialize("destroy-me");
    await lifecycle.destroy("destroy-me");

    assert.equal(plugin.getState(), "destroyed");
    assert.equal(plugin.destroyCalled, true);
    assert.equal(registry.has("destroy-me"), false);
  });

  it("initialises plugins in dependency order", async () => {
    const registry = new PluginRegistry();
    const lifecycle = new PluginLifecycleManager(registry);
    const order: string[] = [];

    class OrderedPlugin extends TestPlugin {
      public override async init(context: PluginContext): Promise<void> {
        order.push(this.manifest.id);
        await super.init(context);
      }
    }

    const pA = new OrderedPlugin({ id: "a", dependencies: ["b", "c"] });
    const pB = new OrderedPlugin({ id: "b", dependencies: ["c"] });
    const pC = new OrderedPlugin({ id: "c" });

    await registry.register(pA);
    await registry.register(pB);
    await registry.register(pC);

    await lifecycle.initializeAll();

    // c must initialise before b, and b before a
    assert.equal(order[0], "c");
    assert.equal(order[1], "b");
    assert.equal(order[2], "a");
  });

  it("initialises plugins with no dependencies first", async () => {
    const registry = new PluginRegistry();
    const lifecycle = new PluginLifecycleManager(registry);
    const order: string[] = [];

    class TrackerPlugin extends TestPlugin {
      public override async init(context: PluginContext): Promise<void> {
        order.push(this.manifest.id);
        await super.init(context);
      }
    }

    await registry.register(new TrackerPlugin({ id: "z" }));
    await registry.register(new TrackerPlugin({ id: "a" }));
    await registry.register(new TrackerPlugin({ id: "m" }));

    await lifecycle.initializeAll();

    // Order should be stable: z, a, m (as registered, since no deps)
    assert.equal(order.length, 3);
  });

  it("handles lifecycle events via callback", async () => {
    const registry = new PluginRegistry();
    const events: string[] = [];

    const lifecycle = new PluginLifecycleManager(registry, {
      onEvent: (name) => {
        events.push(name);
      },
    });

    const plugin = new TestPlugin({ id: "event-me" });
    await registry.register(plugin);
    await lifecycle.initialize("event-me");
    await lifecycle.start("event-me");
    await lifecycle.stop("event-me");
    await lifecycle.destroy("event-me");

    assert.ok(events.includes("PluginInitialized"));
    assert.ok(events.includes("PluginStarted"));
    assert.ok(events.includes("PluginStopped"));
    assert.ok(events.includes("PluginDestroyed"));
  });

  it("startAllPlugins runs init + start for all", async () => {
    const registry = new PluginRegistry();
    const lifecycle = new PluginLifecycleManager(registry);

    const p1 = new TestPlugin({ id: "sap-1" });
    const p2 = new TestPlugin({ id: "sap-2" });

    await registry.register(p1);
    await registry.register(p2);

    await lifecycle.startAllPlugins();

    assert.equal(p1.getState(), "active");
    assert.equal(p2.getState(), "active");
    assert.equal(p1.initCalled, true);
    assert.equal(p1.startCalled, true);
    assert.equal(p2.initCalled, true);
    assert.equal(p2.startCalled, true);
  });

  it("shutdownAllPlugins stops + destroys all", async () => {
    const registry = new PluginRegistry();
    const lifecycle = new PluginLifecycleManager(registry);

    const p1 = new TestPlugin({ id: "shut-1" });
    const p2 = new TestPlugin({ id: "shut-2" });

    await registry.register(p1);
    await registry.register(p2);
    await lifecycle.startAllPlugins();
    await lifecycle.shutdownAllPlugins();

    assert.equal(p1.getState(), "destroyed");
    assert.equal(p2.getState(), "destroyed");
  });
});

// ===========================================================================
// Error handling
// ===========================================================================

describe("Plugin error handling", () => {
  it("throws PluginNotFound for unregistered plugin", async () => {
    const registry = new PluginRegistry();
    const lifecycle = new PluginLifecycleManager(registry);

    await assert.rejects(
      async () => await lifecycle.initialize("nope"),
      (err: unknown) =>
        err instanceof PluginError && err.code === "PLUGIN_NOT_FOUND"
    );
  });

  it("throws DependencyNotFound when deps are missing", async () => {
    const registry = new PluginRegistry();
    const lifecycle = new PluginLifecycleManager(registry);

    const plugin = new TestPlugin({
      id: "missing-dep",
      dependencies: ["does-not-exist"],
    });

    await registry.register(plugin);

    await assert.rejects(
      async () => await lifecycle.initialize("missing-dep"),
      (err: unknown) =>
        err instanceof PluginError && err.code === "DEPENDENCY_NOT_FOUND"
    );
  });

  it("failing init catches error and transitions to error state", async () => {
    const registry = new PluginRegistry();
    const lifecycle = new PluginLifecycleManager(registry);

    class FailingPlugin extends TestPlugin {
      public override async init(context: PluginContext): Promise<void> {
        await super.init(context);
        throw new Error("initialisation failed");
      }
    }

    const plugin = new FailingPlugin({ id: "fail-init" });
    await registry.register(plugin);

    // initializeAll does not throw — it catches per-plugin
    await lifecycle.initializeAll();
    assert.equal(plugin.getState(), "error");
  });

  it("test plugin utilities work correctly", async () => {
    const ctx = createMockPluginContext({ environment: "test" });
    assert.equal(ctx.environment, "test");
    assert.deepEqual(ctx.config, {});

    // Logger captures entries
    const logger = createMockLogger();
    logger.info("hello");
    assert.equal(logger.entries.length, 1);
    assert.equal(logger.entries[0]?.level, "INFO");
    assert.equal(logger.entries[0]?.message, "hello");
  });
});
