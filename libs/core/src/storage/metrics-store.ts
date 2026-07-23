/**
 * MetricsStore — pluggable interface for persisting dashboard metrics.
 *
 * Stores per-minute aggregated metrics data (ring buffer) that the dashboard
 * reads for real-time metrics summaries. Write-through pattern: the in-memory
 * ring buffer stays fast for reads, while this store provides persistence.
 *
 * Implementations:
 * - InMemoryMetricsStore: in-memory, lost on restart (default)
 * - SqliteMetricsStore: persistent, local (apps/gateway)
 * - PostgresMetricsStore: persistent, shared (apps/gateway)
 * - RedisMetricsStore: distributed, shared across instances (apps/gateway)
 */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface MetricsMinuteRecord {
  readonly minuteKey: string;
  readonly totalRequests: number;
  readonly successfulRequests: number;
  readonly failedRequests: number;
  readonly totalLatencyMs: number;
  readonly errorsByProvider: Readonly<Record<string, number>>;
  readonly latencyByProvider: Readonly<
    Record<string, { readonly totalMs: number; readonly count: number }>
  >;
}

// ---------------------------------------------------------------------------
// Interface
// ---------------------------------------------------------------------------

export interface MetricsStore {
  /** Append or update a minute-bucket record. */
  upsertMinute(record: MetricsMinuteRecord): Promise<void>;

  /** Get all minutes in the buffer (ordered oldest to newest). */
  getMinutes(): Promise<readonly MetricsMinuteRecord[]>;

  /** Trim the buffer to the N most recent minutes. */
  trimTo(maxMinutes: number): Promise<void>;

  /** Clear all metrics. */
  clear(): Promise<void>;

  /** Close the backing connection. */
  close(): Promise<void>;
}

// ---------------------------------------------------------------------------
// In-memory implementation
// ---------------------------------------------------------------------------

export class InMemoryMetricsStore implements MetricsStore {
  private readonly store = new Map<string, MetricsMinuteRecord>();

  public async upsertMinute(record: MetricsMinuteRecord): Promise<void> {
    this.store.set(record.minuteKey, record);
  }

  public async getMinutes(): Promise<readonly MetricsMinuteRecord[]> {
    return Array.from(this.store.values()).sort((a, b) =>
      a.minuteKey.localeCompare(b.minuteKey)
    );
  }

  public async trimTo(maxMinutes: number): Promise<void> {
    const sorted = Array.from(this.store.values()).sort((a, b) =>
      a.minuteKey.localeCompare(b.minuteKey)
    );
    if (sorted.length > maxMinutes) {
      const toRemove = sorted.slice(0, sorted.length - maxMinutes);
      for (const entry of toRemove) {
        this.store.delete(entry.minuteKey);
      }
    }
  }

  public async clear(): Promise<void> {
    this.store.clear();
  }

  public async close(): Promise<void> {
    // No resources to release
  }
}
