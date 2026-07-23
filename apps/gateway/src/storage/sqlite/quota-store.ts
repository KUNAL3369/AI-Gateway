/**
 * SQLite-backed QuotaStore for persistent quota tracking.
 *
 * Stores quota usage with window-based tracking (daily/monthly).
 */

import { randomUUID } from "node:crypto";
import type { QuotaLimit, QuotaScope, QuotaWindow } from "@aigateway/core";
import { SqliteDatabase } from "./database.js";

export interface QuotaUsageRecord {
  readonly id: string;
  readonly scope: QuotaScope;
  readonly scopeId: string;
  readonly window: QuotaWindow;
  readonly windowStart: string;
  readonly windowEnd: string;
  readonly currentValue: number;
  readonly maxValue: number;
}

export interface QuotaUsageFilter {
  readonly scope?: QuotaScope;
  readonly scopeId?: string;
  readonly window?: QuotaWindow;
  readonly active?: boolean; // Only return records within their window
}

export class SqliteQuotaStore {
  private readonly db: SqliteDatabase;

  public constructor(db: SqliteDatabase) {
    this.db = db;
  }

  /**
   * Get current usage for a specific scope + window.
   */
  public async getUsage(
    scope: QuotaScope,
    scopeId: string,
    window: QuotaWindow
  ): Promise<QuotaUsageRecord | undefined> {
    const now = new Date().toISOString();

    const row = this.db.prepare(`
      SELECT id, scope, scope_id as scopeId, window,
             window_start as windowStart, window_end as windowEnd,
             current_value as currentValue, max_value as maxValue
      FROM quota_usage
      WHERE scope = @scope
        AND scope_id = @scopeId
        AND window = @win
        AND window_start <= @now
        AND window_end >= @now
    `).get({ scope, scopeId: scopeId, win: window, now }) as QuotaUsageRecord | undefined;

    return row;
  }

  /**
   * Increment usage for a scope. Creates a new window record if none exists.
   */
  public async incrementUsage(
    scope: QuotaScope,
    scopeId: string,
    limit: QuotaLimit
  ): Promise<QuotaUsageRecord> {
    const now = new Date();
    const { windowStart, windowEnd } = this.getWindowRange(limit.window, now);

    const existing = this.db.prepare(`
      SELECT id, scope, scope_id as scopeId, window,
             window_start as windowStart, window_end as windowEnd,
             current_value as currentValue, max_value as maxValue
      FROM quota_usage
      WHERE scope = @scope
        AND scope_id = @scopeId
        AND window = @win
        AND window_start = @windowStart
    `).get({
      scope,
      scopeId,
      win: limit.window,
      windowStart
    }) as QuotaUsageRecord | undefined;

    if (existing !== undefined) {
      // Increment existing window
      this.db.prepare(`
        UPDATE quota_usage
        SET current_value = current_value + 1
        WHERE id = @id
      `).run({ id: existing.id });

      return {
        ...existing,
        currentValue: existing.currentValue + 1
      };
    }

    // Create new window record
    const id = randomUUID();
    const maxValue = limit.maxValue;

    this.db.prepare(`
      INSERT INTO quota_usage (id, scope, scope_id, window, window_start, window_end, current_value, max_value)
      VALUES (@id, @scope, @scopeId, @win, @windowStart, @windowEnd, 1, @maxValue)
    `).run({
      id,
      scope,
      scopeId,
      win: limit.window,
      windowStart,
      windowEnd,
      maxValue
    });

    return {
      id,
      scope,
      scopeId,
      window: limit.window,
      windowStart,
      windowEnd,
      currentValue: 1,
      maxValue
    };
  }

  /**
   * Reset usage for a specific scope + window.
   */
  public async resetUsage(
    scope: QuotaScope,
    scopeId: string,
    window: QuotaWindow
  ): Promise<void> {
    this.db.prepare(`
      DELETE FROM quota_usage
      WHERE scope = @scope AND scope_id = @scopeId AND window = @win
    `).run({ scope, scopeId, win: window });
  }

  /**
   * List usage records matching filter.
   */
  public async listUsage(filter?: QuotaUsageFilter): Promise<readonly QuotaUsageRecord[]> {
    const conditions: string[] = [];
    const params: Record<string, unknown> = {};

    if (filter?.scope !== undefined) {
      conditions.push("scope = @scope");
      params.scope = filter.scope;
    }
    if (filter?.scopeId !== undefined) {
      conditions.push("scope_id = @scopeId");
      params.scopeId = filter.scopeId;
    }
    if (filter?.window !== undefined) {
      conditions.push("window = @win");
      params.win = filter.window;
    }
    if (filter?.active === true) {
      const now = new Date().toISOString();
      conditions.push("window_start <= @now AND window_end >= @now");
      params.now = now;
    }

    const whereClause = conditions.length > 0
      ? `WHERE ${conditions.join(" AND ")}`
      : "";

    return this.db.prepare(`
      SELECT id, scope, scope_id as scopeId, window,
             window_start as windowStart, window_end as windowEnd,
             current_value as currentValue, max_value as maxValue
      FROM quota_usage
      ${whereClause}
      ORDER BY window_start DESC
    `).all(params) as readonly QuotaUsageRecord[];
  }

  /**
   * Get total usage across all records for a scope.
   */
  public async getTotalUsage(scope: QuotaScope, scopeId: string): Promise<number> {
    const result = this.db.prepare(`
      SELECT COALESCE(SUM(current_value), 0) as total
      FROM quota_usage
      WHERE scope = @scope AND scope_id = @scopeId
    `).get({ scope, scopeId }) as { total: number };
    return result.total;
  }

  /**
   * Clean up expired window records.
   */
  public async cleanExpired(): Promise<number> {
    const now = new Date().toISOString();
    const result = this.db.prepare(`
      DELETE FROM quota_usage WHERE window_end < @now
    `).run({ now });
    return result.changes;
  }

  // ---------------------------------------------------------------------------
  // Private helpers
  // ---------------------------------------------------------------------------

  private getWindowRange(window: QuotaWindow, now: Date): { windowStart: string; windowEnd: string } {
    const start = new Date(now);
    const end = new Date(now);

    if (window === "daily") {
      start.setUTCHours(0, 0, 0, 0);
      end.setUTCHours(23, 59, 59, 999);
    } else {
      // monthly
      start.setUTCDate(1);
      start.setUTCHours(0, 0, 0, 0);
      end.setUTCMonth(end.getUTCMonth() + 1, 0);
      end.setUTCHours(23, 59, 59, 999);
    }

    return {
      windowStart: start.toISOString(),
      windowEnd: end.toISOString()
    };
  }
}
