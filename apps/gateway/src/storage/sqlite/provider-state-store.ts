/**
 * SQLite-backed ProviderStateStore implementation.
 *
 * Implements the ProviderStateStore interface from @aigateway/core
 * using better-sqlite3 for persistent provider runtime state.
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
import { SqliteDatabase } from "./database.js";

export class SqliteProviderStateStore implements ProviderStateStore {
  private readonly db: SqliteDatabase;

  public constructor(db: SqliteDatabase) {
    this.db = db;
  }

  // ---------------------------------------------------------------------------
  // Accounts
  // ---------------------------------------------------------------------------

  public async upsertAccount(state: AccountRuntimeState): Promise<void> {
    this.db.prepare(
      `INSERT INTO provider_accounts (account_id, provider_id, status, enabled, success_count, failure_count, last_used_at, cooldown_until)
       VALUES (@accountId, @providerId, @status, @enabled, @successCount, @failureCount, @lastUsedAt, @cooldownUntil)
       ON CONFLICT (account_id) DO UPDATE SET
         provider_id = @providerId, status = @status, enabled = @enabled,
         success_count = @successCount, failure_count = @failureCount,
         last_used_at = @lastUsedAt, cooldown_until = @cooldownUntil`
    ).run({
      accountId: state.accountId,
      providerId: state.providerId,
      status: state.status,
      enabled: state.enabled ? 1 : 0,
      successCount: state.successCount,
      failureCount: state.failureCount,
      lastUsedAt: state.lastUsedAt ?? null,
      cooldownUntil: state.cooldownUntil ?? null
    });
  }

  public async getAccount(accountId: string): Promise<AccountRuntimeState | undefined> {
    const row = this.db.prepare(
      "SELECT account_id, provider_id, status, enabled, success_count, failure_count, last_used_at, cooldown_until FROM provider_accounts WHERE account_id = @id"
    ).get({ id: accountId }) as Record<string, unknown> | undefined;

    return row !== undefined ? this.mapAccount(row) : undefined;
  }

  public async listAccounts(): Promise<readonly AccountRuntimeState[]> {
    const rows = this.db.prepare(
      "SELECT account_id, provider_id, status, enabled, success_count, failure_count, last_used_at, cooldown_until FROM provider_accounts"
    ).all({}) as Array<Record<string, unknown>>;

    return rows.map((row) => this.mapAccount(row));
  }

  public async deleteAccount(accountId: string): Promise<boolean> {
    const result = this.db.prepare("DELETE FROM provider_accounts WHERE account_id = @id").run({ id: accountId });
    return result.changes > 0;
  }

  // ---------------------------------------------------------------------------
  // Health
  // ---------------------------------------------------------------------------

  public async upsertHealth(state: HealthRuntimeState): Promise<void> {
    this.db.prepare(
      `INSERT INTO provider_health (subject_id, status, success_count, failure_count, last_success_at, last_failure_at, latency_ms)
       VALUES (@subjectId, @status, @successCount, @failureCount, @lastSuccessAt, @lastFailureAt, @latencyMs)
       ON CONFLICT (subject_id) DO UPDATE SET
         status = @status, success_count = @successCount, failure_count = @failureCount,
         last_success_at = @lastSuccessAt, last_failure_at = @lastFailureAt, latency_ms = @latencyMs`
    ).run({
      subjectId: state.subjectId,
      status: state.status,
      successCount: state.successCount,
      failureCount: state.failureCount,
      lastSuccessAt: state.lastSuccessAt ?? null,
      lastFailureAt: state.lastFailureAt ?? null,
      latencyMs: state.latencyMs ?? null
    });
  }

  public async getHealth(subjectId: string): Promise<HealthRuntimeState | undefined> {
    const row = this.db.prepare(
      "SELECT subject_id, status, success_count, failure_count, last_success_at, last_failure_at, latency_ms FROM provider_health WHERE subject_id = @id"
    ).get({ id: subjectId }) as Record<string, unknown> | undefined;

    return row !== undefined ? this.mapHealth(row) : undefined;
  }

  public async listHealth(): Promise<readonly HealthRuntimeState[]> {
    const rows = this.db.prepare(
      "SELECT subject_id, status, success_count, failure_count, last_success_at, last_failure_at, latency_ms FROM provider_health"
    ).all({}) as Array<Record<string, unknown>>;

    return rows.map((row) => this.mapHealth(row));
  }

  public async deleteHealth(subjectId: string): Promise<boolean> {
    const result = this.db.prepare("DELETE FROM provider_health WHERE subject_id = @id").run({ id: subjectId });
    return result.changes > 0;
  }

  // ---------------------------------------------------------------------------
  // Circuit Breaker
  // ---------------------------------------------------------------------------

  public async upsertCircuit(state: CircuitBreakerRuntimeState): Promise<void> {
    this.db.prepare(
      `INSERT INTO provider_circuits (subject_id, state, failure_count, opened_at, next_probe_at)
       VALUES (@subjectId, @state, @failureCount, @openedAt, @nextProbeAt)
       ON CONFLICT (subject_id) DO UPDATE SET
         state = @state, failure_count = @failureCount, opened_at = @openedAt, next_probe_at = @nextProbeAt`
    ).run({
      subjectId: state.subjectId,
      state: state.state,
      failureCount: state.failureCount,
      openedAt: state.openedAt ?? null,
      nextProbeAt: state.nextProbeAt ?? null
    });
  }

  public async getCircuit(subjectId: string): Promise<CircuitBreakerRuntimeState | undefined> {
    const row = this.db.prepare(
      "SELECT subject_id, state, failure_count, opened_at, next_probe_at FROM provider_circuits WHERE subject_id = @id"
    ).get({ id: subjectId }) as Record<string, unknown> | undefined;

    return row !== undefined ? this.mapCircuit(row) : undefined;
  }

  public async listCircuits(): Promise<readonly CircuitBreakerRuntimeState[]> {
    const rows = this.db.prepare(
      "SELECT subject_id, state, failure_count, opened_at, next_probe_at FROM provider_circuits"
    ).all({}) as Array<Record<string, unknown>>;

    return rows.map((row) => this.mapCircuit(row));
  }

  public async deleteCircuit(subjectId: string): Promise<boolean> {
    const result = this.db.prepare("DELETE FROM provider_circuits WHERE subject_id = @id").run({ id: subjectId });
    return result.changes > 0;
  }

  // ---------------------------------------------------------------------------
  // Metrics
  // ---------------------------------------------------------------------------

  public async getMetrics(): Promise<MetricsRuntimeState> {
    const rows = this.db.prepare("SELECT name, value FROM provider_metrics").all({}) as Array<{
      name: string;
      value: number;
    }>;

    const counters: Record<string, number> = {};
    for (const row of rows) {
      counters[row.name] = row.value;
    }
    return { counters };
  }

  public async setMetric(name: string, value: number): Promise<void> {
    this.db.prepare(
      `INSERT INTO provider_metrics (name, value) VALUES (@name, @value)
       ON CONFLICT (name) DO UPDATE SET value = @value`
    ).run({ name, value });
  }

  // ---------------------------------------------------------------------------
  // Active Requests
  // ---------------------------------------------------------------------------

  public async insertRequest(request: ActiveRequestRuntimeState): Promise<void> {
    this.db.prepare(
      "INSERT INTO active_requests (request_id, started_at, client, workspace, model, provider_id, account_id, attempt) VALUES (@requestId, @startedAt, @client, @workspace, @model, @providerId, @accountId, @attempt)"
    ).run({
      requestId: request.requestId,
      startedAt: request.startedAt,
      client: request.client ?? null,
      workspace: request.workspace ?? null,
      model: request.model ?? null,
      providerId: request.providerId ?? null,
      accountId: request.accountId ?? null,
      attempt: request.attempt ?? null
    });
  }

  public async completeRequest(requestId: string): Promise<ActiveRequestRuntimeState | undefined> {
    const row = this.db.prepare(
      "SELECT request_id, started_at, client, workspace, model, provider_id, account_id, attempt FROM active_requests WHERE request_id = @id"
    ).get({ id: requestId }) as Record<string, unknown> | undefined;

    if (row !== undefined) {
      this.db.prepare("DELETE FROM active_requests WHERE request_id = @id").run({ id: requestId });
    }

    return row !== undefined ? this.mapRequest(row) : undefined;
  }

  public async listActiveRequests(): Promise<readonly ActiveRequestRuntimeState[]> {
    const rows = this.db.prepare(
      "SELECT request_id, started_at, client, workspace, model, provider_id, account_id, attempt FROM active_requests"
    ).all({}) as Array<Record<string, unknown>>;

    return rows.map((row) => this.mapRequest(row));
  }

  // ---------------------------------------------------------------------------
  // Bulk
  // ---------------------------------------------------------------------------

  public async loadSnapshot(): Promise<ProviderStateSnapshot> {
    const accounts = await this.listAccounts();
    const health = await this.listHealth();
    const circuits = await this.listCircuits();
    const metrics = await this.getMetrics();
    const activeRequests = await this.listActiveRequests();
    return { accounts, health, circuits, metrics, activeRequests };
  }

  public async clear(): Promise<void> {
    this.db.transaction(() => {
      this.db.exec("DELETE FROM provider_accounts");
      this.db.exec("DELETE FROM provider_health");
      this.db.exec("DELETE FROM provider_circuits");
      this.db.exec("DELETE FROM provider_metrics");
      this.db.exec("DELETE FROM active_requests");
    });
  }

  public async close(): Promise<void> {
    // Database connection is managed externally
  }

  // ---------------------------------------------------------------------------
  // Private mappers
  // ---------------------------------------------------------------------------

  private mapAccount(row: Record<string, unknown>): AccountRuntimeState {
    return {
      accountId: row.account_id as string,
      providerId: row.provider_id as string,
      status: row.status as AccountRuntimeState["status"],
      enabled: (row.enabled as number) === 1,
      successCount: row.success_count as number,
      failureCount: row.failure_count as number,
      lastUsedAt: (row.last_used_at as string | null) ?? undefined,
      cooldownUntil: (row.cooldown_until as string | null) ?? undefined
    };
  }

  private mapHealth(row: Record<string, unknown>): HealthRuntimeState {
    return {
      subjectId: row.subject_id as string,
      status: row.status as HealthRuntimeState["status"],
      successCount: row.success_count as number,
      failureCount: row.failure_count as number,
      lastSuccessAt: (row.last_success_at as string | null) ?? undefined,
      lastFailureAt: (row.last_failure_at as string | null) ?? undefined,
      latencyMs: (row.latency_ms as number | null) ?? undefined
    };
  }

  private mapCircuit(row: Record<string, unknown>): CircuitBreakerRuntimeState {
    return {
      subjectId: row.subject_id as string,
      state: row.state as CircuitBreakerRuntimeState["state"],
      failureCount: row.failure_count as number,
      openedAt: (row.opened_at as string | null) ?? undefined,
      nextProbeAt: (row.next_probe_at as string | null) ?? undefined
    };
  }

  private mapRequest(row: Record<string, unknown>): ActiveRequestRuntimeState {
    return {
      requestId: row.request_id as string,
      startedAt: row.started_at as string,
      client: (row.client as string | null) ?? undefined,
      workspace: (row.workspace as string | null) ?? undefined,
      model: (row.model as string | null) ?? undefined,
      providerId: (row.provider_id as string | null) ?? undefined,
      accountId: (row.account_id as string | null) ?? undefined,
      attempt: (row.attempt as number | null) ?? undefined
    };
  }
}
