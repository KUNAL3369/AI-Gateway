export type AccountStatus =
  | "ACTIVE"
  | "DEGRADED"
  | "HALF_OPEN"
  | "RATE_LIMITED"
  | "QUOTA_EXHAUSTED"
  | "CIRCUIT_OPEN"
  | "COOLDOWN"
  | "DISABLED"
  | "INVALID_CREDENTIALS"
  | "UNKNOWN";

export interface ProviderAccount {
  readonly id: string;
  readonly providerId: string;
  readonly label: string;
  readonly apiKeyRef: string;
  readonly priority: number;
  readonly weight: number;
  readonly enabled: boolean;
  readonly status: AccountStatus;
}

export interface AccountCandidate {
  readonly account: ProviderAccount;
  readonly score: number;
  readonly reasons: readonly string[];
}

export interface ScheduledAccount {
  readonly account: ProviderAccount;
  readonly strategy: string;
  readonly reasons: readonly string[];
}
