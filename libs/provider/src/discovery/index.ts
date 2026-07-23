import type { RequestContext, ProviderModel } from "@aigateway/core";
import type { ProviderRegistry } from "../registry/index.js";

export interface ProviderDiscovery {
  discover(providerId: string, context: RequestContext): Promise<readonly ProviderModel[]>;
}

export class ConfigDrivenProviderDiscovery implements ProviderDiscovery {
  private readonly registry: ProviderRegistry;

  public constructor(registry: ProviderRegistry) {
    this.registry = registry;
  }

  public async discover(
    providerId: string,
    _context: RequestContext
  ): Promise<readonly ProviderModel[]> {
    const plugin = this.registry.get(providerId);
    if (plugin === undefined) {
      return [];
    }

    return plugin.listModels(_context);
  }
}
