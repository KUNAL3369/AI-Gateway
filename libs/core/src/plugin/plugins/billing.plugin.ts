/**
 * Plugin SDK — Billing Plugin Adapter.
 *
 * Wraps the existing BillingHook interface into the plugin lifecycle.
 *
 * @module plugin/plugins/billing
 */

import type { BillingHook, UsageRecord } from "../../billing/types.js";

import { Plugin } from "../interface.js";
import type { PluginManifest, PluginContext } from "../types.js";

// ---------------------------------------------------------------------------
// Billing Plugin Adapter
// ---------------------------------------------------------------------------

/**
 * Adapter that wraps an existing BillingHook into the plugin system.
 *
 * @example
 * ```typescript
 * const plugin = new BillingPluginAdapter(
 *   new LoggingBillingHook(),
 *   { id: "billing:logger", name: "Logging Billing Hook" }
 * );
 * ```
 */
export class BillingPluginAdapter extends Plugin implements BillingHook {
  public readonly manifest: PluginManifest;
  private readonly hook: BillingHook;

  public constructor(
    hook: BillingHook,
    manifestOverrides?: Partial<PluginManifest>
  ) {
    super();
    this.hook = hook;

    this.manifest = {
      id: `billing:${generateHookId(hook)}`,
      name: "Billing Hook",
      type: "billing" as const,
      version: { major: 1, minor: 0, patch: 0 },
      description: "Billing plugin for usage recording",
      entrypoint: "./plugins/billing-hook.js",
      sdkVersion: { major: 1, minor: 0, patch: 0 },
      ...manifestOverrides,
    };
  }

  // -------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------

  public override async init(context: PluginContext): Promise<void> {
    await super.init(context);
  }

  public override async start(): Promise<void> {
    await super.start();
  }

  public override async stop(): Promise<void> {
    await super.stop();
  }

  public override async destroy(): Promise<void> {
    await super.destroy();
  }

  // -------------------------------------------------------------------
  // BillingHook implementation
  // -------------------------------------------------------------------

  public async onRequestComplete(usage: UsageRecord): Promise<void> {
    this.assertState("active");
    return this.hook.onRequestComplete(usage);
  }
}

/**
 * Generate a deterministic hook ID from the constructor name.
 */
function generateHookId(hook: BillingHook): string {
  return hook.constructor?.name?.toLowerCase() ?? "unknown";
}
