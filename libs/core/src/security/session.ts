/**
 * Session Manager — manages user session lifecycle including creation,
 * refresh, and invalidation with event-driven notifications.
 */

import { randomUUID } from "node:crypto";
import type { EventBus } from "../application/ports/event-bus.js";
import type {
  AuthIdentity,
  Session,
  SessionConfig
} from "./types.js";
import type { SecurityEventMap } from "./events.js";
import type { SessionStore } from "./session-store.js";
import { generateSessionId } from "./tokens.js";

// ---------------------------------------------------------------------------
// Session Manager
// ---------------------------------------------------------------------------

export class SessionManager {
  private readonly store: SessionStore;
  private readonly config: SessionConfig;
  private readonly eventBus: EventBus<SecurityEventMap> | undefined;

  public constructor(
    config: SessionConfig,
    store: SessionStore,
    eventBus?: EventBus<SecurityEventMap>
  ) {
    this.config = config;
    this.store = store;
    this.eventBus = eventBus;
  }

  /**
   * Create a new session for an authenticated identity.
   */
  public async createSession(
    identity: AuthIdentity,
    mfaVerified: boolean
  ): Promise<Session> {
    // Enforce max sessions per user
    const existingSessions = await this.store.getByIdentityId(identity.id);
    if (existingSessions.length >= this.config.maxSessionsPerUser) {
      // Remove oldest session
      const oldest = [...existingSessions].sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      )[0];
      if (oldest !== undefined) {
        await this.store.delete(oldest.id);
      }
    }

    const now = new Date();
    const session: Session = {
      id: generateSessionId(),
      identityId: identity.id,
      ...(identity.tenantId !== undefined ? { tenantId: identity.tenantId } : {}),
      ...(identity.workspaceId !== undefined ? { workspaceId: identity.workspaceId } : {}),
      roles: [...identity.roles],
      createdAt: now.toISOString(),
      expiresAt: new Date(now.getTime() + this.config.absoluteTimeoutMs).toISOString(),
      lastAccessedAt: now.toISOString(),
      metadata: { ...identity.metadata },
      mfaVerified
    };

    await this.store.create(session);
    await this.publishSessionCreated(session);

    return session;
  }

  /**
   * Get a session by ID and refresh its last accessed time.
   */
  public async getSession(sessionId: string): Promise<Session | undefined> {
    const session = await this.store.getById(sessionId);
    if (session === undefined) return undefined;

    // Check if session has expired
    if (this.isExpired(session)) {
      await this.store.delete(sessionId);
      return undefined;
    }

    // Check idle timeout
    if (this.isIdle(session)) {
      await this.store.delete(sessionId);
      return undefined;
    }

    // Refresh last accessed time
    await this.store.update(sessionId, {
      lastAccessedAt: new Date().toISOString()
    });

    return session;
  }

  /**
   * Refresh a session's expiration time.
   */
  public async refreshSession(sessionId: string): Promise<Session | undefined> {
    const session = await this.store.getById(sessionId);
    if (session === undefined) return undefined;

    // Check if session has expired
    if (this.isExpired(session)) {
      await this.store.delete(sessionId);
      return undefined;
    }

    const now = new Date();
    const updated: Session = {
      ...session,
      expiresAt: new Date(now.getTime() + this.config.absoluteTimeoutMs).toISOString(),
      lastAccessedAt: now.toISOString()
    };

    await this.store.update(sessionId, {
      expiresAt: updated.expiresAt,
      lastAccessedAt: updated.lastAccessedAt
    });

    await this.publishSessionRefreshed(updated);

    return updated;
  }

  /**
   * Invalidate a specific session.
   */
  public async invalidateSession(
    sessionId: string,
    reason: string
  ): Promise<void> {
    const session = await this.store.getById(sessionId);
    if (session === undefined) return;

    await this.store.delete(sessionId);
    await this.publishSessionInvalidated(session, reason);
  }

  /**
   * Invalidate all sessions for a specific identity.
   */
  public async invalidateAllSessions(identityId: string): Promise<void> {
    const sessions = await this.store.getByIdentityId(identityId);
    await this.store.deleteByIdentityId(identityId);

    for (const session of sessions) {
      await this.publishSessionInvalidated(session, "All sessions invalidated");
    }
  }

  /**
   * Get all active sessions for an identity.
   */
  public async getActiveSessions(identityId: string): Promise<readonly Session[]> {
    const sessions = await this.store.getByIdentityId(identityId);
    return sessions.filter((s) => !this.isExpired(s) && !this.isIdle(s));
  }

  /**
   * Remove all expired sessions from the store.
   * Returns the number of sessions removed.
   */
  public async cleanup(): Promise<number> {
    return this.store.deleteExpired();
  }

  /**
   * Close the session store.
   */
  public async close(): Promise<void> {
    await this.store.close();
  }

  // -----------------------------------------------------------------------
  // Helpers
  // -----------------------------------------------------------------------

  private isExpired(session: Session): boolean {
    return new Date(session.expiresAt) < new Date();
  }

  private isIdle(session: Session): boolean {
    const lastAccessed = new Date(session.lastAccessedAt);
    const idleTimeout = this.config.sessionTimeoutMs;
    return Date.now() - lastAccessed.getTime() > idleTimeout;
  }

  // -----------------------------------------------------------------------
  // Event publishing
  // -----------------------------------------------------------------------

  private async publishSessionCreated(session: Session): Promise<void> {
    if (this.eventBus === undefined) return;

    await this.eventBus.publish({
      id: randomUUID(),
      name: "SessionCreated",
      occurredAt: new Date(),
      payload: {
        sessionId: session.id,
        identityId: session.identityId,
        ...(session.tenantId !== undefined ? { tenantId: session.tenantId } : {}),
        mfaVerified: session.mfaVerified,
        timestamp: new Date().toISOString()
      }
    } as SecurityEventMap["SessionCreated"]);
  }

  private async publishSessionRefreshed(session: Session): Promise<void> {
    if (this.eventBus === undefined) return;

    await this.eventBus.publish({
      id: randomUUID(),
      name: "SessionRefreshed",
      occurredAt: new Date(),
      payload: {
        sessionId: session.id,
        identityId: session.identityId,
        timestamp: new Date().toISOString()
      }
    } as SecurityEventMap["SessionRefreshed"]);
  }

  private async publishSessionInvalidated(
    session: Session,
    reason: string
  ): Promise<void> {
    if (this.eventBus === undefined) return;

    await this.eventBus.publish({
      id: randomUUID(),
      name: "SessionInvalidated",
      occurredAt: new Date(),
      payload: {
        sessionId: session.id,
        identityId: session.identityId,
        reason,
        timestamp: new Date().toISOString()
      }
    } as SecurityEventMap["SessionInvalidated"]);
  }
}
