import type { AccountStatus } from "../domain/account/index.js";
import type { ProviderAccount } from "../domain/account/index.js";
import type { AccountRuntimeState } from "../state/index.js";

/**
 * Immutable read model that combines static account configuration
 * with dynamic runtime state.
 */
export interface AccountReadModel {
  readonly id: string;
  readonly providerId: string;
  readonly label: string;
  readonly apiKeyRef: string;
  readonly priority: number;
  readonly weight: number;
  readonly enabled: boolean;
  readonly status: AccountStatus;
  readonly successCount: number;
  readonly failureCount: number;
  readonly lastUsedAt?: string;
  readonly cooldownUntil?: string;
}

/**
 * Build an immutable AccountReadModel from a ProviderAccount (config)
 * and an optional AccountRuntimeState.
 *
 * When runtime state is missing, static config defaults are used.
 */
export function createAccountReadModel(
  account: ProviderAccount,
  state: AccountRuntimeState | undefined
): AccountReadModel {
  return Object.freeze({
    id: account.id,
    providerId: account.providerId,
    label: account.label,
    apiKeyRef: account.apiKeyRef,
    priority: account.priority,
    weight: account.weight,
    enabled: state?.enabled ?? account.enabled,
    status: state?.status ?? (account.status as AccountStatus) ?? "UNKNOWN" as AccountStatus,
    successCount: state?.successCount ?? 0,
    failureCount: state?.failureCount ?? 0,
    ...(state?.lastUsedAt === undefined ? {} : { lastUsedAt: state.lastUsedAt }),
    ...(state?.cooldownUntil === undefined ? {} : { cooldownUntil: state.cooldownUntil })
  });
}
