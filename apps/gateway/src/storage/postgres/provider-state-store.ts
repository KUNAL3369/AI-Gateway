/**
 * PostgreSQL-backed ProviderStateStore implementation.
 *
 * Implements the ProviderStateStore interface from @aigateway/core
 * using node-postgres for persistent provider runtime state.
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
import { PostgresClient } from "./client.js";

export class PostgresProviderStateStore implements ProviderStateStore {
  private readonly client: PostgresClient;

  public constructor(client: PostgresClient) {
    this.client = client;
  }

  // ---------------------------------------------------------------------------
  // Accounts
  // ---------------------------------------------------------------------------

  public async upsertAccount(state: AccountRuntimeState): Promise<void> {
    await this.client.execute(
      `INSERT INTO provider_accounts (account_id, provider_id, status, enabled, success_count, failure_count, last_used_at, cooldown_until)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (account_id) DO UPDATE SET
         provider_id = $2, status = $3, enabled = $4,
         success_count = $5, failure_count = $6, last_used_at = $7, cooldown_until = $8`,
      [
        state.accountId,
        state.providerId,
        state.status,
        state.enabled,
        state.successCount,
        state.failureCount,
        state.lastUsedAt ?? null,
        state.cooldownUntil ?? null
      ]
    );
  }

  public async getAccount(accountId: string): Promise<AccountRuntimeState | undefined> {
    const row = await this.client.queryOne<Record<string, unknown>>(
      "SELECT * FROM provider_accounts WHERE account_id = $1",
      [accountId]
    );
    return row !== null ? this.mapAccount(row) : undefined;
  }

  public async listAccounts(): Promise<readonly AccountRuntimeState[]> {
    const rows = await this.client.query<Record<string, unknown>>(
      "SELECT * FROM provider_accounts"
    );
    return rows.map((row) => this.mapAccount(row));
  }

  public async deleteAccount(accountId: string): Promise<boolean> {
    const result = await this.client.getPool().query(
      "DELETE FROM provider_accounts WHERE account_id = $1",
      [accountId]
    );
    return (result.rowCount ?? 0) > 0;
  }

  // ---------------------------------------------------------------------------
  // Health
  // ---------------------------------------------------------------------------

  public async upsertHealth(state: HealthRuntimeState): Promise<void> {
    await this.client.execute(
      `INSERT INTO provider_health (subject_id, status, success_count, failure_count, last_success_at, last_failure_at, latency_ms)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (subject_id) DO UPDATE SET
         status = $2, success_count = $3, failure_count = $4,
         last_success_at = $5, last_failure_at = $6, latency_ms = $7`,
      [
        state.subjectId,
        state.status,
        state.successCount,
        state.failureCount,
        state.lastSuccessAt ?? null,
        state.lastFailureAt ?? null,
        state.latencyMs ?? null
      ]
    );
  }

  public async getHealth(subjectId: string): Promise<HealthRuntimeState | undefined> {
    const row = await this.client.queryOne<Record<string, unknown>>(
      "SELECT * FROM provider_health WHERE subject_id = $1",
      [subjectId]
    );
    return row !== null ? this.mapHealth(row) : undefined;
  }

  public async listHealth(): Promise<readonly HealthRuntimeState[]> {
    const rows = await this.client.query<Record<string, unknown>>(
      "SELECT * FROM provider_health"
    );
    return rows.map((row) => this.mapHealth(row));
  }

  public async deleteHealth(subjectId: string): Promise<boolean> {
    const result = await this.client.getPool().query(
      "DELETE FROM provider_health WHERE subject_id = $1",
      [subjectId]
    );
    return (result.rowCount ?? 0) > 0;
  }

  // ---------------------------------------------------------------------------
  // Circuit Breaker
  // ---------------------------------------------------------------------------

  public async upsertCircuit(state: CircuitBreakerRuntimeState): Promise<void> {
    await this.client.execute(
      `INSERT INTO provider_circuits (subject_id, state, failure_count, opened_at, next_probe_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (subject_id) DO UPDATE SET
         state = $2, failure_count = $3, opened_at = $4, next_probe_at = $5`,
      [
        state.subjectId,
        state.state,
        state.failureCount,
        state.openedAt ?? null,
        state.nextProbeAt ?? null
      ]
    );
  }

  public async getCircuit(subjectId: string): Promise<CircuitBreakerRuntimeState | undefined> {
    const row = await this.client.queryOne<Record<string, unknown>>(
      "SELECT * FROM provider_circuits WHERE subject_id = $1",
      [subjectId]
    );
    return row !== null ? this.mapCircuit(row) : undefined;
  }

  public async listCircuits(): Promise<readonly CircuitBreakerRuntimeState[]> {
    const rows = await this.client.query<Record<string, unknown>>(
      "SELECT * FROM provider_circuits"
    );
    return rows.map((row) => this.mapCircuit(row));
  }

  public async deleteCircuit(subjectId: string): Promise<boolean> {
    const result = await this.client.getPool().query(
      "DELETE FROM provider_circuits WHERE subject_id = $1",
      [subjectId]
    );
    return (result.rowCount ?? 0) > 0;
  }

  // ---------------------------------------------------------------------------
  // Metrics
  // ---------------------------------------------------------------------------

  public async getMetrics(): Promise<MetricsRuntimeState> {
    const rows = await this.client.query<{ name: string; value: number }>(
      "SELECT name, value FROM provider_metrics"
    );

    const counters: Record<string, number> = {};
    for (const row of rows) {
      counters[row.name] = Number(row.value);
    }
    return { counters };
  }

  public async setMetric(name: string, value: number): Promise<void> {
    await this.client.execute(
      `INSERT INTO provider_metrics (name, value) VALUES ($1, $2)
       ON CONFLICT (name) DO UPDATE SET value = $2`,
      [name, value]
    );
  }

  // ---------------------------------------------------------------------------
  // Active Requests
  // ---------------------------------------------------------------------------

  public async insertRequest(request: ActiveRequestRuntimeState): Promise<void> {
    await this.client.execute(
      "INSERT INTO active_requests (request_id, started_at, client, workspace, model, provider_id, account_id, attempt) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)",
      [
        request.requestId,
        request.startedAt,
        request.client ?? null,
        request.workspace ?? null,
        request.model ?? null,
        request.providerId ?? null,
        request.accountId ?? null,
        request.attempt ?? null
      ]
    );
  }

  public async completeRequest(requestId: string): Promise<ActiveRequestRuntimeState | undefined> {
    const row = await this.client.queryOne<Record<string, unknown>>(
      "SELECT * FROM active_requests WHERE request_id = $1",
      [requestId]
    );

    if (row !== null) {
      await this.client.execute("DELETE FROM active_requests WHERE request_id = $1", [requestId]);
    }

    return row !== null ? this.mapRequest(row) : undefined;
  }

  public async listActiveRequests(): Promise<readonly ActiveRequestRuntimeState[]> {
    const rows = await this.client.query<Record<string, unknown>>(
      "SELECT * FROM active_requests"
    );
    return rows.map((row) => this.mapRequest(row));
  }

  // ---------------------------------------------------------------------------
  // Bulk
  // ---------------------------------------------------------------------------

  public async loadSnapshot(): Promise<ProviderStateSnapshot> {
    return this.client.transaction(async () => ({
      accounts: await this.listAccounts(),
      health: await this.listHealth(),
      circuits: await this.listCircuits(),
      metrics: await this.getMetrics(),
      activeRequests: await this.listActiveRequests()
    }));
  }

  public async clear(): Promise<void> {
    await this.client.transaction(async (client) => {
      await client.query("TRUNCATE provider_accounts, provider_health, provider_circuits, provider_metrics, active_requests");
    });
  }

  public async close(): Promise<void> {
    // Connection is managed externally
  }

  // ---------------------------------------------------------------------------
  // Private mappers
  // ---------------------------------------------------------------------------

  private mapAccount(row: Record<string, unknown>): AccountRuntimeState {
    return {
      accountId: row.account_id as string,
      providerId: row.provider_id as string,
      status: row.status as AccountRuntimeState["status"],
      enabled: row.enabled as boolean,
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
