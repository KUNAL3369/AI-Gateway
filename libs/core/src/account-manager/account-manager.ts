import { randomUUID } from "node:crypto";

import type { Result } from "@aigateway/shared";

import type { AccountStatus, ProviderAccount } from "../domain/account/index.js";
import type { GatewayEventMap } from "../domain/events/index.js";
import type { EventBus } from "../application/ports/event-bus.js";
import type {
  AccountRuntimeStateInput,
  RuntimeState
} from "../state/index.js";

import type { AccountReadModel } from "./read-models.js";
import { createAccountReadModel } from "./read-models.js";
import type { AccountManagerError } from "./errors.js";
import {
  accountNotFound,
  accountAlreadyEnabled,
  accountAlreadyDisabled
} from "./errors.js";

export interface AccountManagerOptions {
  readonly runtimeState: RuntimeState;
  readonly eventBus: EventBus<GatewayEventMap>;
}

export interface UniquenessReport {
  readonly valid: boolean;
  readonly duplicates: readonly DuplicateEntry[];
}

export interface DuplicateEntry {
  readonly accountId: string;
  readonly providerId: string;
  readonly conflictingId: string;
}

export class AccountManager {
  private readonly runtimeState: RuntimeState;
  private readonly eventBus: EventBus<GatewayEventMap>;
  private readonly accounts: Map<string, ProviderAccount>;

  public constructor(options: AccountManagerOptions) {
    this.runtimeState = options.runtimeState;
    this.eventBus = options.eventBus;
    this.accounts = new Map();
  }

  // ---------------------------------------------------------------
  // Lifecycle
  // ---------------------------------------------------------------

  /**
   * Load account definitions from the configuration held by RuntimeState.
   * Must be called before any query or mutation methods are used.
   * Calling this again refreshes the cached account list from config.
   */
  public loadAccounts(): void {
    this.accounts.clear();

    const config = this.runtimeState.getConfiguration();

    if (config === undefined) {
      return;
    }

    for (const account of config.accounts) {
      this.accounts.set(account.id, account);
    }
  }

  /**
   * Validate that no two accounts share the same identifier within the same
   * provider.
   */
  public validateUniqueness(): UniquenessReport {
    const duplicates: DuplicateEntry[] = [];
    const seen = new Map<string, string>();

    // Iterate config accounts directly to detect duplicates that the
    // internal Map (which deduplicates by id) would silently drop.
    const config = this.runtimeState.getConfiguration();
    const configAccounts = config?.accounts ?? [];

    for (const account of configAccounts) {
      const key = `${account.providerId}::${account.id}`;
      const conflictingId = seen.get(key);

      if (conflictingId !== undefined) {
        duplicates.push({
          accountId: account.id,
          providerId: account.providerId,
          conflictingId
        });
      } else {
        seen.set(key, account.id);
      }
    }

    return {
      valid: duplicates.length === 0,
      duplicates
    };
  }

  // ---------------------------------------------------------------
  // Queries — all return immutable read models
  // ---------------------------------------------------------------

  /**
   * Look up a single account by its id.
   */
  public getById(accountId: string): AccountReadModel | undefined {
    const account = this.accounts.get(accountId);

    if (account === undefined) {
      return undefined;
    }

    const state = this.runtimeState.getAccountState(accountId);
    return createAccountReadModel(account, state);
  }

  /**
   * Look up all accounts belonging to a given provider.
   */
  public getByProvider(providerId: string): readonly AccountReadModel[] {
    return this.collect((account) => account.providerId === providerId);
  }

  /**
   * Look up all accounts with the given runtime status.
   */
  public getByStatus(status: AccountStatus): readonly AccountReadModel[] {
    return this.collect((account) => {
      const state = this.runtimeState.getAccountState(account.id);
      return (state?.status ?? account.status) === status;
    });
  }

  /**
   * Return all enabled accounts.
   */
  public getEnabled(): readonly AccountReadModel[] {
    return this.collect((account) => {
      const state = this.runtimeState.getAccountState(account.id);
      return state?.enabled ?? account.enabled;
    });
  }

  /**
   * Return all accounts, regardless of status.
   */
  public getAll(): readonly AccountReadModel[] {
    return this.collect(() => true);
  }

  /**
   * Read the priority of an account.
   */
  public getPriority(accountId: string): number | undefined {
    return this.accounts.get(accountId)?.priority;
  }

  /**
   * Read the current status of an account.
   */
  public getStatus(accountId: string): AccountStatus | undefined {
    const account = this.accounts.get(accountId);

    if (account === undefined) {
      return undefined;
    }

    const state = this.runtimeState.getAccountState(accountId);
    return state?.status ?? account.status;
  }

  // ---------------------------------------------------------------
  // Mutations
  // ---------------------------------------------------------------

  /**
   * Enable an account. Sets `enabled` to true and, if the account
   * was DISABLED, transitions status to ACTIVE.
   */
  public async enable(
    accountId: string
  ): Promise<Result<AccountReadModel, AccountManagerError>> {
    const account = this.accounts.get(accountId);

    if (account === undefined) {
      return { ok: false, error: accountNotFound(accountId) };
    }

    const currentState = this.runtimeState.getAccountState(accountId);

    // Check effective enabled state: runtime state if available, else config
    const effectiveEnabled = currentState !== undefined ? currentState.enabled : account.enabled;
    if (effectiveEnabled) {
      return { ok: false, error: accountAlreadyEnabled(accountId) };
    }

    // Determine the effective status before the transition
    const previousStatus = currentState?.status ?? account.status;
    // When enabling, transition from DISABLED to ACTIVE; otherwise keep the
    // existing status (could be RATE_LIMITED, DEGRADED, etc.)
    const nextStatus: AccountStatus =
      previousStatus === "DISABLED" ? "ACTIVE" : previousStatus;

    const input = this.mergeState(currentState, {
      status: nextStatus,
      enabled: true
    });

    await this.runtimeState.setAccountState(accountId, input);

    await this.eventBus.publish(
      this.createEvent("AccountEnabled", { accountId })
    );

    if (previousStatus === "DISABLED") {
      await this.eventBus.publish(
        this.createEvent("AccountStatusChanged", {
          accountId,
          previousStatus: "DISABLED",
          currentStatus: nextStatus
        })
      );
    }

    const updatedState = this.runtimeState.getAccountState(accountId);
    return { ok: true, value: createAccountReadModel(account, updatedState) };
  }

  /**
   * Disable an account. Sets `enabled` to false and status to DISABLED.
   */
  public async disable(
    accountId: string
  ): Promise<Result<AccountReadModel, AccountManagerError>> {
    const account = this.accounts.get(accountId);

    if (account === undefined) {
      return { ok: false, error: accountNotFound(accountId) };
    }

    const currentState = this.runtimeState.getAccountState(accountId);

    // Check effective enabled state: runtime state if available, else config
    const effectiveEnabled = currentState !== undefined ? currentState.enabled : account.enabled;
    if (!effectiveEnabled) {
      return { ok: false, error: accountAlreadyDisabled(accountId) };
    }

    const previousStatus = currentState?.status ?? account.status;

    const input = this.mergeState(currentState, {
      status: "DISABLED",
      enabled: false
    });

    await this.runtimeState.setAccountState(accountId, input);

    await this.eventBus.publish(
      this.createEvent("AccountDisabled", { accountId })
    );

    if (previousStatus !== "DISABLED") {
      await this.eventBus.publish(
        this.createEvent("AccountStatusChanged", {
          accountId,
          previousStatus,
          currentStatus: "DISABLED"
        })
      );
    }

    const updatedState = this.runtimeState.getAccountState(accountId);
    return { ok: true, value: createAccountReadModel(account, updatedState) };
  }

  /**
   * Update the runtime status of an account.
   */
  public async setStatus(
    accountId: string,
    status: AccountStatus
  ): Promise<Result<AccountReadModel, AccountManagerError>> {
    const account = this.accounts.get(accountId);

    if (account === undefined) {
      return { ok: false, error: accountNotFound(accountId) };
    }

    const currentState = this.runtimeState.getAccountState(accountId);
    const previousStatus = currentState?.status ?? account.status;

    if (previousStatus === status) {
      const state = this.runtimeState.getAccountState(accountId);
      return { ok: true, value: createAccountReadModel(account, state) };
    }

    const input = this.mergeState(currentState, { status });

    await this.runtimeState.setAccountState(accountId, input);

    await this.eventBus.publish(
      this.createEvent("AccountStatusChanged", {
        accountId,
        previousStatus,
        currentStatus: status
      })
    );

    const updatedState = this.runtimeState.getAccountState(accountId);
    return { ok: true, value: createAccountReadModel(account, updatedState) };
  }

  /**
   * Start a cooldown period for an account. Sets the status to COOLDOWN
   * and records the cooldown deadline.
   */
  public async startCooldown(
    accountId: string,
    reason: string,
    durationMs: number
  ): Promise<Result<AccountReadModel, AccountManagerError>> {
    const account = this.accounts.get(accountId);

    if (account === undefined) {
      return { ok: false, error: accountNotFound(accountId) };
    }

    const cooldownUntil = new Date(Date.now() + durationMs).toISOString();
    const currentState = this.runtimeState.getAccountState(accountId);
    const previousStatus = currentState?.status ?? account.status;

    const input = this.mergeState(currentState, {
      status: "COOLDOWN",
      cooldownUntil
    });

    await this.runtimeState.setAccountState(accountId, input);

    await this.eventBus.publish(
      this.createEvent("AccountCooldownStarted", {
        accountId,
        reason,
        cooldownUntil: new Date(cooldownUntil)
      })
    );

    if (previousStatus !== "COOLDOWN") {
      await this.eventBus.publish(
        this.createEvent("AccountStatusChanged", {
          accountId,
          previousStatus,
          currentStatus: "COOLDOWN"
        })
      );
    }

    const updatedState = this.runtimeState.getAccountState(accountId);
    return { ok: true, value: createAccountReadModel(account, updatedState) };
  }

  /**
   * End a cooldown period for an account. Clears cooldownUntil and
   * transitions the status back to ACTIVE.
   */
  public async endCooldown(
    accountId: string,
    reason: string
  ): Promise<Result<AccountReadModel, AccountManagerError>> {
    const account = this.accounts.get(accountId);

    if (account === undefined) {
      return { ok: false, error: accountNotFound(accountId) };
    }

    const currentState = this.runtimeState.getAccountState(accountId);
    const previousStatus = currentState?.status ?? account.status;

    const input = this.mergeState(currentState, { status: "ACTIVE", cooldownUntil: undefined });

    await this.runtimeState.setAccountState(accountId, input);

    await this.eventBus.publish(
      this.createEvent("AccountCooldownEnded", {
        accountId,
        reason
      })
    );

    if (previousStatus === "COOLDOWN") {
      await this.eventBus.publish(
        this.createEvent("AccountStatusChanged", {
          accountId,
          previousStatus: "COOLDOWN",
          currentStatus: "ACTIVE"
        })
      );
    }

    const updatedState = this.runtimeState.getAccountState(accountId);
    return { ok: true, value: createAccountReadModel(account, updatedState) };
  }

  /**
   * Record a successful API call for the given account.
   * Increments the success counter and updates the last-used timestamp.
   */
  public async recordSuccess(
    accountId: string
  ): Promise<Result<AccountReadModel, AccountManagerError>> {
    return this.updateCounters(accountId, (state) => ({
      successCount: state.successCount + 1,
      failureCount: state.failureCount,
      lastUsedAt: new Date().toISOString()
    }));
  }

  /**
   * Record a failed API call for the given account.
   * Increments the failure counter.
   */
  public async recordFailure(
    accountId: string
  ): Promise<Result<AccountReadModel, AccountManagerError>> {
    return this.updateCounters(accountId, (state) => ({
      successCount: state.successCount,
      failureCount: state.failureCount + 1,
      lastUsedAt: new Date().toISOString()
    }));
  }

  /**
   * Update the last-used timestamp of an account to now.
   */
  public async updateLastUsed(
    accountId: string
  ): Promise<Result<AccountReadModel, AccountManagerError>> {
    const account = this.accounts.get(accountId);

    if (account === undefined) {
      return { ok: false, error: accountNotFound(accountId) };
    }

    const currentState = this.runtimeState.getAccountState(accountId);
    const input = this.mergeState(currentState, {
      status: currentState?.status ?? account.status,
      lastUsedAt: new Date().toISOString()
    });

    await this.runtimeState.setAccountState(accountId, input);

    const updatedState = this.runtimeState.getAccountState(accountId);
    return { ok: true, value: createAccountReadModel(account, updatedState) };
  }

  // ---------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------

  /**
   * Build an AccountRuntimeStateInput from the current runtime state and
   * the override fields. Existing counters (successCount, failureCount)
   * and optional fields are preserved so they are not lost when
   * setAccountState defaults absent fields to 0.
   */
  private mergeState(
    currentState: { readonly successCount: number; readonly failureCount: number; readonly enabled: boolean; readonly lastUsedAt?: string | undefined; readonly cooldownUntil?: string | undefined } | undefined,
    override: {
      readonly status: AccountStatus;
      readonly enabled?: boolean | undefined;
      readonly successCount?: number | undefined;
      readonly failureCount?: number | undefined;
      readonly lastUsedAt?: string | undefined;
      readonly cooldownUntil?: string | undefined;
    }
  ): AccountRuntimeStateInput {
    return {
      status: override.status,
      ...(currentState === undefined
        ? {
            enabled: override.enabled ?? true,
            successCount: override.successCount ?? 0,
            failureCount: override.failureCount ?? 0
          }
        : {
            enabled: override.enabled ?? currentState.enabled,
            successCount: override.successCount ?? currentState.successCount,
            failureCount: override.failureCount ?? currentState.failureCount
          }),
      ...(override.lastUsedAt !== undefined
        ? { lastUsedAt: override.lastUsedAt }
        : currentState?.lastUsedAt !== undefined
          ? { lastUsedAt: currentState.lastUsedAt }
          : {}),
      ...("cooldownUntil" in override
        ? { cooldownUntil: override.cooldownUntil }
        : currentState?.cooldownUntil !== undefined
          ? { cooldownUntil: currentState.cooldownUntil }
          : {})
    };
  }

  private collect(
    predicate: (account: ProviderAccount) => boolean
  ): readonly AccountReadModel[] {
    const result: AccountReadModel[] = [];

    for (const account of this.accounts.values()) {
      if (!predicate(account)) {
        continue;
      }

      const state = this.runtimeState.getAccountState(account.id);
      result.push(createAccountReadModel(account, state));
    }

    return Object.freeze(result);
  }

  private async updateCounters(
    accountId: string,
    update: (state: {
      readonly successCount: number;
      readonly failureCount: number;
    }) => {
      readonly successCount: number;
      readonly failureCount: number;
      readonly lastUsedAt: string;
    }
  ): Promise<Result<AccountReadModel, AccountManagerError>> {
    const account = this.accounts.get(accountId);

    if (account === undefined) {
      return { ok: false, error: accountNotFound(accountId) };
    }

    const currentState = this.runtimeState.getAccountState(accountId);
    const counted = {
      successCount: currentState?.successCount ?? 0,
      failureCount: currentState?.failureCount ?? 0
    };

    const next = update(counted);

    const input = this.mergeState(currentState, {
      status: currentState?.status ?? account.status,
      successCount: next.successCount,
      failureCount: next.failureCount,
      lastUsedAt: next.lastUsedAt
    });

    await this.runtimeState.setAccountState(accountId, input);

    const updatedState = this.runtimeState.getAccountState(accountId);
    return { ok: true, value: createAccountReadModel(account, updatedState) };
  }

  private createEvent<TName extends keyof GatewayEventMap & string>(
    name: TName,
    payload: GatewayEventMap[TName]["payload"]
  ): GatewayEventMap[TName] {
    return {
      id: randomUUID(),
      name,
      occurredAt: new Date(),
      payload
    } as GatewayEventMap[TName];
  }
}
