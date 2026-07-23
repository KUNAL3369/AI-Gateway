/**
 * Redis-backed ProviderStateStore implementation.
 *
 * Implements the ProviderStateStore interface from @aigateway/core
 * using Redis hashes and sets for distributed provider runtime state.
 */

import type {
  AccountRuntimeState,
  HealthRuntimeState,
  CircuitBreakerRuntimeState,
  MetricsRuntimeState,
  ActiveRequestRuntimeState,
  ProviderStateStore,
  ProviderStateSnapshot
} from "@aigateway/core";
import { RedisClient } from "./client.js";

const KEYS = {
  accountIndex: "provider:accounts",
  healthIndex: "provider:health",
  circuitIndex: "provider:circuits",
  requestIndex: "provider:requests"
} as const;

export class RedisProviderStateStore implements ProviderStateStore {
  private readonly client: RedisClient;

  public constructor(client: RedisClient) {
    this.client = client;
  }

  // ---------------------------------------------------------------------------
  // Accounts
  // ---------------------------------------------------------------------------

  public async upsertAccount(state: AccountRuntimeState): Promise<void> {
    const pipeline = this.client.pipeline();
    pipeline.sadd(KEYS.accountIndex, state.accountId);
    pipeline.hset(`provider:account:${state.accountId}`, {
      providerId: state.providerId,
      status: state.status,
      enabled: String(state.enabled ? 1 : 0),
      successCount: String(state.successCount),
      failureCount: String(state.failureCount),
      lastUsedAt: state.lastUsedAt ?? "",
      cooldownUntil: state.cooldownUntil ?? ""
    });
    await pipeline.exec();
  }

  public async getAccount(accountId: string): Promise<AccountRuntimeState | undefined> {
    const hash = await this.client.raw.hgetall(`provider:account:${accountId}`);
    if (Object.keys(hash).length === 0) return undefined;
    return this.mapAccount(accountId, hash);
  }

  public async listAccounts(): Promise<readonly AccountRuntimeState[]> {
    const ids = await this.client.raw.smembers(KEYS.accountIndex);
    if (ids.length === 0) return [];

    const pipeline = this.client.pipeline();
    for (const id of ids) {
      pipeline.hgetall(`provider:account:${id}`);
    }
    const results = await pipeline.exec();

    const entries: AccountRuntimeState[] = [];
    if (results === null) return entries;

    for (let i = 0; i < results.length; i++) {
      const entry = results[i];
      if (entry === undefined) continue;
      const [err, data] = entry;
      if (err !== null) continue;
      const hash = data as Record<string, string>;
      if (hash !== null && Object.keys(hash).length > 0) {
        entries.push(this.mapAccount(ids[i] ?? "", hash));
      }
    }
    return entries;
  }

  public async deleteAccount(accountId: string): Promise<boolean> {
    const pipeline = this.client.pipeline();
    pipeline.srem(KEYS.accountIndex, accountId);
    pipeline.del(`provider:account:${accountId}`);
    const results = await pipeline.exec();
    const sremResult = results?.[0]?.[1] as number | undefined;
    return (sremResult ?? 0) > 0;
  }

  // ---------------------------------------------------------------------------
  // Health
  // ---------------------------------------------------------------------------

  public async upsertHealth(state: HealthRuntimeState): Promise<void> {
    const pipeline = this.client.pipeline();
    pipeline.sadd(KEYS.healthIndex, state.subjectId);
    pipeline.hset(`provider:health:${state.subjectId}`, {
      status: state.status,
      successCount: String(state.successCount),
      failureCount: String(state.failureCount),
      lastSuccessAt: state.lastSuccessAt ?? "",
      lastFailureAt: state.lastFailureAt ?? "",
      latencyMs: state.latencyMs !== undefined ? String(state.latencyMs) : ""
    });
    await pipeline.exec();
  }

  public async getHealth(subjectId: string): Promise<HealthRuntimeState | undefined> {
    const hash = await this.client.raw.hgetall(`provider:health:${subjectId}`);
    if (Object.keys(hash).length === 0) return undefined;
    return this.mapHealth(subjectId, hash);
  }

  public async listHealth(): Promise<readonly HealthRuntimeState[]> {
    const ids = await this.client.raw.smembers(KEYS.healthIndex);
    if (ids.length === 0) return [];

    const pipeline = this.client.pipeline();
    for (const id of ids) {
      pipeline.hgetall(`provider:health:${id}`);
    }
    const results = await pipeline.exec();

    const entries: HealthRuntimeState[] = [];
    if (results === null) return entries;

    for (let i = 0; i < results.length; i++) {
      const entry = results[i];
      if (entry === undefined) continue;
      const [err, data] = entry;
      if (err !== null) continue;
      const hash = data as Record<string, string>;
      if (hash !== null && Object.keys(hash).length > 0) {
        entries.push(this.mapHealth(ids[i] ?? "", hash));
      }
    }
    return entries;
  }

  public async deleteHealth(subjectId: string): Promise<boolean> {
    const pipeline = this.client.pipeline();
    pipeline.srem(KEYS.healthIndex, subjectId);
    pipeline.del(`provider:health:${subjectId}`);
    const results = await pipeline.exec();
    const sremResult = results?.[0]?.[1] as number | undefined;
    return (sremResult ?? 0) > 0;
  }

  // ---------------------------------------------------------------------------
  // Circuit Breaker
  // ---------------------------------------------------------------------------

  public async upsertCircuit(state: CircuitBreakerRuntimeState): Promise<void> {
    const pipeline = this.client.pipeline();
    pipeline.sadd(KEYS.circuitIndex, state.subjectId);
    pipeline.hset(`provider:circuit:${state.subjectId}`, {
      state: state.state,
      failureCount: String(state.failureCount),
      openedAt: state.openedAt ?? "",
      nextProbeAt: state.nextProbeAt ?? ""
    });
    await pipeline.exec();
  }

  public async getCircuit(subjectId: string): Promise<CircuitBreakerRuntimeState | undefined> {
    const hash = await this.client.raw.hgetall(`provider:circuit:${subjectId}`);
    if (Object.keys(hash).length === 0) return undefined;
    return this.mapCircuit(subjectId, hash);
  }

  public async listCircuits(): Promise<readonly CircuitBreakerRuntimeState[]> {
    const ids = await this.client.raw.smembers(KEYS.circuitIndex);
    if (ids.length === 0) return [];

    const pipeline = this.client.pipeline();
    for (const id of ids) {
      pipeline.hgetall(`provider:circuit:${id}`);
    }
    const results = await pipeline.exec();

    const entries: CircuitBreakerRuntimeState[] = [];
    if (results === null) return entries;

    for (let i = 0; i < results.length; i++) {
      const entry = results[i];
      if (entry === undefined) continue;
      const [err, data] = entry;
      if (err !== null) continue;
      const hash = data as Record<string, string>;
      if (hash !== null && Object.keys(hash).length > 0) {
        entries.push(this.mapCircuit(ids[i] ?? "", hash));
      }
    }
    return entries;
  }

  public async deleteCircuit(subjectId: string): Promise<boolean> {
    const pipeline = this.client.pipeline();
    pipeline.srem(KEYS.circuitIndex, subjectId);
    pipeline.del(`provider:circuit:${subjectId}`);
    const results = await pipeline.exec();
    const sremResult = results?.[0]?.[1] as number | undefined;
    return (sremResult ?? 0) > 0;
  }

  // ---------------------------------------------------------------------------
  // Metrics
  // ---------------------------------------------------------------------------

  public async getMetrics(): Promise<MetricsRuntimeState> {
    const hash = await this.client.raw.hgetall("provider:metrics");
    const counters: Record<string, number> = {};
    for (const [key, value] of Object.entries(hash)) {
      counters[key] = Number(value);
    }
    return { counters };
  }

  public async setMetric(name: string, value: number): Promise<void> {
    await this.client.raw.hset("provider:metrics", name, String(value));
  }

  // ---------------------------------------------------------------------------
  // Active Requests
  // ---------------------------------------------------------------------------

  public async insertRequest(request: ActiveRequestRuntimeState): Promise<void> {
    const pipeline = this.client.pipeline();
    pipeline.sadd(KEYS.requestIndex, request.requestId);
    pipeline.hset(`provider:request:${request.requestId}`, {
      startedAt: request.startedAt,
      client: request.client ?? "",
      workspace: request.workspace ?? "",
      model: request.model ?? "",
      providerId: request.providerId ?? "",
      accountId: request.accountId ?? "",
      attempt: request.attempt !== undefined ? String(request.attempt) : ""
    });
    await pipeline.exec();
  }

  public async completeRequest(requestId: string): Promise<ActiveRequestRuntimeState | undefined> {
    const hash = await this.client.raw.hgetall(`provider:request:${requestId}`);
    if (Object.keys(hash).length === 0) return undefined;

    const pipeline = this.client.pipeline();
    pipeline.srem(KEYS.requestIndex, requestId);
    pipeline.del(`provider:request:${requestId}`);
    await pipeline.exec();

    return this.mapRequest(requestId, hash);
  }

  public async listActiveRequests(): Promise<readonly ActiveRequestRuntimeState[]> {
    const ids = await this.client.raw.smembers(KEYS.requestIndex);
    if (ids.length === 0) return [];

    const pipeline = this.client.pipeline();
    for (const id of ids) {
      pipeline.hgetall(`provider:request:${id}`);
    }
    const results = await pipeline.exec();

    const entries: ActiveRequestRuntimeState[] = [];
    if (results === null) return entries;

    for (let i = 0; i < results.length; i++) {
      const entry = results[i];
      if (entry === undefined) continue;
      const [err, data] = entry;
      if (err !== null) continue;
      const hash = data as Record<string, string>;
      if (hash !== null && Object.keys(hash).length > 0) {
        entries.push(this.mapRequest(ids[i] ?? "", hash));
      }
    }
    return entries;
  }

  // ---------------------------------------------------------------------------
  // Bulk
  // ---------------------------------------------------------------------------

  public async loadSnapshot(): Promise<ProviderStateSnapshot> {
    const [accounts, health, circuits, metrics, activeRequests] = await Promise.all([
      this.listAccounts(),
      this.listHealth(),
      this.listCircuits(),
      this.getMetrics(),
      this.listActiveRequests()
    ]);
    return { accounts, health, circuits, metrics, activeRequests };
  }

  public async clear(): Promise<void> {
    const pipeline = this.client.pipeline();
    pipeline.del(
      KEYS.accountIndex,
      KEYS.healthIndex,
      KEYS.circuitIndex,
      KEYS.requestIndex,
      "provider:metrics"
    );
    await pipeline.exec();
  }

  public async close(): Promise<void> {
    // Redis connection is managed externally
  }

  // ---------------------------------------------------------------------------
  // Private mappers
  // ---------------------------------------------------------------------------

  private mapAccount(id: string, hash: Record<string, string>): AccountRuntimeState {
    return {
      accountId: id,
      providerId: hash.providerId ?? "",
      status: (hash.status as AccountRuntimeState["status"]) ?? "UNKNOWN",
      enabled: hash.enabled === "1",
      successCount: Number(hash.successCount ?? 0),
      failureCount: Number(hash.failureCount ?? 0),
      lastUsedAt: hash.lastUsedAt !== "" ? hash.lastUsedAt : undefined,
      cooldownUntil: hash.cooldownUntil !== "" ? hash.cooldownUntil : undefined
    };
  }

  private mapHealth(id: string, hash: Record<string, string>): HealthRuntimeState {
    return {
      subjectId: id,
      status: (hash.status as HealthRuntimeState["status"]) ?? "UNKNOWN",
      successCount: Number(hash.successCount ?? 0),
      failureCount: Number(hash.failureCount ?? 0),
      lastSuccessAt: hash.lastSuccessAt !== "" ? hash.lastSuccessAt : undefined,
      lastFailureAt: hash.lastFailureAt !== "" ? hash.lastFailureAt : undefined,
      latencyMs: hash.latencyMs !== "" ? Number(hash.latencyMs) : undefined
    };
  }

  private mapCircuit(id: string, hash: Record<string, string>): CircuitBreakerRuntimeState {
    return {
      subjectId: id,
      state: (hash.state as CircuitBreakerRuntimeState["state"]) ?? "CLOSED",
      failureCount: Number(hash.failureCount ?? 0),
      openedAt: hash.openedAt !== "" ? hash.openedAt : undefined,
      nextProbeAt: hash.nextProbeAt !== "" ? hash.nextProbeAt : undefined
    };
  }

  private mapRequest(id: string, hash: Record<string, string>): ActiveRequestRuntimeState {
    return {
      requestId: id,
      startedAt: hash.startedAt ?? "",
      client: hash.client !== "" ? hash.client : undefined,
      workspace: hash.workspace !== "" ? hash.workspace : undefined,
      model: hash.model !== "" ? hash.model : undefined,
      providerId: hash.providerId !== "" ? hash.providerId : undefined,
      accountId: hash.accountId !== "" ? hash.accountId : undefined,
      attempt: hash.attempt !== "" ? Number(hash.attempt) : undefined
    };
  }
}
