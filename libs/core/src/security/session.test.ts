/**
 * Tests for Session Manager — create, refresh, invalidate, cleanup expired.
 */

import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { SessionManager } from "./session.js";
import { InMemorySessionStore } from "./session-store.js";
import { createInProcessEventBus } from "../application/ports/event-bus.js";
import type { AuthIdentity, SessionConfig } from "./types.js";
import type { EventBus } from "../application/ports/event-bus.js";
import type { SecurityEventMap } from "./events.js";

// ---------------------------------------------------------------------------
// Test data
// ---------------------------------------------------------------------------

const DEFAULT_CONFIG: SessionConfig = {
  maxSessionsPerUser: 5,
  sessionTimeoutMs: 1800000,
  absoluteTimeoutMs: 86400000,
  requireMfa: false
};

const TEST_IDENTITY: AuthIdentity = {
  id: "user-123",
  type: "api",
  tenantId: "tenant-1",
  workspaceId: "workspace-1",
  roles: ["admin"],
  metadata: { email: "test@example.com" }
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("SessionManager", () => {
  let manager: SessionManager;
  let store: InMemorySessionStore;
  let eventBus: EventBus<SecurityEventMap>;

  beforeEach(() => {
    store = new InMemorySessionStore();
    eventBus = createInProcessEventBus<SecurityEventMap>();
    manager = new SessionManager(DEFAULT_CONFIG, store, eventBus);
  });

  describe("createSession", () => {
    it("should create a new session", async () => {
      const session = await manager.createSession(TEST_IDENTITY, true);

      assert.ok(session.id);
      assert.equal(session.identityId, TEST_IDENTITY.id);
      assert.equal(session.tenantId, TEST_IDENTITY.tenantId);
      assert.equal(session.workspaceId, TEST_IDENTITY.workspaceId);
      assert.deepEqual(session.roles, TEST_IDENTITY.roles);
      assert.equal(session.mfaVerified, true);
    });

    it("should enforce max sessions per user", async () => {
      for (let i = 0; i < DEFAULT_CONFIG.maxSessionsPerUser; i++) {
        await manager.createSession(TEST_IDENTITY, false);
      }

      await manager.createSession(TEST_IDENTITY, false);

      const sessions = await store.getByIdentityId(TEST_IDENTITY.id);
      assert.equal(sessions.length, DEFAULT_CONFIG.maxSessionsPerUser);
    });
  });

  describe("getSession", () => {
    it("should return a valid session", async () => {
      const created = await manager.createSession(TEST_IDENTITY, true);
      const retrieved = await manager.getSession(created.id);

      assert.ok(retrieved);
      assert.equal(retrieved.id, created.id);
    });

    it("should return undefined for non-existent session", async () => {
      const retrieved = await manager.getSession("nonexistent");

      assert.equal(retrieved, undefined);
    });

    it("should return undefined for expired session", async () => {
      const created = await manager.createSession(TEST_IDENTITY, true);

      await store.update(created.id, {
        expiresAt: new Date(Date.now() - 1000).toISOString()
      });

      const retrieved = await manager.getSession(created.id);

      assert.equal(retrieved, undefined);
    });
  });

  describe("refreshSession", () => {
    it("should refresh session expiration", async () => {
      const created = await manager.createSession(TEST_IDENTITY, true);

      // Small delay to ensure different timestamp
      await new Promise((r) => setTimeout(r, 5));

      const refreshed = await manager.refreshSession(created.id);

      assert.ok(refreshed);
      assert.ok(new Date(refreshed.expiresAt).getTime() > new Date(created.expiresAt).getTime());
    });
  });

  describe("invalidateSession", () => {
    it("should invalidate a session", async () => {
      const created = await manager.createSession(TEST_IDENTITY, true);
      await manager.invalidateSession(created.id, "User logout");

      const retrieved = await manager.getSession(created.id);
      assert.equal(retrieved, undefined);
    });
  });

  describe("invalidateAllSessions", () => {
    it("should invalidate all sessions for an identity", async () => {
      await manager.createSession(TEST_IDENTITY, true);
      await manager.createSession(TEST_IDENTITY, false);

      await manager.invalidateAllSessions(TEST_IDENTITY.id);

      const sessions = await manager.getActiveSessions(TEST_IDENTITY.id);
      assert.equal(sessions.length, 0);
    });
  });

  describe("getActiveSessions", () => {
    it("should return only active sessions", async () => {
      await manager.createSession(TEST_IDENTITY, true);
      await manager.createSession(TEST_IDENTITY, false);

      const active = await manager.getActiveSessions(TEST_IDENTITY.id);

      assert.equal(active.length, 2);
    });
  });

  describe("cleanup", () => {
    it("should remove expired sessions", async () => {
      await manager.createSession(TEST_IDENTITY, true);

      const sessions = await store.getByIdentityId(TEST_IDENTITY.id);
      if (sessions[0] !== undefined) {
        await store.update(sessions[0].id, {
          expiresAt: new Date(Date.now() - 1000).toISOString()
        });
      }

      const removed = await manager.cleanup();

      assert.ok(removed >= 1);
    });
  });
});
