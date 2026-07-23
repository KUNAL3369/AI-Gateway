export interface ModelAlias {
  readonly name: string;
  readonly routes: readonly ModelRoutePreference[];
}

export interface ModelRoutePreference {
  readonly providerId: string;
  readonly model: string;
  readonly accountId?: string;
}
