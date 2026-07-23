/**
 * Plugin SDK — Barrel Export.
 *
 * The plugin framework provides a stable, versioned SDK for building
 * plugins that integrate with the AIGateway routing, authentication,
 * billing, storage, and notification systems.
 *
 * ## Architecture
 *
 * ```
 * Plugin (abstract base)
 *   ├── ProviderPluginAdapter  — wraps ProviderPlugin (LLM providers)
 *   ├── AuthPluginAdapter      — wraps Authenticator (API keys, JWT, OAuth2, etc.)
 *   ├── BillingPluginAdapter   — wraps BillingHook (usage recording)
 *   ├── StoragePluginAdapter   — wraps store interfaces (API keys, metrics, config)
 *   ├── RoutingPluginAdapter   — wraps ScoringDimension (latency, cost, health)
 *   ├── PolicyPlugin           — NEW: rate limits, retry, circuit breaker rules
 *   └── NotificationPluginAdapter — wraps NotificationChannel (SSE, WebSocket)
 *
 * PluginRegistry    — stores and indexes plugin instances
 * PluginLifecycleManager — orchestrates init→start→stop→destroy
 * PluginLoader      — loads plugins from filesystem, hot-reload support
 * ```
 *
 * ## Quick Start
 *
 * ```typescript
 * import { PluginRegistry, PluginLifecycleManager, TestPlugin } from "./plugin/index.js";
 *
 * const registry = new PluginRegistry();
 * const lifecycle = new PluginLifecycleManager(registry);
 *
 * const plugin = new TestPlugin({ id: "my-plugin" });
 * await registry.register(plugin);
 * await lifecycle.initialize("my-plugin");
 * await lifecycle.start("my-plugin");
 * ```
 *
 * @module plugin
 */

// Core SDK
export { Plugin } from "./interface.js";
export { PluginError, PluginTimeoutError, PluginDependencyError, PluginVersionMismatchError } from "./error.js";
export type { PluginErrorCode } from "./error.js";
export { PluginRegistry, CURRENT_SDK_VERSION } from "./registry.js";
export { PluginLifecycleManager } from "./lifecycle.js";
export type { PluginLifecycleOptions } from "./lifecycle.js";
export { PluginLoader } from "./loader.js";
export type { PluginLoaderOptions, LoadPluginResult, LoadDirectoryResult } from "./loader.js";
export { createPluginContext, createPluginLogger } from "./context.js";

// Manifest validation
export {
  validateManifest,
  type ManifestValidationResult,
  type ManifestValidationError,
  type ManifestValidationWarning,
} from "./manifests/validation.js";

// Plugin type adapters
export * from "./plugins/index.js";

// Test utilities
export {
  createMockPluginContext,
  createMockLogger,
  TestPlugin,
  initAndStartPlugin,
  stopAndDestroyPlugin,
} from "./testing.js";
export type { LogEntry } from "./testing.js";

// Core types
export type {
  PluginType,
  PluginVersion,
  PluginManifest,
  PluginState,
  PluginContext,
  PluginLogger,
  PluginConfigEntry,
  PluginPermission,
  PluginEventMap,
} from "./types.js";
export { pluginVersionsEqual, pluginVersionGt } from "./types.js";
