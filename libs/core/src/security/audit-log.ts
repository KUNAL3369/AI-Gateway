/**
 * Audit logging for security events.
 *
 * Captures authentication, authorization, quota, rate-limit,
 * and other security-relevant events into an audit trail.
 */

import { randomUUID } from "node:crypto";
import type { EventBus } from "../application/ports/event-bus.js";
import type { SecurityEventMap } from "./events.js";

// ---------------------------------------------------------------------------
// Audit entry
// ---------------------------------------------------------------------------

export interface AuditEntry {
  readonly id: string;
  readonly eventType: string;
  readonly identityId?: string;
  readonly action: string;
  readonly resource: string;
  readonly outcome: "success" | "failure";
  readonly details?: string;
  readonly timestamp: string;
}

// ---------------------------------------------------------------------------
// Audit store interface
// ---------------------------------------------------------------------------

export interface AuditStore {
  append(entry: AuditEntry): Promise<void>;
  query(filter: AuditFilter): Promise<readonly AuditEntry[]>;
  count(filter: AuditFilter): Promise<number>;
  close(): Promise<void>;
}

export interface AuditFilter {
  readonly eventType?: string;
  readonly identityId?: string;
  readonly outcome?: "success" | "failure";
  readonly since?: string;
  readonly until?: string;
  readonly limit?: number;
  readonly offset?: number;
}

// ---------------------------------------------------------------------------
// In-memory audit store
// ---------------------------------------------------------------------------

export class InMemoryAuditStore implements AuditStore {
  private readonly entries: AuditEntry[] = [];
  private readonly maxEntries: number;

  public constructor(maxEntries: number = 10_000) {
    this.maxEntries = maxEntries;
  }

  public async append(entry: AuditEntry): Promise<void> {
    this.entries.push(entry);

    // Trim oldest entries when exceeding max
    if (this.entries.length > this.maxEntries) {
      this.entries.splice(0, this.entries.length - this.maxEntries);
    }
  }

  public async query(filter: AuditFilter): Promise<readonly AuditEntry[]> {
    let results = this.entries;

    if (filter.eventType !== undefined) {
      results = results.filter((e) => e.eventType === filter.eventType);
    }
    if (filter.identityId !== undefined) {
      results = results.filter((e) => e.identityId === filter.identityId);
    }
    if (filter.outcome !== undefined) {
      results = results.filter((e) => e.outcome === filter.outcome);
    }
    if (filter.since !== undefined) {
      results = results.filter((e) => e.timestamp >= filter.since!);
    }
    if (filter.until !== undefined) {
      results = results.filter((e) => e.timestamp <= filter.until!);
    }

    // Sort by timestamp descending (most recent first)
    results = [...results].sort(
      (a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
    );

    const offset = filter.offset ?? 0;
    const limit = filter.limit ?? results.length;
    results = results.slice(offset, offset + limit);

    return results;
  }

  public async count(filter: AuditFilter): Promise<number> {
    const { limit: _limit, offset: _offset, ...rest } = filter;
    const results = await this.query(rest);
    return results.length;
  }

  public async close(): Promise<void> {
    this.entries.length = 0;
  }
}

// ---------------------------------------------------------------------------
// Audit Logger — subscribes to security events and writes to the store
// ---------------------------------------------------------------------------

export class AuditLogger {
  private readonly store: AuditStore;
  private readonly eventBus: EventBus<SecurityEventMap> | undefined;

  public constructor(store: AuditStore, eventBus: EventBus<SecurityEventMap> | undefined = undefined) {
    this.store = store;
    this.eventBus = eventBus;
  }

  /**
   * Log an arbitrary security audit entry.
   */
  public async log(entry: Omit<AuditEntry, "id" | "timestamp">): Promise<void> {
    const auditEntry: AuditEntry = {
      ...entry,
      id: randomUUID(),
      timestamp: new Date().toISOString()
    };

    await this.store.append(auditEntry);

    if (this.eventBus !== undefined) {
      await this.eventBus.publish({
        id: randomUUID(),
        name: "SecurityAuditEvent",
        occurredAt: new Date(),
        payload: {
          eventType: auditEntry.eventType,
          identityId: auditEntry.identityId,
          action: auditEntry.action,
          resource: auditEntry.resource,
          outcome: auditEntry.outcome,
          details: auditEntry.details,
          timestamp: auditEntry.timestamp
        }
      } as SecurityEventMap["SecurityAuditEvent"]);
    }
  }

  /**
   * Query the audit store.
   */
  public async query(filter: AuditFilter): Promise<readonly AuditEntry[]> {
    return this.store.query(filter);
  }

  /**
   * Get the underlying store.
   */
  public getStore(): AuditStore {
    return this.store;
  }

  // -----------------------------------------------------------------------
  // Typed audit methods for specific event categories
  // -----------------------------------------------------------------------

  /**
   * Log a session-related audit event.
   */
  public async logSessionEvent(event: {
    readonly eventType: "session.created" | "session.refreshed" | "session.invalidated";
    readonly sessionId: string;
    readonly identityId: string;
    readonly tenantId?: string;
    readonly method?: string;
    readonly reason?: string;
  }): Promise<void> {
    await this.log({
      eventType: `session.${event.eventType.split(".")[1]}`,
      identityId: event.identityId,
      action: event.eventType.split(".")[1] ?? "unknown",
      resource: `session:${event.sessionId}`,
      outcome: "success",
      details: JSON.stringify({
        sessionId: event.sessionId,
        tenantId: event.tenantId,
        method: event.method,
        reason: event.reason
      })
    });
  }

  /**
   * Log an authentication provider audit event.
   */
  public async logAuthProviderEvent(event: {
    readonly eventType: "auth.oauth2" | "auth.oidc" | "auth.saml" | "auth.ldap";
    readonly identityId?: string;
    readonly success: boolean;
    readonly error?: string;
  }): Promise<void> {
    await this.log({
      eventType: event.eventType,
      action: "authenticate",
      resource: "auth",
      outcome: event.success ? "success" : "failure",
      ...(event.identityId !== undefined ? { identityId: event.identityId } : {}),
      ...(event.error !== undefined ? { details: event.error } : {})
    });
  }

  /**
   * Log an MFA-related audit event.
   */
  public async logMfaEvent(event: {
    readonly eventType: "mfa.setup" | "mfa.verified" | "mfa.failed" | "mfa.disabled";
    readonly identityId: string;
    readonly method: string;
    readonly reason?: string;
  }): Promise<void> {
    await this.log({
      eventType: event.eventType,
      identityId: event.identityId,
      action: event.eventType.split(".")[1] ?? "unknown",
      resource: "mfa",
      outcome: event.eventType.includes("failed") ? "failure" : "success",
      details: JSON.stringify({
        method: event.method,
        reason: event.reason
      })
    });
  }

  /**
   * Log a role management audit event.
   */
  public async logRoleEvent(event: {
    readonly eventType: "role.assigned" | "role.revoked" | "role.created" | "role.deleted";
    readonly identityId: string;
    readonly roleName: string;
    readonly scope?: string;
  }): Promise<void> {
    await this.log({
      eventType: event.eventType,
      identityId: event.identityId,
      action: event.eventType.split(".")[1] ?? "unknown",
      resource: `role:${event.roleName}`,
      outcome: "success",
      details: JSON.stringify({
        roleName: event.roleName,
        scope: event.scope
      })
    });
  }

  /**
   * Log a refresh token audit event.
   */
  public async logRefreshTokenEvent(event: {
    readonly eventType: "refresh_token.rotated" | "refresh_token.reuse_detected";
    readonly identityId: string;
    readonly tokenId: string;
    readonly familyId?: string;
  }): Promise<void> {
    await this.log({
      eventType: event.eventType,
      identityId: event.identityId,
      action: event.eventType.split(".")[1] ?? "unknown",
      resource: `refresh_token:${event.tokenId}`,
      outcome: "success",
      details: JSON.stringify({
        tokenId: event.tokenId,
        familyId: event.familyId
      })
    });
  }

  /**
   * Close the audit logger.
   */
  public async close(): Promise<void> {
    await this.store.close();
  }
}
