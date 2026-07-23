/**
 * SQLite-backed MetricsStore implementation.
 *
 * Implements the MetricsStore interface from @aigateway/core
 * using better-sqlite3 for persistent dashboard metrics.
 */

import type { MetricsStore, MetricsMinuteRecord } from "@aigateway/core";
import { SqliteDatabase } from "./database.js";

export class SqliteMetricsStore implements MetricsStore {
  private readonly db: SqliteDatabase;

  public constructor(db: SqliteDatabase) {
    this.db = db;
  }

  public async upsertMinute(record: MetricsMinuteRecord): Promise<void> {
    this.db.prepare(
      `INSERT INTO metrics_minutes (minute_key, total_requests, successful_requests, failed_requests, total_latency_ms, errors_by_provider, latency_by_provider)
       VALUES (@minuteKey, @totalRequests, @successfulRequests, @failedRequests, @totalLatencyMs, @errorsByProvider, @latencyByProvider)
       ON CONFLICT (minute_key) DO UPDATE SET
         total_requests = @totalRequests,
         successful_requests = @successfulRequests,
         failed_requests = @failedRequests,
         total_latency_ms = @totalLatencyMs,
         errors_by_provider = @errorsByProvider,
         latency_by_provider = @latencyByProvider`
    ).run({
      minuteKey: record.minuteKey,
      totalRequests: record.totalRequests,
      successfulRequests: record.successfulRequests,
      failedRequests: record.failedRequests,
      totalLatencyMs: record.totalLatencyMs,
      errorsByProvider: JSON.stringify(record.errorsByProvider),
      latencyByProvider: JSON.stringify(record.latencyByProvider)
    });
  }

  public async getMinutes(): Promise<readonly MetricsMinuteRecord[]> {
    const rows = this.db.prepare(
      "SELECT minute_key, total_requests, successful_requests, failed_requests, total_latency_ms, errors_by_provider, latency_by_provider FROM metrics_minutes ORDER BY minute_key ASC"
    ).all({}) as Array<Record<string, unknown>>;

    return rows.map((row) => ({
      minuteKey: row.minute_key as string,
      totalRequests: row.total_requests as number,
      successfulRequests: row.successful_requests as number,
      failedRequests: row.failed_requests as number,
      totalLatencyMs: row.total_latency_ms as number,
      errorsByProvider: JSON.parse((row.errors_by_provider as string) ?? "{}") as Readonly<Record<string, number>>,
      latencyByProvider: JSON.parse((row.latency_by_provider as string) ?? "{}") as Readonly<
        Record<string, { readonly totalMs: number; readonly count: number }>
      >
    }));
  }

  public async trimTo(maxMinutes: number): Promise<void> {
    this.db.prepare(
      `DELETE FROM metrics_minutes WHERE minute_key NOT IN (
        SELECT minute_key FROM metrics_minutes ORDER BY minute_key DESC LIMIT @limit
      )`
    ).run({ limit: maxMinutes });
  }

  public async clear(): Promise<void> {
    this.db.exec("DELETE FROM metrics_minutes");
  }

  public async close(): Promise<void> {
    // Database connection is managed externally
  }
}
