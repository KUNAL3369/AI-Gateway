/**
 * Plugin SDK — Integration Tests.
 *
 * Tests the full plugin lifecycle, registry operations, dependency
 * ordering, error handling, and validation in combination.
 */

import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { PluginRegistry, CURRENT_SDK_VERSION } from "./registry.js";
import { PluginLifecycleManager } from "./lifecycle.js";
import { Plugin } from "./interface.js";
import { PluginError } from "./error.js";
import { validateManifest } from "./manifests/validation.js";
import { TestPlugin, createMockPluginContext } from "./testing.js";
import type { PluginManifest, PluginContext } from "./types.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeManifest(overrides?: Partial<PluginManifest>): PluginManifest {
  return {
    id: overrides?.id ?? `test-${Date.now()}`,
    name: overrides?.name ?? "Test Plugin",
    type: overrides?.type ?? "provider",
    version: overrides?.version ?? { major: 1, minor: 0, patch: 0 },
    description: overrides?.description ?? "A test plugin",
    entrypoint: overrides?.entrypoint ?? "./test-plugin.js",
    sdkVersion: overrides?.sdkVersion ?? CURRENT_SDK_VERSION,
    ...(overrides?.dependencies !== undefined ? { dependencies: overrides.dependencies } : {}),
    ...(overrides?.permissions !== undefined ? { permissions: overrides.permissions } : {}),
    ...(overrides?.configSchema !== undefined ? { configSchema: overrides.configSchema } : {}),
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("Plugin Lifecycle Integration", () => {
  let registry: PluginRegistry;
  let lifecycle: PluginLifecycleManager;

  beforeEach(() => {
    registry = new PluginRegistry();
    lifecycle = new PluginLifecycleManager(registry, {
      operationTimeoutMs: 5_000,
      runtimeBaseDir: "/tmp/test-plugins",
      environment: "test",
    });
  });

  it("should initialize and start a plugin in correct order", async () => {
    const plugin = new TestPlugin({ id: "lifecycle-test" });
    await registry.register(plugin);

    await lifecycle.initialize("lifecycle-test");
    assert.equal(plugin.getState(), "active");
    assert.equal(plugin.initCalled, true);

    await lifecycle.start("lifecycle-test");
    assert.equal(plugin.startCalled, true);
    assert.equal(plugin.getState(), "active");
  });

  it("should stop and destroy a plugin", async () => {
    const plugin = new TestPlugin({ id: "stop-test" });
    await registry.register(plugin);
    await lifecycle.initialize("stop-test");
    await lifecycle.start("stop-test");

    await lifecycle.stop("stop-test");
    assert.equal(plugin.getState(), "stopped");
    assert.equal(plugin.stopCalled, true);

    await lifecycle.destroy("stop-test");
    assert.equal(plugin.getState(), "destroyed");
    assert.equal(plugin.destroyCalled, true);
  });

  it("should handle dependency ordering with topological sort", async () => {
    const base = new TestPlugin({ id: "base" });
    const dep1 = new TestPlugin({ id: "dep1", dependencies: ["base"] });
    const dep2 = new TestPlugin({ id: "dep2", dependencies: ["base"] });
    const app = new TestPlugin({ id: "app", dependencies: ["dep1", "dep2"] });

    await registry.register(base);
    await registry.register(dep1);
    await registry.register(dep2);
    await registry.register(app);

    await lifecycle.startAllPlugins();

    // All should be active
    assert.equal(base.getState(), "active");
    assert.equal(dep1.getState(), "active");
    assert.equal(dep2.getState(), "active");
    assert.equal(app.getState(), "active");
  });

  it("should isolate errors — one failing plugin does not block others", async () => {
    const good = new TestPlugin({ id: "good" });
    const bad = new TestPlugin({ id: "bad" });

    // Make the bad plugin throw on init
    const origInit = bad.init.bind(bad);
    bad.init = async function (context: PluginContext): Promise<void> {
      await origInit(context);
      throw new Error("Intentional failure");
    };

    await registry.register(good);
    await registry.register(bad);

    // initializeAll should continue past the bad plugin
    await lifecycle.initializeAll();

    // The good plugin should still be initialized
    assert.equal(good.getState(), "active");
    // The bad plugin should be in error state
    assert.equal(bad.getState(), "error");
  });

  it("should reject duplicate plugin registration", async () => {
    const p1 = new TestPlugin({ id: "dup-test" });
    const p2 = new TestPlugin({ id: "dup-test" });

    await registry.register(p1);
    await assert.rejects(
      () => registry.register(p2),
      (error: unknown) => {
        assert.ok(error instanceof PluginError);
        assert.equal(error.code, "PLUGIN_ALREADY_REGISTERED");
        return true;
      }
    );
  });

  it("should detect missing dependencies", async () => {
    const plugin = new TestPlugin({ id: "orphan", dependencies: ["nonexistent"] });
    await registry.register(plugin);

    await assert.rejects(
      () => lifecycle.initialize("orphan"),
      (error: unknown) => {
        assert.ok(error instanceof PluginError);
        assert.equal(error.code, "DEPENDENCY_NOT_FOUND");
        return true;
      }
    );
  });

  it("should enforce SDK version compatibility", async () => {
    const plugin = new TestPlugin({
      id: "version-mismatch",
      sdkVersion: { major: 2, minor: 0, patch: 0 },
    });

    await assert.rejects(
      () => registry.register(plugin),
      (error: unknown) => {
        assert.ok(error instanceof PluginError);
        assert.equal(error.code, "VERSION_MISMATCH");
        return true;
      }
    );
  });

  it("should unregister and clear registry", async () => {
    const p1 = new TestPlugin({ id: "a" });
    const p2 = new TestPlugin({ id: "b" });

    await registry.register(p1);
    await registry.register(p2);
    assert.equal(registry.size(), 2);

    registry.unregister("a");
    assert.equal(registry.size(), 1);
    assert.equal(registry.has("a"), false);
    assert.equal(registry.has("b"), true);

    registry.clear();
    assert.equal(registry.size(), 0);
  });

  it("should list plugins by type", async () => {
    const provider = new TestPlugin({ id: "prov", type: "provider" });
    const auth = new TestPlugin({ id: "auth", type: "auth" });
    const policy = new TestPlugin({ id: "pol", type: "policy" });

    await registry.register(provider);
    await registry.register(auth);
    await registry.register(policy);

    const providers = registry.list("provider");
    assert.equal(providers.length, 1);
    assert.equal(providers[0]?.manifest.id, "prov");

    const authPlugins = registry.list("auth");
    assert.equal(authPlugins.length, 1);
    assert.equal(authPlugins[0]?.manifest.id, "auth");
  });

  it("should detect circular dependencies", async () => {
    const manifests = [
      makeManifest({ id: "a", dependencies: ["b"] }),
      makeManifest({ id: "b", dependencies: ["c"] }),
      makeManifest({ id: "c", dependencies: ["a"] }),
    ];

    const cycles = registry.detectCircularDependencies(manifests);
    assert.ok(cycles.length > 0, "Should detect at least one cycle");
  });

  it("should handle full shutdown in reverse dependency order", async () => {
    const base = new TestPlugin({ id: "base" });
    const app = new TestPlugin({ id: "app", dependencies: ["base"] });

    await registry.register(base);
    await registry.register(app);

    await lifecycle.startAllPlugins();
    assert.equal(base.getState(), "active");
    assert.equal(app.getState(), "active");

    await lifecycle.shutdownAllPlugins();

    // Both should be destroyed
    assert.equal(base.getState(), "destroyed");
    assert.equal(app.getState(), "destroyed");
  });
});

// ---------------------------------------------------------------------------
// Manifest Validation Tests
// ---------------------------------------------------------------------------

describe("Manifest Validation", () => {
  it("should validate a complete, valid manifest", () => {
    const result = validateManifest({
      id: "my-plugin",
      name: "My Plugin",
      type: "provider",
      version: { major: 1, minor: 0, patch: 0 },
      description: "A valid plugin",
      entrypoint: "./dist/plugin.js",
      sdkVersion: CURRENT_SDK_VERSION,
    });

    assert.equal(result.valid, true);
    assert.equal(result.errors.length, 0);
  });

  it("should reject manifest with missing required fields", () => {
    const result = validateManifest({
      id: "incomplete",
    });

    assert.equal(result.valid, false);
    assert.ok(result.errors.length > 0);
  });

  it("should reject invalid plugin type", () => {
    const result = validateManifest({
      id: "bad-type",
      name: "Bad",
      type: "invalid",
      version: { major: 1, minor: 0, patch: 0 },
      description: "Bad",
      entrypoint: "./plugin.js",
      sdkVersion: CURRENT_SDK_VERSION,
    });

    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.field === "type"));
  });

  it("should reject SDK version mismatch", () => {
    const result = validateManifest({
      id: "sdk-mismatch",
      name: "Bad SDK",
      type: "provider",
      version: { major: 1, minor: 0, patch: 0 },
      description: "Bad",
      entrypoint: "./plugin.js",
      sdkVersion: { major: 99, minor: 0, patch: 0 },
    });

    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.field === "sdkVersion"));
  });

  it("should reject invalid version format", () => {
    const result = validateManifest({
      id: "bad-version",
      name: "Bad Version",
      type: "provider",
      version: { major: "1", minor: 0, patch: 0 },
      description: "Bad",
      entrypoint: "./plugin.js",
      sdkVersion: CURRENT_SDK_VERSION,
    });

    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.field.includes("version")));
  });

  it("should warn about ID with spaces", () => {
    const result = validateManifest({
      id: "has spaces",
      name: "Spacy",
      type: "provider",
      version: { major: 1, minor: 0, patch: 0 },
      description: "Has spaces",
      entrypoint: "./plugin.js",
      sdkVersion: CURRENT_SDK_VERSION,
    });

    assert.equal(result.valid, true); // warnings don't make it invalid
    assert.ok(result.warnings.some((w) => w.field === "id"));
  });

  it("should warn about uppercase in ID", () => {
    const result = validateManifest({
      id: "MyPlugin",
      name: "Upper",
      type: "provider",
      version: { major: 1, minor: 0, patch: 0 },
      description: "Upper ID",
      entrypoint: "./plugin.js",
      sdkVersion: CURRENT_SDK_VERSION,
    });

    assert.equal(result.valid, true);
    assert.ok(result.warnings.some((w) => w.field === "id"));
  });

  it("should reject self-dependency", () => {
    const result = validateManifest({
      id: "self-ref",
      name: "Self",
      type: "provider",
      version: { major: 1, minor: 0, patch: 0 },
      description: "Self",
      entrypoint: "./plugin.js",
      sdkVersion: CURRENT_SDK_VERSION,
      dependencies: ["self-ref"],
    });

    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.field === "dependencies"));
  });

  it("should validate permissions array", () => {
    const result = validateManifest({
      id: "bad-perms",
      name: "Bad Perms",
      type: "provider",
      version: { major: 1, minor: 0, patch: 0 },
      description: "Bad",
      entrypoint: "./plugin.js",
      sdkVersion: CURRENT_SDK_VERSION,
      permissions: ["network", "invalid:perm"],
    });

    assert.equal(result.valid, false);
    assert.ok(result.errors.some((e) => e.field === "permissions"));
  });

  it("should accept valid permissions", () => {
    const result = validateManifest({
      id: "good-perms",
      name: "Good Perms",
      type: "provider",
      version: { major: 1, minor: 0, patch: 0 },
      description: "Good",
      entrypoint: "./plugin.js",
      sdkVersion: CURRENT_SDK_VERSION,
      permissions: ["network", "filesystem:read", "eventbus:publish"],
    });

    assert.equal(result.valid, true);
    assert.equal(result.errors.length, 0);
  });
});

// ---------------------------------------------------------------------------
// Plugin State Machine Tests
// ---------------------------------------------------------------------------

describe("Plugin State Machine", () => {
  it("should follow the full lifecycle", async () => {
    const plugin = new TestPlugin({ id: "state-test" });

    assert.equal(plugin.getState(), "installed");

    await plugin.init(createMockPluginContext());
    assert.equal(plugin.getState(), "active");

    await plugin.start();
    assert.equal(plugin.getState(), "active");

    await plugin.stop();
    assert.equal(plugin.getState(), "stopped");

    await plugin.destroy();
    assert.equal(plugin.getState(), "destroyed");
  });

  it("should reject invalid transitions", async () => {
    const plugin = new TestPlugin({ id: "bad-transition" });

    // installed → stopping is invalid
    assert.throws(
      () => { plugin.testTransitionTo("stopping"); },
      (error: unknown) => {
        assert.ok(error instanceof PluginError);
        assert.equal(error.code, "INVALID_STATE_TRANSITION");
        return true;
      }
    );
  });

  it("should allow re-initialization from stopped state", async () => {
    const plugin = new TestPlugin({ id: "reinit" });

    await plugin.init(createMockPluginContext());
    await plugin.start();
    await plugin.stop();

    assert.equal(plugin.getState(), "stopped");

    // Can re-init from stopped
    await plugin.init(createMockPluginContext());
    assert.equal(plugin.getState(), "active");
  });

  it("should handle error state transitions", async () => {
    const plugin = new TestPlugin({ id: "error-test" });

    await plugin.init(createMockPluginContext());

    // Set error state
    plugin.setError(new Error("Something went wrong"));
    assert.equal(plugin.getState(), "error");

    // From error, can go to stopping
    await plugin.stop();
    assert.equal(plugin.getState(), "stopped");

    // From stopped, can go to destroyed
    await plugin.destroy();
    assert.equal(plugin.getState(), "destroyed");
  });

  it("should provide manifest via getManifest()", async () => {
    const plugin = new TestPlugin({ id: "manifest-test" });
    const manifest = plugin.getManifest();
    assert.equal(manifest.id, "manifest-test");
    assert.equal(manifest.type, "provider");
  });
});
