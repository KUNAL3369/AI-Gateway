/**
 * Plugin SDK — Storage Plugin Adapter.
 *
 * Wraps the existing storage interfaces (ApiKeyStore, MetricsStore,
 * ConfigurationStore, ProviderStateStore) into the plugin lifecycle.
 *
 * @module plugin/plugins/storage
 */

import type { ApiKeyStore } from "../../storage/api-key-store.js";
import type { MetricsStore } from "../../storage/metrics-store.js";
import type { ConfigurationStore } from "../../storage/configuration-store.js";
import type { ProviderStateStore } from "../../storage/provider-state-store.js";

import { Plugin } from "../interface.js";
import type { PluginManifest, PluginContext } from "../types.js";

// ---------------------------------------------------------------------------
// Storage Plugin Adapter
// ---------------------------------------------------------------------------

/**
 * A storage plugin wraps zero or more store implementations.
 *
 * A single storage plugin can provide multiple store types. For example,
 * a "SQLite Storage" plugin might provide all four store interfaces.
 */
export interface StoragePluginStores {
  readonly apiKeyStore?: ApiKeyStore;
  readonly metricsStore?: MetricsStore;
  readonly configurationStore?: ConfigurationStore;
  readonly providerStateStore?: ProviderStateStore;
}

/**
 * Adapter that wraps storage stores into a plugin.
 *
 * @example
 * ```typescript
 * const sqlitePlugin = new StoragePluginAdapter(
 *   new SqliteApiKeyStore(db),
 *   {
 *     configurationStore: new SqliteConfigurationStore(db),
 *     metricsStore: new SqliteMetricsStore(db),
 *   },
 *   { id: "storage:sqlite", name: "SQLite Storage" }
 * );
 * ```
 */
export class StoragePluginAdapter extends Plugin {
  public readonly manifest: PluginManifest;
  public readonly stores: StoragePluginStores;

  public constructor(
    stores: StoragePluginStores,
    manifestOverrides?: Partial<PluginManifest>
  ) {
    super();
    this.stores = stores;

    const storeKeys = Object.entries(stores)
      .filter(([, v]) => v !== undefined)
      .map(([k]) => k)
      .join(",");

    this.manifest = {
      id: `storage:${storeKeys || "empty"}`,
      name: "Storage Plugin",
      type: "storage" as const,
      version: { major: 1, minor: 0, patch: 0 },
      description: `Storage plugin providing: ${storeKeys || "none"}`,
      entrypoint: "./plugins/storage.js",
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
}
