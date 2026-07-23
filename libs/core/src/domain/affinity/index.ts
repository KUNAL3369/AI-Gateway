export interface ProjectAffinityRule {
  readonly workspacePattern: string;
  readonly accountId?: string;
  readonly providerId?: string;
  readonly modelAlias?: string;
}

export interface AffinityResolution {
  readonly matched: boolean;
  readonly rule?: ProjectAffinityRule;
}
