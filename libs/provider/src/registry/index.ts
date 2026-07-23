import type { ProviderPlugin } from "@aigateway/core";

export interface ProviderRegistry {
  register(plugin: ProviderPlugin): void;
  get(providerName: string): ProviderPlugin | undefined;
  list(): readonly ProviderPlugin[];
}

export class DefaultProviderRegistry implements ProviderRegistry {
  private readonly plugins = new Map<string, ProviderPlugin>();

  public register(plugin: ProviderPlugin): void {
    this.plugins.set(plugin.name(), plugin);
  }

  public get(providerName: string): ProviderPlugin | undefined {
    return this.plugins.get(providerName);
  }

  public list(): readonly ProviderPlugin[] {
    return Array.from(this.plugins.values());
  }
}
