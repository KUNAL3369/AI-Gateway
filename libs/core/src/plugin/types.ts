/**
 * Plugin SDK — Core type definitions.
 *
 * Defines the plugin manifest, versioning, lifecycle states, and
 * permission model that every plugin in the system uses.
 *
 * @module plugin/types
 */

// ---------------------------------------------------------------------------
// Plugin Type
// ---------------------------------------------------------------------------

/**
 * The 7 built-in plugin types.
 *
 * Each type maps to an existing system interface that the plugin wraps:
 * - provider    → ProviderPlugin (LLM provider adapters)
 * - auth        → Authenticator (API key, JWT, OAuth2, OIDC, SAML, LDAP)
 * - billing     → BillingHook (usage recording, rate cards)
 * - storage     → ApiKeyStore, MetricsStore, ConfigurationStore, ProviderStateStore
 * - routing     → ScoringDimension (latency, cost, health, etc.)
 * - policy      → Rate limiting, retry policies, circuit breaker rules
 * - notification → NotificationChannel (SSE, WebSocket)
 */
export type PluginType =
  | "provider"
  | "auth"
  | "billing"
  | "storage"
  | "routing"
  | "policy"
  | "notification";

// ---------------------------------------------------------------------------
// Versioning
// ---------------------------------------------------------------------------

/**
 * Semantic version for plugins and SDK.
 */
export interface PluginVersion {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
}

/**
 * Compare two versions for equality.
 */
export function pluginVersionsEqual(
  a: PluginVersion,
  b: PluginVersion
): boolean {
  return a.major === b.major && a.minor === b.minor && a.patch === b.patch;
}

/**
 * Returns true if version `a` is strictly greater than version `b`.
 */
export function pluginVersionGt(
  a: PluginVersion,
  b: PluginVersion
): boolean {
  if (a.major !== b.major) return a.major > b.major;
  if (a.minor !== b.minor) return a.minor > b.minor;
  return a.patch > b.patch;
}

// ---------------------------------------------------------------------------
// Plugin Manifest
// ---------------------------------------------------------------------------

/**
 * Permissions a plugin can request at registration time.
 *
 * These serve as a capability declaration — the system can audit or deny
 * plugins that request permissions they shouldn't need.
 */
export type PluginPermission =
  | "network"            // Make outbound HTTP/HTTPS requests
  | "filesystem:read"    // Read files from the runtime directory
  | "filesystem:write"   // Write files to the runtime directory
  | "eventbus:publish"   // Publish domain events
  | "eventbus:subscribe" // Subscribe to domain events
  | "runtime:state"      // Read/write runtime state
  | "storage:read"       // Read from persistence stores
  | "storage:write";     // Write to persistence stores

/**
 * Plugin manifest — metadata required at registration.
 *
 * Every plugin must declare its manifest statically. The manifest
 * is the plugin's identity — it drives dependency ordering,
 * permission auditing, and version compatibility checking.
 */
export interface PluginManifest {
  /** Globally unique plugin identifier (e.g. "openai-provider-v2"). */
  readonly id: string;

  /** Human-readable display name. */
  readonly name: string;

  /** Plugin type — determines which system interface it wraps. */
  readonly type: PluginType;

  /** Semantic version of this plugin. */
  readonly version: PluginVersion;

  /** Short description of what this plugin does. */
  readonly description: string;

  /** Author or organisation that created the plugin. */
  readonly author?: string;

  /** Path to the plugin module (used by the hot loader). */
  readonly entrypoint: string;

  /** IDs of plugins this plugin depends on (dependency ordering). */
  readonly dependencies?: readonly string[];

  /**
   * SDK version this plugin was built against.
   * The registry checks compatibility on registration.
   */
  readonly sdkVersion: PluginVersion;

  /**
   * JSON Schema for plugin configuration validation.
   * Passed to a JSON Schema validator on init().
   */
  readonly configSchema?: Record<string, unknown>;

  /**
   * Declared permissions. The system may deny registration if
   * permissions are missing or excessive for the declared type.
   */
  readonly permissions?: readonly PluginPermission[];
}

// ---------------------------------------------------------------------------
// Plugin State
// ---------------------------------------------------------------------------

/**
 * Lifecycle state machine for a plugin instance.
 *
 *   installed → initializing → active → stopping → stopped → destroyed
 *       ↓           ↓
 *     error ←─── error
 *                     ↓
 *                 destroyed
 */
export type PluginState =
  | "installed"    // Discovered / registered, not yet initialised
  | "initializing" // init() in progress
  | "active"       // init() + start() completed, ready for use
  | "stopping"     // stop() in progress
  | "stopped"      // Stopped, can be re-initialised
  | "error"        // Failed during any lifecycle transition
  | "destroyed";   // destroy() called — terminal, cannot be reused

// ---------------------------------------------------------------------------
// Plugin Context
// ---------------------------------------------------------------------------

/**
 * Environment passed to every plugin on init().
 *
 * The context carries the config, a logger scoped to this plugin,
 * a reference to its runtime directory, and optionally an event bus.
 */
export interface PluginContext {
  /** This plugin's resolved configuration (manifest defaults + user overrides). */
  readonly config: Readonly<Record<string, unknown>>;

  /** Plugin-scoped logger. */
  readonly logger: PluginLogger;

  /** Absolute path to this plugin's isolated runtime directory. */
  readonly runtimeDir: string;

  /** Resolved secrets (from the secret store) the plugin is allowed to use. */
  readonly secrets: Readonly<Record<string, string>>;

  /** Environment name this plugin is running in ("development", "production"). */
  readonly environment: string;
}

/**
 * Plugin-scoped logger interface.
 *
 * Plugins MUST NOT use console.log — they receive a logger via context
 * that prefixes messages with the plugin ID and supports levels.
 */
export interface PluginLogger {
  debug(message: string, ...args: unknown[]): void;
  info(message: string, ...args: unknown[]): void;
  warn(message: string, ...args: unknown[]): void;
  error(message: string, ...args: unknown[]): void;
}

// ---------------------------------------------------------------------------
// Plugin Configuration
// ---------------------------------------------------------------------------

/**
 * User-provided configuration for a registered plugin.
 */
export interface PluginConfigEntry {
  /** Must match the manifest id. */
  readonly id: string;

  /** Whether this plugin is enabled. Default true. */
  readonly enabled?: boolean;

  /** Plugin-specific configuration (validated against manifest.configSchema). */
  readonly config?: Readonly<Record<string, unknown>>;

  /** Optional priority for ordering (lower = higher priority). */
  readonly priority?: number;
}

// ---------------------------------------------------------------------------
// Plugin Event Map
// ---------------------------------------------------------------------------

/**
 * Events emitted by the plugin system itself.
 */
export interface PluginEventMap {
  readonly PluginRegistered: {
    readonly pluginId: string;
    readonly type: PluginType;
    readonly version: PluginVersion;
    readonly timestamp: string;
  };

  readonly PluginInitialized: {
    readonly pluginId: string;
    readonly type: PluginType;
    readonly timestamp: string;
  };

  readonly PluginStarted: {
    readonly pluginId: string;
    readonly type: PluginType;
    readonly timestamp: string;
  };

  readonly PluginStopped: {
    readonly pluginId: string;
    readonly type: PluginType;
    readonly timestamp: string;
  };

  readonly PluginDestroyed: {
    readonly pluginId: string;
    readonly type: PluginType;
    readonly timestamp: string;
  };

  readonly PluginError: {
    readonly pluginId: string;
    readonly type: PluginType;
    readonly state: PluginState;
    readonly error: string;
    readonly timestamp: string;
  };

  readonly PluginHotReloaded: {
    readonly pluginId: string;
    readonly type: PluginType;
    readonly fromVersion: PluginVersion;
    readonly toVersion: PluginVersion;
    readonly timestamp: string;
  };
}
