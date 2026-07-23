/**
 * SQLite-backed AuditStore implementation.
 *
 * Implements the AuditStore interface from @aigateway/core
 * using better-sqlite3 for persistent audit logging.
 */

import { randomUUID } from "node:crypto";
import type {
  AuditEntry,
  AuditFilter,
  AuditStore
} from "@aigateway/core";
import { SqliteDatabase } from "./database.js";

export class SqliteAuditStore implements AuditStore {
  private readonly db: SqliteDatabase;

  public constructor(db: SqliteDatabase) {
    this.db = db;
  }

  public async append(entry: AuditEntry): Promise<void> {
    const stmt = this.db.prepare(`
      INSERT INTO audit_logs (id, event_type, identity_id, action, resource, outcome, details, timestamp)
      VALUES (@id, @eventType, @identityId, @action, @resource, @outcome, @details, @timestamp)
    `);

    stmt.run({
      id: entry.id ?? randomUUID(),
      eventType: entry.eventType,
      identityId: entry.identityId ?? null,
      action: entry.action,
      resource: entry.resource,
      outcome: entry.outcome,
      details: entry.details ?? null,
      timestamp: entry.timestamp
    });
  }

  public async query(filter: AuditFilter): Promise<readonly AuditEntry[]> {
    const conditions: string[] = [];
    const params: Record<string, unknown> = {};

    if (filter.eventType !== undefined) {
      conditions.push("event_type = @eventType");
      params.eventType = filter.eventType;
    }
    if (filter.identityId !== undefined) {
      conditions.push("identity_id = @identityId");
      params.identityId = filter.identityId;
    }
    if (filter.outcome !== undefined) {
      conditions.push("outcome = @outcome");
      params.outcome = filter.outcome;
    }
    if (filter.since !== undefined) {
      conditions.push("timestamp >= @since");
      params.since = filter.since;
    }
    if (filter.until !== undefined) {
      conditions.push("timestamp <= @until");
      params.until = filter.until;
    }

    const whereClause = conditions.length > 0
      ? `WHERE ${conditions.join(" AND ")}`
      : "";

    const limit = filter.limit ?? 100;
    const offset = filter.offset ?? 0;

    const sql = `
      SELECT id, event_type as eventType, identity_id as identityId,
             action, resource, outcome, details, timestamp
      FROM audit_logs
      ${whereClause}
      ORDER BY timestamp DESC
      LIMIT @limit OFFSET @offset
    `;

    const rows = this.db.prepare(sql).all({
      ...params,
      limit,
      offset
    }) as Array<AuditEntry>;

    return rows;
  }

  public async count(filter: AuditFilter): Promise<number> {
    const conditions: string[] = [];
    const params: Record<string, unknown> = {};

    if (filter.eventType !== undefined) {
      conditions.push("event_type = @eventType");
      params.eventType = filter.eventType;
    }
    if (filter.identityId !== undefined) {
      conditions.push("identity_id = @identityId");
      params.identityId = filter.identityId;
    }
    if (filter.outcome !== undefined) {
      conditions.push("outcome = @outcome");
      params.outcome = filter.outcome;
    }
    if (filter.since !== undefined) {
      conditions.push("timestamp >= @since");
      params.since = filter.since;
    }
    if (filter.until !== undefined) {
      conditions.push("timestamp <= @until");
      params.until = filter.until;
    }

    const whereClause = conditions.length > 0
      ? `WHERE ${conditions.join(" AND ")}`
      : "";

    const sql = `SELECT COUNT(*) as count FROM audit_logs ${whereClause}`;

    const result = this.db.prepare(sql).get(params) as { count: number };
    return result.count;
  }

  public async close(): Promise<void> {
    // Database connection is managed by SqliteDatabase — do not close here
  }
}
