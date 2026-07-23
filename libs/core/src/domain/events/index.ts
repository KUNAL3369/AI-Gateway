import { randomUUID } from "node:crypto";
import type { AccountStatus } from "../account/index.js";

export interface DomainEvent<TName extends string = string, TPayload = unknown> {
  readonly id: string;
  readonly name: TName;
  readonly occurredAt: Date;
  readonly payload: TPayload;
}

export interface GatewayEventMap {
  readonly ConfigReloadStarted: DomainEvent<
    "ConfigReloadStarted",
    ConfigReloadStartedPayload
  >;
  readonly ConfigReloadSucceeded: DomainEvent<
    "ConfigReloadSucceeded",
    ConfigReloadSucceededPayload
  >;
  readonly ConfigReloadFailed: DomainEvent<
    "ConfigReloadFailed",
    ConfigReloadFailedPayload
  >;
  readonly RequestStarted: DomainEvent<"RequestStarted", RequestStartedPayload>;
  readonly RequestCompleted: DomainEvent<
    "RequestCompleted",
    RequestCompletedPayload
  >;
  readonly ProviderFailed: DomainEvent<"ProviderFailed", ProviderFailedPayload>;
  readonly RetryScheduled: DomainEvent<
    "RetryScheduled",
    RetryScheduledPayload
  >;
  readonly RetryStarted: DomainEvent<
    "RetryStarted",
    RetryStartedPayload
  >;
  readonly RetrySucceeded: DomainEvent<
    "RetrySucceeded",
    RetrySucceededPayload
  >;
  readonly RetryFailed: DomainEvent<
    "RetryFailed",
    RetryFailedPayload
  >;
  readonly RetryExhausted: DomainEvent<
    "RetryExhausted",
    RetryExhaustedPayload
  >;
  readonly RetryCancelled: DomainEvent<
    "RetryCancelled",
    RetryCancelledPayload
  >;
  readonly CircuitOpened: DomainEvent<"CircuitOpened", CircuitOpenedPayload>;
  readonly CircuitClosed: DomainEvent<"CircuitClosed", CircuitClosedPayload>;
  readonly CircuitHalfOpened: DomainEvent<
    "CircuitHalfOpened",
    CircuitHalfOpenedPayload
  >;
  readonly CircuitFailureRecorded: DomainEvent<
    "CircuitFailureRecorded",
    CircuitFailureRecordedPayload
  >;
  readonly CircuitSuccessRecorded: DomainEvent<
    "CircuitSuccessRecorded",
    CircuitSuccessRecordedPayload
  >;
  readonly AccountCooldownStarted: DomainEvent<
    "AccountCooldownStarted",
    AccountCooldownStartedPayload
  >;
  readonly AccountCooldownEnded: DomainEvent<
    "AccountCooldownEnded",
    AccountCooldownEndedPayload
  >;
  readonly AccountEnabled: DomainEvent<
    "AccountEnabled",
    AccountEnabledPayload
  >;
  readonly AccountDisabled: DomainEvent<
    "AccountDisabled",
    AccountDisabledPayload
  >;
  readonly AccountStatusChanged: DomainEvent<
    "AccountStatusChanged",
    AccountStatusChangedPayload
  >;
  readonly SchedulerStarted: DomainEvent<
    "SchedulerStarted",
    SchedulerStartedPayload
  >;
  readonly SchedulerCompleted: DomainEvent<
    "SchedulerCompleted",
    SchedulerCompletedPayload
  >;
  readonly SchedulerNoCandidate: DomainEvent<
    "SchedulerNoCandidate",
    SchedulerNoCandidatePayload
  >;
  readonly SchedulerStrategySelected: DomainEvent<
    "SchedulerStrategySelected",
    SchedulerStrategySelectedPayload
  >;
  readonly ProviderHealthChanged: DomainEvent<
    "ProviderHealthChanged",
    ProviderHealthChangedPayload
  >;
  readonly FallbackTriggered: DomainEvent<
    "FallbackTriggered",
    FallbackTriggeredPayload
  >;
  readonly RouteSelected: DomainEvent<"RouteSelected", RouteSelectedPayload>;
  readonly TenantCreated: DomainEvent<"TenantCreated", TenantCreatedPayload>;
  readonly TenantUpdated: DomainEvent<"TenantUpdated", TenantUpdatedPayload>;
  readonly TenantDeleted: DomainEvent<"TenantDeleted", TenantDeletedPayload>;
  readonly WorkspaceCreated: DomainEvent<
    "WorkspaceCreated",
    WorkspaceCreatedPayload
  >;
  readonly WorkspaceUpdated: DomainEvent<
    "WorkspaceUpdated",
    WorkspaceUpdatedPayload
  >;
  readonly WorkspaceDeleted: DomainEvent<
    "WorkspaceDeleted",
    WorkspaceDeletedPayload
  >;
}

export type GatewayEvent = GatewayEventMap[keyof GatewayEventMap];
export type GatewayEventName = keyof GatewayEventMap;

export interface ConfigReloadStartedPayload {
  readonly configPath?: string;
  readonly reason: string;
}

export interface ConfigReloadSucceededPayload {
  readonly configPath?: string;
  readonly reason: string;
}

export interface ConfigReloadFailedPayload {
  readonly configPath?: string;
  readonly reason: string;
  readonly error: Error;
}

export interface RequestStartedPayload {
  readonly requestId: string;
  readonly client?: string;
  readonly workspace?: string;
  readonly model?: string;
  readonly providerId?: string;
}

export interface RequestCompletedPayload {
  readonly requestId: string;
  readonly status: "success" | "failed";
  readonly durationMs: number;
  readonly model?: string;
  readonly providerId?: string;
  readonly accountId?: string;
}

export interface ProviderFailedPayload {
  readonly providerId: string;
  readonly accountId?: string;
  readonly requestId?: string;
  readonly error: Error;
}

export interface RetryScheduledPayload {
  readonly requestId: string;
  readonly attempt: number;
  readonly delayMs: number;
  readonly reason: string;
}

export interface RetryStartedPayload {
  readonly requestId: string;
  readonly attempt: number;
  readonly delayMs: number;
  readonly strategy: string;
}

export interface RetrySucceededPayload {
  readonly requestId: string;
  readonly attempt: number;
  readonly totalAttempts: number;
}

export interface RetryFailedPayload {
  readonly requestId: string;
  readonly attempt: number;
  readonly error: unknown;
  readonly willRetry: boolean;
  readonly delayMs: number;
}

export interface RetryExhaustedPayload {
  readonly requestId: string;
  readonly attempts: number;
  readonly totalAttempts?: number;
  readonly lastError: unknown;
  readonly totalElapsedMs: number;
}

export interface RetryCancelledPayload {
  readonly requestId: string;
  readonly attempts: number;
  readonly reason: string;
}

export interface CircuitOpenedPayload {
  readonly accountId: string;
  readonly reason: string;
}

export interface CircuitClosedPayload {
  readonly accountId: string;
  readonly reason: string;
}

export interface CircuitHalfOpenedPayload {
  readonly accountId: string;
  readonly reason: string;
}

export interface CircuitFailureRecordedPayload {
  readonly accountId: string;
  readonly failureCount: number;
  readonly consecutiveFailures: number;
}

export interface CircuitSuccessRecordedPayload {
  readonly accountId: string;
  readonly successCount: number;
  readonly consecutiveSuccesses: number;
}

export interface AccountCooldownStartedPayload {
  readonly accountId: string;
  readonly reason: string;
  readonly cooldownUntil?: Date;
}

export interface AccountCooldownEndedPayload {
  readonly accountId: string;
  readonly reason: string;
}

export interface AccountEnabledPayload {
  readonly accountId: string;
  readonly reason?: string;
}

export interface AccountDisabledPayload {
  readonly accountId: string;
  readonly reason?: string;
}

export interface AccountStatusChangedPayload {
  readonly accountId: string;
  readonly previousStatus: AccountStatus;
  readonly currentStatus: AccountStatus;
  readonly reason?: string;
}

export interface SchedulerStartedPayload {
  readonly requestId: string;
  readonly strategy: string;
  readonly requiredCapabilities?: readonly string[];
}

export interface SchedulerCompletedPayload {
  readonly requestId: string;
  readonly strategy: string;
  readonly accountId: string;
  readonly score: number;
  readonly reason: string;
}

export interface SchedulerNoCandidatePayload {
  readonly requestId: string;
  readonly strategy: string;
  readonly reason: string;
}

export interface SchedulerStrategySelectedPayload {
  readonly requestId: string;
  readonly strategy: string;
}

export interface ProviderHealthChangedPayload {
  readonly providerId: string;
  readonly previousStatus: string;
  readonly currentStatus: string;
  readonly latencyMs: number;
  readonly error: string | undefined;
}

export interface FallbackTriggeredPayload {
  readonly requestId: string;
  readonly fromProviderId: string;
  readonly toProviderId: string;
  readonly reason: string;
}

export interface RouteSelectedPayload {
  readonly requestId: string;
  readonly providerId: string;
  readonly accountId: string;
  readonly model: string;
  readonly score: number;
  readonly fallbackChain: readonly string[];
}

export interface TenantCreatedPayload {
  readonly tenantId: string;
  readonly name: string;
}

export interface TenantUpdatedPayload {
  readonly tenantId: string;
}

export interface TenantDeletedPayload {
  readonly tenantId: string;
}

export interface WorkspaceCreatedPayload {
  readonly workspaceId: string;
  readonly tenantId: string;
  readonly name: string;
}

export interface WorkspaceUpdatedPayload {
  readonly workspaceId: string;
  readonly tenantId: string;
}

export interface WorkspaceDeletedPayload {
  readonly workspaceId: string;
  readonly tenantId: string;
}

export function createDomainEvent<TName extends GatewayEventName>(
  name: TName,
  payload: GatewayEventMap[TName]["payload"],
  options: CreateDomainEventOptions = {}
): GatewayEventMap[TName] {
  return {
    id: options.id ?? randomUUID(),
    name,
    occurredAt: options.occurredAt ?? new Date(),
    payload
  } as GatewayEventMap[TName];
}

export interface CreateDomainEventOptions {
  readonly id?: string;
  readonly occurredAt?: Date;
}
