/**
 * Plugin SDK — Abstract Plugin Base Class.
 *
 * Every plugin in the system extends this base, which enforces the
 * lifecycle contract (init → start → stop → destroy), state tracking,
 * and manifest access.
 *
 * @module plugin/interface
 */

import type { PluginManifest, PluginContext, PluginState } from "./types.js";
import { PluginError } from "./error.js";

/**
 * Abstract base class for all plugins.
 *
 * Subclasses must:
 * 1. Declare a static `manifest` property
 * 2. Implement all four lifecycle methods
 * 3. Call `super.init(context)` / `super.start()` / etc. at the top of
 *    overrides if they need base class behaviour
 *
 * @example
 * ```typescript
 * class MyProviderPlugin extends Plugin {
 *   public readonly manifest = { id: "my-provider", type: "provider", ... };
 *
 *   public async init(context: PluginContext): Promise<void> {
 *     await super.init(context);
 *     // custom init logic
 *   }
 *
 *   public async start(): Promise<void> {
 *     await super.start();
 *     // custom start logic
 *   }
 *
 *   public async stop(): Promise<void> {
 *     // custom stop logic
 *     await super.stop();
 *   }
 *
 *   public async destroy(): Promise<void> {
 *     // custom cleanup
 *     await super.destroy();
 *   }
 * }
 * ```
 */
export abstract class Plugin {
  /** Plugin manifest — every subclass must provide this. */
  public abstract readonly manifest: PluginManifest;

  /** The context received during init(). */
  public context!: PluginContext;

  /** Current lifecycle state. */
  public state: PluginState = "installed";

  // -------------------------------------------------------------------
  // Lifecycle (subclasses must implement)
  // -------------------------------------------------------------------

  /**
   * Initialise the plugin.
   *
   * Called after the plugin is registered and configured. Use this to:
   * - Validate configuration against configSchema
   * - Open connections
   * - Set up internal state
   *
   * @param context - Plugin context with config, logger, runtime dir
   */
  public async init(context: PluginContext): Promise<void> {
    this.transitionTo("initializing");
    this.context = context;
    this.context.logger.info(`Plugin "${this.manifest.id}" initialised`);
    this.transitionTo("active");
  }

  /**
   * Start the plugin.
   *
   * Called after init(). Use this to:
   * - Register event handlers
   * - Begin background processing
   * - Expose capabilities to the system
   */
  public async start(): Promise<void> {
    this.assertState("active");
    this.context.logger.info(`Plugin "${this.manifest.id}" started`);
  }

  /**
   * Stop the plugin gracefully.
   *
   * Called during shutdown or before hot-reload. Use this to:
   * - Drain in-flight work
   * - Unregister event handlers
   * - Close connections
   */
  public async stop(): Promise<void> {
    this.transitionTo("stopping");
    this.context.logger.info(`Plugin "${this.manifest.id}" stopped`);
    this.transitionTo("stopped");
  }

  /**
   * Destroy the plugin — full cleanup.
   *
   * Called when a plugin is permanently removed. After destroy() the
   * instance MUST NOT be reused.
   */
  public async destroy(): Promise<void> {
    this.transitionTo("destroyed");
    this.context.logger.info(`Plugin "${this.manifest.id}" destroyed`);
  }

  // -------------------------------------------------------------------
  // Helpers
  // -------------------------------------------------------------------

  /**
   * Get the current lifecycle state.
   */
  public getState(): PluginState {
    return this.state;
  }

  /**
   * Get the plugin manifest.
   */
  public getManifest(): PluginManifest {
    return this.manifest;
  }

  // -------------------------------------------------------------------
  // Internal state machine
  // -------------------------------------------------------------------

  /**
   * Transition to the target state, throwing on invalid transitions.
   */
  protected transitionTo(target: PluginState): void {
    if (!isValidTransition(this.state, target)) {
      throw new PluginError(
        "INVALID_STATE_TRANSITION",
        `Cannot transition from "${this.state}" to "${target}"`,
        { fromState: this.state, toState: target }
      );
    }

    // On entering "error", do not overwrite with a second error
    if (this.state === "error" && target === "error") return;

    this.state = target;
  }

  /**
   * Transition to error state.
   */
  public setError(error: unknown): void {
    this.state = "error";
    const message = error instanceof Error ? error.message : String(error);

    if (this.context !== undefined) {
      this.context.logger.error(
        `Plugin "${this.manifest.id}" entered error state: ${message}`
      );
    }
  }

  /**
   * Assert that the plugin is in a required state before proceeding.
   */
  protected assertState(required: PluginState): void {
    if (this.state !== required) {
      throw new PluginError(
        "INVALID_STATE",
        `Plugin "${this.manifest.id}" must be in "${required}" state, current: "${this.state}"`,
        { requiredState: required, currentState: this.state }
      );
    }
  }
}

// ---------------------------------------------------------------------------
// State transition table
// ---------------------------------------------------------------------------

const VALID_TRANSITIONS: Record<PluginState, readonly PluginState[]> = {
  installed:    ["initializing", "error"],
  initializing: ["active", "error"],
  active:       ["stopping", "error"],
  stopping:     ["stopped", "error"],
  stopped:      ["initializing", "destroyed", "error"],
  error:        ["stopping", "destroyed"],
  destroyed:    []
};

function isValidTransition(from: PluginState, to: PluginState): boolean {
  return VALID_TRANSITIONS[from]?.includes(to) ?? false;
}
