# AIGateway Plugin SDK

Stable, versioned SDK for building plugins that integrate with the AIGateway
routing, authentication, billing, storage, and notification systems.

## Table of Contents

1. [Architecture Overview](#architecture-overview)
2. [Plugin Types](#plugin-types)
3. [Lifecycle](#lifecycle)
4. [Quick Start](#quick-start)
5. [Creating a Plugin](#creating-a-plugin)
6. [Hot Loading](#hot-loading)
7. [Dependency Management](#dependency-management)
8. [Testing](#testing)
9. [Best Practices](#best-practices)

---

## Architecture Overview

```
                                  ┌──────────────────────┐
                                  │    PluginRegistry     │
                                  │  (store + index)      │
                                  └──────┬───────────────┘
                                         │
                                  ┌──────▼───────────────┐
                                  │ PluginLifecycleManager │
                                  │ (init→start→stop→destroy)│
                                  └──────┬───────────────┘
                                         │
         ┌────────────────────────────────┼────────────────────────────┐
         ▼                                ▼                            ▼
┌─────────────────┐           ┌─────────────────────┐     ┌──────────────────┐
│  PluginLoader    │           │   Plugin (abstract)  │     │  PluginContext    │
│  (hot reload)    │           │   ▲   ▲   ▲   ▲   ▲  │     │  (config, logger) │
└─────────────────┘           └───┼───┼───┼───┼───┼──┘     └──────────────────┘
                                  │   │   │   │   │
              ┌───────────────────┘   │   │   │   └──────────────────┐
              ▼                       ▼   ▼   ▼                      ▼
    ┌────────────────┐    ┌──────────────┐    ┌─────────────────┐
    │ProviderPlugin  │    │AuthPlugin    │    │BillingPlugin    │
    │Adapter         │    │Adapter       │    │Adapter          │
    │  wraps         │    │  wraps       │    │  wraps          │
    │  ProviderPlugin│    │  Authenticator│   │  BillingHook    │
    └────────────────┘    └──────────────┘    └─────────────────┘

    ┌────────────────┐    ┌──────────────┐    ┌─────────────────┐
    │StoragePlugin   │    │RoutingPlugin │    │Notification     │
    │Adapter         │    │Adapter       │    │PluginAdapter    │
    │  wraps stores  │    │  wraps       │    │  wraps          │
    │                │    │  ScoringDim  │    │  Notification   │
    └────────────────┘    └──────────────┘    └─────────────────┘

    ┌────────────────┐
    │PolicyPlugin    │
    │  (new type)    │
    │  rate limits,  │
    │  retry, CB     │
    └────────────────┘
```

## Plugin Types

The SDK supports 7 plugin types, each mapping to an existing system interface:

| # | Type | Wraps | Purpose | Existing Interface |
|---|------|-------|---------|-------------------|
| 1 | `provider` | `ProviderPluginAdapter` | LLM provider adapters | `ProviderPlugin` |
| 2 | `auth` | `AuthPluginAdapter` | Authentication providers | `Authenticator` |
| 3 | `billing` | `BillingPluginAdapter` | Usage recording and billing | `BillingHook` |
| 4 | `storage` | `StoragePluginAdapter` | Persistence backends | Stores interfaces |
| 5 | `routing` | `RoutingPluginAdapter` | Scoring dimensions | `ScoringDimension` |
| 6 | `policy` | `PolicyPlugin` | Rate limits, retry, circuit breaker | *(new abstraction)* |
| 7 | `notification` | `NotificationPluginAdapter` | Event notification channels | `NotificationChannel` |

## Lifecycle

Every plugin follows a strict lifecycle:

```
installed → initializing → active → stopping → stopped → destroyed
    |           |              |         |          |
    ▼           ▼              ▼         ▼          ▼
  error       error          error     error     destroyed
```

| Phase | Method | What to Do |
|-------|--------|------------|
| init | `init(context)` | Validate config, open connections, set up state |
| start | `start()` | Register handlers, begin processing |
| stop | `stop()` | Drain work, close connections gracefully |
| destroy | `destroy()` | Full cleanup, release all resources |

**Timeout protection:** Each lifecycle operation is guarded by a configurable
timeout (default 30s). If a plugin hangs during init/start/stop/destroy, the
operation times out and the plugin transitions to error state — the rest of
the system continues unaffected.

**Error isolation:** When a plugin fails during lifecycle transitions, the
LifecycleManager catches the error, transitions the plugin to error state,
emits a `PluginError` event, and continues with the next plugin.

## Quick Start

### 1. Register and run a plugin programmatically

```typescript
import {
  PluginRegistry,
  PluginLifecycleManager,
  TestPlugin,
  createMockPluginContext,
} from "@aigateway/core";

const registry = new PluginRegistry();
const lifecycle = new PluginLifecycleManager(registry);

// Create a plugin
const plugin = new TestPlugin({
  id: "my-first-plugin",
  type: "provider",
});

// Register it
await registry.register(plugin);

// Initialise with context
await lifecycle.initialize("my-first-plugin");

// Start it
await lifecycle.start("my-first-plugin");

// Use it (check state)
console.log(plugin.getState()); // "active"

// Shutdown
await lifecycle.shutdownAllPlugins();
```

### 2. Wrap an existing component

```typescript
import {
  PluginRegistry,
  PluginLifecycleManager,
  ProviderPluginAdapter,
} from "@aigateway/core";
import { OpenAIProvider } from "@aigateway/provider";

const registry = new PluginRegistry();
const lifecycle = new PluginLifecycleManager(registry);

// Wrap the existing OpenAI provider
const plugin = new ProviderPluginAdapter(
  new OpenAIProvider("${OPENAI_API_KEY}"),
  {
    id: "provider:openai",
    name: "OpenAI Provider Plugin",
    version: { major: 1, minor: 0, patch: 0 },
  }
);

await registry.register(plugin);
await lifecycle.startAllPlugins();

// Use it — plugin implements ProviderPlugin
const models = await plugin.listModels(context);
```

### 3. Load from filesystem

```json
// plugins/openai-provider/plugin.json
{
  "id": "provider:openai",
  "name": "OpenAI Provider",
  "type": "provider",
  "version": { "major": 1, "minor": 0, "patch": 0 },
  "entrypoint": "./dist/openai-provider-plugin.js",
  "sdkVersion": { "major": 1, "minor": 0, "patch": 0 }
}
```

```typescript
import { PluginRegistry, PluginLifecycleManager, PluginLoader } from "@aigateway/core";

const registry = new PluginRegistry();
const lifecycle = new PluginLifecycleManager(registry);
const loader = new PluginLoader(registry, lifecycle, {
  pluginDir: "./plugins",
  autoStart: true,
});

// Load all plugins from directory
const result = await loader.loadDirectory();
console.log(`Loaded ${result.loaded.length} plugins`);
```

## Creating a Plugin

### Minimal plugin

```typescript
import { Plugin, type PluginManifest, type PluginContext } from "@aigateway/core";

export class MyMinimalPlugin extends Plugin {
  public readonly manifest: PluginManifest = {
    id: "example:minimal",
    name: "Minimal Example",
    type: "policy",
    version: { major: 1, minor: 0, patch: 0 },
    description: "A minimal plugin example",
    entrypoint: "./my-minimal-plugin.js",
    sdkVersion: { major: 1, minor: 0, patch: 0 },
  };

  public override async init(context: PluginContext): Promise<void> {
    await super.init(context);
    // Custom initialisation
  }
}
```

### Provider plugin

```typescript
import {
  Plugin,
  ProviderPluginAdapter,
  type PluginManifest,
} from "@aigateway/core";
import { OpenAIProvider } from "@aigateway/provider";

const adapter = new ProviderPluginAdapter(
  new OpenAIProvider("${OPENAI_API_KEY}"),
  {
    id: "provider:openai-v2",
    name: "OpenAI Provider v2",
    version: { major: 2, minor: 0, patch: 0 },
    description: "Updated OpenAI provider with streaming improvements",
  }
);

await registry.register(adapter);
```

### Policy plugin

```typescript
import { PolicyPlugin, type PolicyRule, type PolicyContext, type PolicyResult } from "@aigateway/core";

export class MyPolicy extends PolicyPlugin {
  public readonly manifest = {
    id: "policy:my-rules",
    name: "My Policy Rules",
    type: "policy" as const,
    version: { major: 1, minor: 0, patch: 0 },
    description: "Custom policy rules",
    entrypoint: "./my-policy.js",
    sdkVersion: { major: 1, minor: 0, patch: 0 },
  };

  public get rules(): readonly PolicyRule[] {
    return [
      {
        name: "weekend-discount",
        type: "rate_limit",
        priority: 5,
        evaluate: (ctx) => ({
          allowed: true,
          metadata: { discountActive: isWeekend() },
        }),
      },
    ];
  }
}
```

## Hot Loading

The `PluginLoader` supports hot reloading plugins from the filesystem:

```typescript
const loader = new PluginLoader(registry, lifecycle, {
  pluginDir: "./plugins",
  watch: true,             // Enable file watching
  watchIntervalMs: 3000,   // Check every 3s
  autoStart: true,         // Auto-init and start after loading
});

// Load all plugins
await loader.loadDirectory();

// The watcher will auto-reload plugins when files change.
// Or trigger a manual reload:
await loader.reload("provider:openai");

// Stop watching
loader.unwatch();
```

Hot-reload flow:
1. Plugin is stopped gracefully (drains in-flight work)
2. Plugin is destroyed and unregistered
3. Module cache is cleared
4. Fresh instance is loaded and registered
5. Plugin is initialised and started

## Dependency Management

Plugins can declare dependencies on other plugins. The LifecycleManager
ensures correct ordering:

```typescript
const analyticsPlugin = new TestPlugin({
  id: "analytics",
  type: "billing",
});

const dashboardPlugin = new TestPlugin({
  id: "dashboard",
  type: "storage",
  dependencies: ["analytics"],  // ← declares dependency
});

// LifecycleManager ensures analytics initialises BEFORE dashboard
await lifecycle.initializeAll();
// Order: analytics → dashboard

// And dashboard stops BEFORE analytics
await lifecycle.shutdownAllPlugins();
// Order: dashboard → analytics
```

### Circular Dependency Detection

The registry detects cycles:

```typescript
const cycles = registry.detectCircularDependencies(manifests);
if (cycles.length > 0) {
  console.error(`Circular dependencies detected: ${JSON.stringify(cycles)}`);
}
```

## Testing

```typescript
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  PluginRegistry,
  PluginLifecycleManager,
  TestPlugin,
  createMockPluginContext,
  createMockLogger,
} from "@aigateway/core";

it("plugin lifecycle works", async () => {
  const plugin = new TestPlugin({ id: "test-1" });
  const ctx = createMockPluginContext();

  await plugin.init(ctx);
  assert.equal(plugin.getState(), "active");

  await plugin.start();
  await plugin.stop();
  assert.equal(plugin.getState(), "stopped");

  await plugin.destroy();
  assert.equal(plugin.getState(), "destroyed");
});

it("mock logger captures entries", () => {
  const logger = createMockLogger();
  logger.info("hello");
  assert.equal(logger.entries.length, 1);
  assert.equal(logger.entries[0]?.level, "INFO");
});
```

## Best Practices

### 1. Keep plugins focused

Each plugin should wrap a single concern. If a plugin does two unrelated things,
split it into two plugins.

### 2. Declare accurate permissions

Only request the permissions your plugin actually needs. A plugin that only
makes HTTP calls should not request `filesystem:write`.

### 3. Use the manifest for identity

The `id` field is the plugin's stable identity. Never change it between versions.
If the plugin fundamentally changes, create a new ID and deprecate the old one.

### 4. Handle lifecycle failures gracefully

If `init()` fails, clean up any partial state before throwing. The system will
transition the plugin to error state and continue.

### 5. Implement stop() for clean shutdown

Even if your plugin has no persistent state, implement `stop()` to drain
in-flight work. This matters for hot-reload (the old instance gets `stop()`
before the new one starts).

### 6. Use the scoped logger

Always use `this.context.logger` instead of `console.log`. The plugin logger
prefixes messages with the plugin ID and supports structured logging.

### 7. Version your config schema

If your plugin accepts configuration, version the `configSchema`. Breaking
changes to the schema should coincide with a major version bump.

### 8. Test with TestPlugin

Use `TestPlugin` for testing the plugin infrastructure and `createMockPluginContext()`
for unit-testing your plugin in isolation.

---

## Manifest Validation

The SDK provides a `validateManifest()` function for validating plugin manifests
against the expected schema:

```typescript
import { validateManifest } from "@aigateway/core";

const result = validateManifest({
  id: "my-plugin",
  name: "My Plugin",
  type: "provider",
  version: { major: 1, minor: 0, patch: 0 },
  description: "Does something useful",
  entrypoint: "./dist/my-plugin.js",
  sdkVersion: { major: 1, minor: 0, patch: 0 },
  permissions: ["network"],
});

if (!result.valid) {
  for (const error of result.errors) {
    console.error(`${error.field}: ${error.message}`);
  }
}

// Warnings are non-fatal (e.g., uppercase ID, spaces)
for (const warning of result.warnings) {
  console.warn(`${warning.field}: ${warning.message}`);
}
```

### What Gets Validated

| Check | Severity | Description |
|-------|----------|-------------|
| Required fields | Error | `id`, `name`, `type`, `version`, `description`, `entrypoint`, `sdkVersion` |
| Version format | Error | `{major, minor, patch}` must be non-negative integers |
| SDK compatibility | Error | Major must match; minor must be ≤ SDK minor |
| Plugin type | Error | Must be one of the 7 built-in types |
| Permissions | Error | Must be valid permission strings |
| Entrypoint | Error | Must not be empty |
| Self-dependency | Error | Plugin cannot depend on itself |
| ID spaces | Warning | Spaces in IDs are discouraged |
| ID uppercase | Warning | Lowercase IDs are recommended |
| configSchema | Error | Must be a JSON Schema object if provided |

---

## Gateway Integration

The plugin system integrates with the GatewayServer via `PluginIntegration`:

```typescript
import { GatewayServer } from "./server/index.js";

const server = new GatewayServer({
  host: "0.0.0.0",
  port: 3000,
  // ... other options ...
  pluginConfig: {
    pluginDir: "./plugins",
    runtimeBaseDir: "./run/plugins",
    autoStart: true,
    watch: process.env.NODE_ENV !== "production",
  },
});

await server.start();
// Plugins are automatically loaded and started during server.start()
// Plugins are automatically stopped and destroyed during server.stop()
```

### REST API

When `pluginConfig` is provided, the following endpoints are registered:

| Method | Path | Description |
|--------|------|-------------|
| `GET` | `/plugins` | List all plugins with status |
| `GET` | `/plugins/:id` | Get single plugin status |
| `GET` | `/plugins/:id/health` | Health check for a plugin |
| `POST` | `/plugins/:id/reload` | Hot-reload a plugin |
| `DELETE` | `/plugins/:id` | Remove a plugin |

### Example: Listing Plugins

```bash
curl http://localhost:3000/plugins
```

Response:

```json
{
  "ok": true,
  "value": {
    "plugins": [
      {
        "id": "provider:openai",
        "name": "OpenAI Provider",
        "type": "provider",
        "version": "1.0.0",
        "state": "active",
        "uptime": 123456,
        "lastError": null
      }
    ],
    "total": 1,
    "sdkVersion": "1.0.0"
  }
}
```

### Example: Health Check

```bash
curl http://localhost:3000/plugins/provider:openai/health
```

Response (healthy):

```json
{
  "ok": true,
  "value": {
    "pluginId": "provider:openai",
    "healthy": true,
    "state": "active",
    "checks": [
      { "name": "lifecycle", "status": "ok", "message": "Plugin state: active" },
      { "name": "uptime", "status": "ok", "message": "Running for 123456ms" }
    ]
  }
}
```

Response (unhealthy):

```json
{
  "ok": false,
  "value": {
    "pluginId": "provider:openai",
    "healthy": false,
    "state": "error",
    "checks": [
      { "name": "lifecycle", "status": "error", "message": "Plugin state: error" },
      { "name": "error", "status": "error", "message": "Connection timeout" }
    ]
  }
}
```

### Example: Hot-Reload

```bash
curl -X POST http://localhost:3000/plugins/provider:openai/reload
```

Response:

```json
{
  "ok": true,
  "value": {
    "pluginId": "provider:openai",
    "newState": "active"
  }
}
```

---

## Programmatic Usage

### PluginIntegration

For programmatic plugin management (e.g., in tests or custom servers):

```typescript
import { PluginIntegration } from "./server/plugin-integration.js";

const integration = new PluginIntegration({
  pluginDir: "./plugins",
  autoStart: true,
});

// Startup: load, initialize, start all plugins
const result = await integration.startup();
console.log(`Loaded ${result.loaded} plugins, ${result.failed} failed`);

// Query
const plugins = integration.listPlugins();
const status = integration.getPluginStatus("provider:openai");
const health = integration.getPluginHealth("provider:openai");

// Management
await integration.reloadPlugin("provider:openai");
await integration.removePlugin("policy:rate-limits");

// Shutdown
await integration.shutdown();
```

---

## Environment Variables

| Variable | Default | Description |
|----------|---------|-------------|
| `AIGATEWAY_PLUGIN_DIR` | `./plugins` | Plugin manifest directory |
| `AIGATEWAY_PLUGIN_WATCH` | `false` | Enable hot-reload file watching |
| `AIGATEWAY_PLUGIN_ENVIRONMENT` | `development` | Environment name for plugins |
