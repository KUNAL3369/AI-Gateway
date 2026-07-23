/**
 * PostgreSQL-backed MetricsStore implementation.
 *
 * Implements the MetricsStore interface from @aigateway/core
 * using node-postgres for persistent dashboard metrics.
 */

import type { MetricsStore, MetricsMinuteRecord } from "@aigateway/core";
import { PostgresClient } from "./client.js";

export class PostgresMetricsStore implements MetricsStore {
  private readonly client: PostgresClient;

  public constructor(client: PostgresClient) {
    this.client = client;
  }

  public async upsertMinute(record: MetricsMinuteRecord): Promise<void> {
    await this.client.execute(
      `INSERT INTO metrics_minutes (minute_key, total_requests, successful_requests, failed_requests, total_latency_ms, errors_by_provider, latency_by_provider)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb)
       ON CONFLICT (minute_key) DO UPDATE SET
         total_requests = $2, successful_requests = $3, failed_requests = $4,
         total_latency_ms = $5, errors_by_provider = $6::jsonb, latency_by_provider = $7::jsonb`,
      [
        record.minuteKey,
        record.totalRequests,
        record.successfulRequests,
        record.failedRequests,
        record.totalLatencyMs,
        JSON.stringify(record.errorsByProvider),
        JSON.stringify(record.latencyByProvider)
      ]
    );
  }

  public async getMinutes(): Promise<readonly MetricsMinuteRecord[]> {
    const rows = await this.client.query<{
      minute_key: string;
      total_requests: number;
      successful_requests: number;
      failed_requests: number;
      total_latency_ms: number;
      errors_by_provider: string;
      latency_by_provider: string;
    }>(
      "SELECT minute_key, total_requests, successful_requests, failed_requests, total_latency_ms, errors_by_provider::text, latency_by_provider::text FROM metrics_minutes ORDER BY minute_key ASC"
    );

    return rows.map((row) => ({
      minuteKey: row.minute_key,
      totalRequests: row.total_requests,
      successfulRequests: row.successful_requests,
      failedRequests: row.failed_requests,
      totalLatencyMs: Number(row.total_latency_ms),
      errorsByProvider: JSON.parse(row.errors_by_provider ?? "{}") as Readonly<Record<string, number>>,
      latencyByProvider: JSON.parse(row.latency_by_provider ?? "{}") as Readonly<
        Record<string, { readonly totalMs: number; readonly count: number }>
      >
    }));
  }

  public async trimTo(maxMinutes: number): Promise<void> {
    await this.client.execute(
      `DELETE FROM metrics_minutes WHERE minute_key NOT IN (
        SELECT minute_key FROM metrics_minutes ORDER BY minute_key DESC LIMIT $1
      )`,
      [maxMinutes]
    );
  }

  public async clear(): Promise<void> {
    await this.client.execute("TRUNCATE metrics_minutes");
  }

  public async close(): Promise<void> {
    // Connection is managed externally
  }
}
