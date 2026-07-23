export interface RouteCandidate {
  readonly providerId: string;
  readonly accountId: string;
  readonly model: string;
  readonly score: number;
  readonly reasons: readonly string[];
}

export interface RouteSelection {
  readonly primary: RouteCandidate;
  readonly fallbacks: readonly RouteCandidate[];
  readonly trace: readonly string[];
}
