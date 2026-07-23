/**
 * Plugin SDK — Routing Plugin Adapter.
 *
 * Wraps existing ScoringDimension and SchedulingStrategy interfaces
 * into the plugin lifecycle.
 *
 * @module plugin/plugins/routing
 */

import type { AccountReadModel } from "../../account-manager/read-models.js";
import type {
  ScoringDimension,
  DimensionScoreResult,
  RoutingContext,
} from "../../routing/types.js";

import { Plugin } from "../interface.js";
import type { PluginManifest, PluginContext } from "../types.js";

// ---------------------------------------------------------------------------
// Routing Plugin Adapter (ScoringDimension)
// ---------------------------------------------------------------------------

/**
 * Adapter that wraps a ScoringDimension into the plugin system.
 *
 * @example
 * ```typescript
 * const plugin = new RoutingPluginAdapter(
 *   new LatencyDimension({ latencyTracker, targetLatencyMs: 500 }),
 *   { id: "routing:latency", name: "Latency Scoring" }
 * );
 * ```
 */
export class RoutingPluginAdapter extends Plugin implements ScoringDimension {
  public readonly manifest: PluginManifest;
  public readonly name: string;
  private readonly dimension: ScoringDimension;

  public constructor(
    dimension: ScoringDimension,
    manifestOverrides?: Partial<PluginManifest>
  ) {
    super();
    this.dimension = dimension;
    this.name = dimension.name;

    this.manifest = {
      id: `routing:${dimension.name}`,
      name: `${dimension.name} Routing Dimension`,
      type: "routing" as const,
      version: { major: 1, minor: 0, patch: 0 },
      description: `Routing scoring dimension: ${dimension.name}`,
      entrypoint: `./plugins/routing-${dimension.name}.js`,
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
  // ScoringDimension implementation
  // -------------------------------------------------------------------

  public score(
    account: AccountReadModel,
    context: RoutingContext
  ): DimensionScoreResult {
    this.assertState("active");
    return this.dimension.score(account, context);
  }
}
