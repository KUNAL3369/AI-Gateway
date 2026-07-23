import { randomUUID } from "node:crypto";

import type {
  AccountStatus,
  GatewayConfig,
  ProviderAccount
} from "../domain/index.js";
import type { CircuitState } from "../domain/circuit-breaker/index.js";
import type {
  DomainEvent,
  GatewayEventMap
} from "../domain/events/index.js";
import type { EventBus } from "../application/ports/event-bus.js";

export interface RuntimeState {
  getSnapshot(): RuntimeStateSnapshot;
  getConfiguration(): GatewayConfig | undefined;
  listAccountStates(): readonly AccountRuntimeState[];
  getAccountState(accountId: string): AccountRuntimeState | undefined;
  listHealthStates(): readonly HealthRuntimeState[];
  getHealthState(subjectId: string): HealthRuntimeState | undefined;
  listCircuitBreakerStates(): readonly CircuitBreakerRuntimeState[];
  getCircuitBreakerState(subjectId: string): CircuitBreakerRuntimeState | undefined;
  getMetricsState(): MetricsRuntimeState;
  listActiveRequests(): readonly ActiveRequestRuntimeState[];
  getActiveRequest(requestId: string): ActiveRequestRuntimeState | undefined;
  setConfiguration(config: GatewayConfig): Promise<void>;
  setAccountState(accountId: string, state: AccountRuntimeStateInput): Promise<void>;
  removeAccountState(accountId: string): Promise<boolean>;
  setHealthState(subjectId: string, state: HealthRuntimeStateInput): Promise<void>;
  removeHealthState(subjectId: string): Promise<boolean>;
  setCircuitBreakerState(
    subjectId: string,
    state: CircuitBreakerRuntimeStateInput
  ): Promise<void>;
  removeCircuitBreakerState(subjectId: string): Promise<boolean>;
  setMetric(name: string, value: number): Promise<void>;
  incrementMetric(name: string, amount?: number): Promise<void>;
  startRequest(request: ActiveRequestRuntimeState): Promise<void>;
  completeRequest(requestId: string): Promise<boolean>;
  clear(): Promise<void>;
}

export interface RuntimeStateOptions {
  readonly eventBus: EventBus<RuntimeStateEventMap>;
  readonly initialState?: RuntimeStateSeed;
}

export interface RuntimeStateSeed {
  readonly configuration?: GatewayConfig;
  readonly accounts?: readonly AccountRuntimeState[];
  readonly health?: readonly HealthRuntimeState[];
  readonly circuits?: readonly CircuitBreakerRuntimeState[];
  readonly metrics?: MetricsRuntimeState;
  readonly activeRequests?: readonly ActiveRequestRuntimeState[];
}

export interface RuntimeStateSnapshot {
  readonly configuration?: GatewayConfig;
  readonly accounts: Readonly<Record<string, AccountRuntimeState>>;
  readonly health: Readonly<Record<string, HealthRuntimeState>>;
  readonly circuits: Readonly<Record<string, CircuitBreakerRuntimeState>>;
  readonly metrics: MetricsRuntimeState;
  readonly activeRequests: Readonly<Record<string, ActiveRequestRuntimeState>>;
}

export interface AccountRuntimeState {
  readonly accountId: string;
  readonly providerId: string;
  readonly status: AccountStatus;
  readonly enabled: boolean;
  readonly successCount: number;
  readonly failureCount: number;
  readonly lastUsedAt?: string | undefined;
  readonly cooldownUntil?: string | undefined;
}

export interface AccountRuntimeStateInput {
  readonly account?: ProviderAccount;
  readonly providerId?: string;
  readonly status: AccountStatus;
  readonly enabled?: boolean;
  readonly successCount?: number;
  readonly failureCount?: number;
  readonly lastUsedAt?: string;
  readonly cooldownUntil?: string | undefined;
}

export interface HealthRuntimeState {
  readonly subjectId: string;
  readonly status: "HEALTHY" | "DEGRADED" | "UNHEALTHY" | "UNKNOWN";
  readonly successCount: number;
  readonly failureCount: number;
  readonly lastSuccessAt?: string | undefined;
  readonly lastFailureAt?: string | undefined;
  readonly latencyMs?: number | undefined;
}

export interface HealthRuntimeStateInput {
  readonly status: HealthRuntimeState["status"];
  readonly successCount?: number;
  readonly failureCount?: number;
  readonly lastSuccessAt?: string;
  readonly lastFailureAt?: string;
  readonly latencyMs?: number;
}

export interface CircuitBreakerRuntimeState {
  readonly subjectId: string;
  readonly state: CircuitState;
  readonly failureCount: number;
  readonly openedAt?: string | undefined;
  readonly nextProbeAt?: string | undefined;
}

export interface CircuitBreakerRuntimeStateInput {
  readonly state: CircuitState;
  readonly failureCount?: number;
  readonly openedAt?: string;
  readonly nextProbeAt?: string;
}

export interface MetricsRuntimeState {
  readonly counters: Readonly<Record<string, number>>;
}

export interface ActiveRequestRuntimeState {
  readonly requestId: string;
  readonly startedAt: string;
  readonly client?: string | undefined;
  readonly workspace?: string | undefined;
  readonly model?: string | undefined;
  readonly providerId?: string | undefined;
  readonly accountId?: string | undefined;
  readonly attempt?: number | undefined;
}

export interface RuntimeStateEventMap extends GatewayEventMap {
  readonly RuntimeStateChanged: DomainEvent<
    "RuntimeStateChanged",
    RuntimeStateChangedPayload
  >;
  readonly RuntimeConfigurationChanged: DomainEvent<
    "RuntimeConfigurationChanged",
    RuntimeConfigurationChangedPayload
  >;
  readonly RuntimeAccountStateChanged: DomainEvent<
    "RuntimeAccountStateChanged",
    RuntimeAccountStateChangedPayload
  >;
  readonly RuntimeHealthStateChanged: DomainEvent<
    "RuntimeHealthStateChanged",
    RuntimeHealthStateChangedPayload
  >;
  readonly RuntimeCircuitBreakerStateChanged: DomainEvent<
    "RuntimeCircuitBreakerStateChanged",
    RuntimeCircuitBreakerStateChangedPayload
  >;
  readonly RuntimeMetricsStateChanged: DomainEvent<
    "RuntimeMetricsStateChanged",
    RuntimeMetricsStateChangedPayload
  >;
  readonly RuntimeActiveRequestStarted: DomainEvent<
    "RuntimeActiveRequestStarted",
    RuntimeActiveRequestStartedPayload
  >;
  readonly RuntimeActiveRequestCompleted: DomainEvent<
    "RuntimeActiveRequestCompleted",
    RuntimeActiveRequestCompletedPayload
  >;
  readonly RuntimeStateCleared: DomainEvent<
    "RuntimeStateCleared",
    RuntimeStateClearedPayload
  >;
}

export type RuntimeStateArea =
  | "configuration"
  | "account"
  | "health"
  | "circuit"
  | "metrics"
  | "activeRequest"
  | "all";

export interface RuntimeStateChangedPayload {
  readonly area: RuntimeStateArea;
  readonly subjectId?: string;
}

export interface RuntimeConfigurationChangedPayload {
  readonly config: GatewayConfig;
}

export interface RuntimeAccountStateChangedPayload {
  readonly accountId: string;
  readonly state?: AccountRuntimeState;
  readonly removed: boolean;
}

export interface RuntimeHealthStateChangedPayload {
  readonly subjectId: string;
  readonly state?: HealthRuntimeState;
  readonly removed: boolean;
}

export interface RuntimeCircuitBreakerStateChangedPayload {
  readonly subjectId: string;
  readonly state?: CircuitBreakerRuntimeState;
  readonly removed: boolean;
}

export interface RuntimeMetricsStateChangedPayload {
  readonly name: string;
  readonly value: number;
}

export interface RuntimeActiveRequestStartedPayload {
  readonly request: ActiveRequestRuntimeState;
}

export interface RuntimeActiveRequestCompletedPayload {
  readonly requestId: string;
  readonly request?: ActiveRequestRuntimeState;
}

export interface RuntimeStateClearedPayload {
  readonly previousSnapshot: RuntimeStateSnapshot;
}

export function createRuntimeState(options: RuntimeStateOptions): RuntimeState {
  return new InMemoryRuntimeState(options);
}

class InMemoryRuntimeState implements RuntimeState {
  private configuration: GatewayConfig | undefined;
  private readonly accounts = new Map<string, AccountRuntimeState>();
  private readonly health = new Map<string, HealthRuntimeState>();
  private readonly circuits = new Map<string, CircuitBreakerRuntimeState>();
  private metrics: MetricsRuntimeState = freezeClone({ counters: {} });
  private readonly activeRequests = new Map<string, ActiveRequestRuntimeState>();
  private readonly eventBus: EventBus<RuntimeStateEventMap>;

  public constructor(options: RuntimeStateOptions) {
    this.eventBus = options.eventBus;
    this.seed(options.initialState);
  }

  public getSnapshot(): RuntimeStateSnapshot {
    return freezeClone({
      ...(this.configuration === undefined ? {} : { configuration: this.configuration }),
      accounts: recordFromMap(this.accounts),
      health: recordFromMap(this.health),
      circuits: recordFromMap(this.circuits),
      metrics: this.metrics,
      activeRequests: recordFromMap(this.activeRequests)
    });
  }

  public getConfiguration(): GatewayConfig | undefined {
    return this.configuration === undefined
      ? undefined
      : freezeClone(this.configuration);
  }

  public listAccountStates(): readonly AccountRuntimeState[] {
    return freezeClone([...this.accounts.values()]);
  }

  public getAccountState(accountId: string): AccountRuntimeState | undefined {
    return cloneOptional(this.accounts.get(accountId));
  }

  public listHealthStates(): readonly HealthRuntimeState[] {
    return freezeClone([...this.health.values()]);
  }

  public getHealthState(subjectId: string): HealthRuntimeState | undefined {
    return cloneOptional(this.health.get(subjectId));
  }

  public listCircuitBreakerStates(): readonly CircuitBreakerRuntimeState[] {
    return freezeClone([...this.circuits.values()]);
  }

  public getCircuitBreakerState(
    subjectId: string
  ): CircuitBreakerRuntimeState | undefined {
    return cloneOptional(this.circuits.get(subjectId));
  }

  public getMetricsState(): MetricsRuntimeState {
    return freezeClone(this.metrics);
  }

  public listActiveRequests(): readonly ActiveRequestRuntimeState[] {
    return freezeClone([...this.activeRequests.values()]);
  }

  public getActiveRequest(
    requestId: string
  ): ActiveRequestRuntimeState | undefined {
    return cloneOptional(this.activeRequests.get(requestId));
  }

  public async setConfiguration(config: GatewayConfig): Promise<void> {
    this.configuration = freezeClone(config);

    await this.publish("RuntimeConfigurationChanged", {
      config: this.configuration
    });
    await this.publishChanged("configuration");
  }

  public async setAccountState(
    accountId: string,
    state: AccountRuntimeStateInput
  ): Promise<void> {
    const nextState: AccountRuntimeState = freezeClone({
      accountId,
      providerId: state.account?.providerId ?? state.providerId ?? "",
      status: state.status,
      enabled: state.account?.enabled ?? state.enabled ?? true,
      successCount: state.successCount ?? 0,
      failureCount: state.failureCount ?? 0,
      ...(state.lastUsedAt === undefined ? {} : { lastUsedAt: state.lastUsedAt }),
      ...(state.cooldownUntil === undefined
        ? {}
        : { cooldownUntil: state.cooldownUntil })
    });

    this.accounts.set(accountId, nextState);

    await this.publish("RuntimeAccountStateChanged", {
      accountId,
      state: nextState,
      removed: false
    });
    await this.publishChanged("account", accountId);
  }

  public async removeAccountState(accountId: string): Promise<boolean> {
    const removed = this.accounts.delete(accountId);

    if (!removed) {
      return false;
    }

    await this.publish("RuntimeAccountStateChanged", {
      accountId,
      removed: true
    });
    await this.publishChanged("account", accountId);
    return true;
  }

  public async setHealthState(
    subjectId: string,
    state: HealthRuntimeStateInput
  ): Promise<void> {
    const nextState: HealthRuntimeState = freezeClone({
      subjectId,
      status: state.status,
      successCount: state.successCount ?? 0,
      failureCount: state.failureCount ?? 0,
      ...(state.lastSuccessAt === undefined
        ? {}
        : { lastSuccessAt: state.lastSuccessAt }),
      ...(state.lastFailureAt === undefined
        ? {}
        : { lastFailureAt: state.lastFailureAt }),
      ...(state.latencyMs === undefined ? {} : { latencyMs: state.latencyMs })
    });

    this.health.set(subjectId, nextState);

    await this.publish("RuntimeHealthStateChanged", {
      subjectId,
      state: nextState,
      removed: false
    });
    await this.publishChanged("health", subjectId);
  }

  public async removeHealthState(subjectId: string): Promise<boolean> {
    const removed = this.health.delete(subjectId);

    if (!removed) {
      return false;
    }

    await this.publish("RuntimeHealthStateChanged", {
      subjectId,
      removed: true
    });
    await this.publishChanged("health", subjectId);
    return true;
  }

  public async setCircuitBreakerState(
    subjectId: string,
    state: CircuitBreakerRuntimeStateInput
  ): Promise<void> {
    const nextState: CircuitBreakerRuntimeState = freezeClone({
      subjectId,
      state: state.state,
      failureCount: state.failureCount ?? 0,
      ...(state.openedAt === undefined ? {} : { openedAt: state.openedAt }),
      ...(state.nextProbeAt === undefined
        ? {}
        : { nextProbeAt: state.nextProbeAt })
    });

    this.circuits.set(subjectId, nextState);

    await this.publish("RuntimeCircuitBreakerStateChanged", {
      subjectId,
      state: nextState,
      removed: false
    });
    await this.publishChanged("circuit", subjectId);
  }

  public async removeCircuitBreakerState(subjectId: string): Promise<boolean> {
    const removed = this.circuits.delete(subjectId);

    if (!removed) {
      return false;
    }

    await this.publish("RuntimeCircuitBreakerStateChanged", {
      subjectId,
      removed: true
    });
    await this.publishChanged("circuit", subjectId);
    return true;
  }

  public async setMetric(name: string, value: number): Promise<void> {
    this.metrics = freezeClone({
      counters: {
        ...this.metrics.counters,
        [name]: value
      }
    });

    await this.publish("RuntimeMetricsStateChanged", {
      name,
      value
    });
    await this.publishChanged("metrics", name);
  }

  public async incrementMetric(name: string, amount = 1): Promise<void> {
    await this.setMetric(name, (this.metrics.counters[name] ?? 0) + amount);
  }

  public async startRequest(request: ActiveRequestRuntimeState): Promise<void> {
    const nextRequest = freezeClone(request);
    this.activeRequests.set(request.requestId, nextRequest);

    await this.publish("RuntimeActiveRequestStarted", {
      request: nextRequest
    });
    await this.publishChanged("activeRequest", request.requestId);
  }

  public async completeRequest(requestId: string): Promise<boolean> {
    const request = this.activeRequests.get(requestId);
    const removed = this.activeRequests.delete(requestId);

    if (!removed) {
      return false;
    }

    await this.publish("RuntimeActiveRequestCompleted", {
      requestId,
      ...(request === undefined ? {} : { request })
    });
    await this.publishChanged("activeRequest", requestId);
    return true;
  }

  public async clear(): Promise<void> {
    const previousSnapshot = this.getSnapshot();
    this.configuration = undefined;
    this.accounts.clear();
    this.health.clear();
    this.circuits.clear();
    this.metrics = freezeClone({ counters: {} });
    this.activeRequests.clear();

    await this.publish("RuntimeStateCleared", {
      previousSnapshot
    });
    await this.publishChanged("all");
  }

  private seed(seed: RuntimeStateSeed | undefined): void {
    if (seed === undefined) {
      return;
    }

    this.configuration =
      seed.configuration === undefined ? undefined : freezeClone(seed.configuration);

    for (const account of seed.accounts ?? []) {
      this.accounts.set(account.accountId, freezeClone(account));
    }

    for (const health of seed.health ?? []) {
      this.health.set(health.subjectId, freezeClone(health));
    }

    for (const circuit of seed.circuits ?? []) {
      this.circuits.set(circuit.subjectId, freezeClone(circuit));
    }

    this.metrics =
      seed.metrics === undefined
        ? freezeClone({ counters: {} })
        : freezeClone(seed.metrics);

    for (const request of seed.activeRequests ?? []) {
      this.activeRequests.set(request.requestId, freezeClone(request));
    }
  }

  private async publish<TName extends keyof RuntimeStateEventMap & string>(
    name: TName,
    payload: RuntimeStateEventMap[TName]["payload"]
  ): Promise<void> {
    await this.eventBus.publish({
      id: randomUUID(),
      name,
      occurredAt: new Date(),
      payload
    } as RuntimeStateEventMap[TName]);
  }

  private async publishChanged(
    area: RuntimeStateArea,
    subjectId?: string
  ): Promise<void> {
    await this.publish("RuntimeStateChanged", {
      area,
      ...(subjectId === undefined ? {} : { subjectId })
    });
  }
}

function recordFromMap<TValue>(
  map: ReadonlyMap<string, TValue>
): Readonly<Record<string, TValue>> {
  return Object.fromEntries(map.entries()) as Readonly<Record<string, TValue>>;
}

function cloneOptional<TValue>(value: TValue | undefined): TValue | undefined {
  return value === undefined ? undefined : freezeClone(value);
}

function freezeClone<TValue>(value: TValue): TValue {
  return deepFreeze(structuredClone(value));
}

function deepFreeze<TValue>(value: TValue): TValue {
  if (typeof value !== "object" || value === null || Object.isFrozen(value)) {
    return value;
  }

  for (const property of Object.values(value)) {
    deepFreeze(property);
  }

  return Object.freeze(value);
}
