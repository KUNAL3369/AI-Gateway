/**
 * ProviderStateStore — pluggable interface for persisting provider runtime state.
 *
 * Stores account state, health status, circuit breaker state, metrics counters,
 * and active requests. Replaces the in-memory Maps in RuntimeState with
 * persistent storage for production deployments.
 *
 * Implementations:
 * - InMemoryProviderStateStore: in-memory, lost on restart (default)
 * - SqliteProviderStateStore: persistent, local (apps/gateway)
 * - PostgresProviderStateStore: persistent, shared (apps/gateway)
 * - RedisProviderStateStore: distributed, shared across instances (apps/gateway)
 */

import type {
  AccountRuntimeState,
  HealthRuntimeState,
  CircuitBreakerRuntimeState,
  MetricsRuntimeState,
  ActiveRequestRuntimeState
} from "../state/index.js";

// ---------------------------------------------------------------------------
// Snapshot type
// ---------------------------------------------------------------------------

export interface ProviderStateSnapshot {
  readonly accounts: readonly AccountRuntimeState[];
  readonly health: readonly HealthRuntimeState[];
  readonly circuits: readonly CircuitBreakerRuntimeState[];
  readonly metrics: MetricsRuntimeState;
  readonly activeRequests: readonly ActiveRequestRuntimeState[];
}

// ---------------------------------------------------------------------------
// Interface
// ---------------------------------------------------------------------------

export interface ProviderStateStore {
  // --- Accounts ---
  upsertAccount(state: AccountRuntimeState): Promise<void>;
  getAccount(accountId: string): Promise<AccountRuntimeState | undefined>;
  listAccounts(): Promise<readonly AccountRuntimeState[]>;
  deleteAccount(accountId: string): Promise<boolean>;

  // --- Health ---
  upsertHealth(state: HealthRuntimeState): Promise<void>;
  getHealth(subjectId: string): Promise<HealthRuntimeState | undefined>;
  listHealth(): Promise<readonly HealthRuntimeState[]>;
  deleteHealth(subjectId: string): Promise<boolean>;

  // --- Circuit Breaker ---
  upsertCircuit(state: CircuitBreakerRuntimeState): Promise<void>;
  getCircuit(subjectId: string): Promise<CircuitBreakerRuntimeState | undefined>;
  listCircuits(): Promise<readonly CircuitBreakerRuntimeState[]>;
  deleteCircuit(subjectId: string): Promise<boolean>;

  // --- Metrics ---
  getMetrics(): Promise<MetricsRuntimeState>;
  setMetric(name: string, value: number): Promise<void>;

  // --- Active Requests ---
  insertRequest(request: ActiveRequestRuntimeState): Promise<void>;
  completeRequest(requestId: string): Promise<ActiveRequestRuntimeState | undefined>;
  listActiveRequests(): Promise<readonly ActiveRequestRuntimeState[]>;

  // --- Bulk ---
  /** Load full state snapshot (for bootstrap hydration). */
  loadSnapshot(): Promise<ProviderStateSnapshot>;

  /** Clear all persisted state. */
  clear(): Promise<void>;

  /** Close the backing connection. */
  close(): Promise<void>;
}

// ---------------------------------------------------------------------------
// In-memory implementation
// ---------------------------------------------------------------------------

export class InMemoryProviderStateStore implements ProviderStateStore {
  private readonly accounts = new Map<string, AccountRuntimeState>();
  private readonly health = new Map<string, HealthRuntimeState>();
  private readonly circuits = new Map<string, CircuitBreakerRuntimeState>();
  private metrics: MetricsRuntimeState = { counters: {} };
  private readonly activeRequests = new Map<string, ActiveRequestRuntimeState>();

  public async upsertAccount(state: AccountRuntimeState): Promise<void> {
    this.accounts.set(state.accountId, { ...state });
  }

  public async getAccount(accountId: string): Promise<AccountRuntimeState | undefined> {
    const state = this.accounts.get(accountId);
    return state !== undefined ? { ...state } : undefined;
  }

  public async listAccounts(): Promise<readonly AccountRuntimeState[]> {
    return Array.from(this.accounts.values()).map((s) => ({ ...s }));
  }

  public async deleteAccount(accountId: string): Promise<boolean> {
    return this.accounts.delete(accountId);
  }

  public async upsertHealth(state: HealthRuntimeState): Promise<void> {
    this.health.set(state.subjectId, { ...state });
  }

  public async getHealth(subjectId: string): Promise<HealthRuntimeState | undefined> {
    const state = this.health.get(subjectId);
    return state !== undefined ? { ...state } : undefined;
  }

  public async listHealth(): Promise<readonly HealthRuntimeState[]> {
    return Array.from(this.health.values()).map((s) => ({ ...s }));
  }

  public async deleteHealth(subjectId: string): Promise<boolean> {
    return this.health.delete(subjectId);
  }

  public async upsertCircuit(state: CircuitBreakerRuntimeState): Promise<void> {
    this.circuits.set(state.subjectId, { ...state });
  }

  public async getCircuit(
    subjectId: string
  ): Promise<CircuitBreakerRuntimeState | undefined> {
    const state = this.circuits.get(subjectId);
    return state !== undefined ? { ...state } : undefined;
  }

  public async listCircuits(): Promise<readonly CircuitBreakerRuntimeState[]> {
    return Array.from(this.circuits.values()).map((s) => ({ ...s }));
  }

  public async deleteCircuit(subjectId: string): Promise<boolean> {
    return this.circuits.delete(subjectId);
  }

  public async getMetrics(): Promise<MetricsRuntimeState> {
    return { ...this.metrics, counters: { ...this.metrics.counters } };
  }

  public async setMetric(name: string, value: number): Promise<void> {
    this.metrics = {
      counters: { ...this.metrics.counters, [name]: value }
    };
  }

  public async insertRequest(request: ActiveRequestRuntimeState): Promise<void> {
    this.activeRequests.set(request.requestId, { ...request });
  }

  public async completeRequest(
    requestId: string
  ): Promise<ActiveRequestRuntimeState | undefined> {
    const request = this.activeRequests.get(requestId);
    if (request !== undefined) {
      this.activeRequests.delete(requestId);
    }
    return request !== undefined ? { ...request } : undefined;
  }

  public async listActiveRequests(): Promise<readonly ActiveRequestRuntimeState[]> {
    return Array.from(this.activeRequests.values()).map((s) => ({ ...s }));
  }

  public async loadSnapshot(): Promise<ProviderStateSnapshot> {
    return {
      accounts: await this.listAccounts(),
      health: await this.listHealth(),
      circuits: await this.listCircuits(),
      metrics: await this.getMetrics(),
      activeRequests: await this.listActiveRequests()
    };
  }

  public async clear(): Promise<void> {
    this.accounts.clear();
    this.health.clear();
    this.circuits.clear();
    this.metrics = { counters: {} };
    this.activeRequests.clear();
  }

  public async close(): Promise<void> {
    // No resources to release
  }
}
