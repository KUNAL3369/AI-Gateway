/**
 * Session Store — pluggable storage interface for session data.
 * Provides InMemory implementation with optional SQLite and Redis adapters.
 */

import type { Session } from "./types.js";

// ---------------------------------------------------------------------------
// Session Store interface
// ---------------------------------------------------------------------------

export interface SessionStore {
  create(session: Session): Promise<void>;
  getById(sessionId: string): Promise<Session | undefined>;
  getByIdentityId(identityId: string): Promise<readonly Session[]>;
  update(
    sessionId: string,
    updates: Partial<Pick<Session, "expiresAt" | "lastAccessedAt">>
  ): Promise<void>;
  delete(sessionId: string): Promise<void>;
  deleteByIdentityId(identityId: string): Promise<void>;
  deleteExpired(): Promise<number>;
  close(): Promise<void>;
}

// ---------------------------------------------------------------------------
// In-Memory Session Store
// ---------------------------------------------------------------------------

export class InMemorySessionStore implements SessionStore {
  private readonly sessions = new Map<string, Session>();

  public async create(session: Session): Promise<void> {
    this.sessions.set(session.id, session);
  }

  public async getById(sessionId: string): Promise<Session | undefined> {
    return this.sessions.get(sessionId);
  }

  public async getByIdentityId(identityId: string): Promise<readonly Session[]> {
    const sessions: Session[] = [];
    for (const session of this.sessions.values()) {
      if (session.identityId === identityId) {
        sessions.push(session);
      }
    }
    return sessions;
  }

  public async update(
    sessionId: string,
    updates: Partial<Pick<Session, "expiresAt" | "lastAccessedAt">>
  ): Promise<void> {
    const existing = this.sessions.get(sessionId);
    if (existing === undefined) return;

    // Immutability: create new session object with updates
    const updated: Session = {
      ...existing,
      ...(updates.expiresAt !== undefined ? { expiresAt: updates.expiresAt } : {}),
      ...(updates.lastAccessedAt !== undefined ? { lastAccessedAt: updates.lastAccessedAt } : {})
    };
    this.sessions.set(sessionId, updated);
  }

  public async delete(sessionId: string): Promise<void> {
    this.sessions.delete(sessionId);
  }

  public async deleteByIdentityId(identityId: string): Promise<void> {
    const toDelete: string[] = [];
    for (const [id, session] of this.sessions.entries()) {
      if (session.identityId === identityId) {
        toDelete.push(id);
      }
    }
    for (const id of toDelete) {
      this.sessions.delete(id);
    }
  }

  public async deleteExpired(): Promise<number> {
    const now = new Date();
    const toDelete: string[] = [];

    for (const [id, session] of this.sessions.entries()) {
      if (new Date(session.expiresAt) < now) {
        toDelete.push(id);
      }
    }

    for (const id of toDelete) {
      this.sessions.delete(id);
    }

    return toDelete.length;
  }

  public async close(): Promise<void> {
    this.sessions.clear();
  }
}
