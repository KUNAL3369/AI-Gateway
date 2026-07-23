/**
 * Tests for Session Store — InMemory implementation.
 */

import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { InMemorySessionStore } from "./session-store.js";
import type { Session } from "./types.js";

// ---------------------------------------------------------------------------
// Test data
// ---------------------------------------------------------------------------

const createTestSession = (overrides?: Partial<Session>): Session => ({
  id: "session-123",
  identityId: "user-123",
  tenantId: "tenant-1",
  workspaceId: "workspace-1",
  roles: ["admin"],
  createdAt: new Date().toISOString(),
  expiresAt: new Date(Date.now() + 86400000).toISOString(),
  lastAccessedAt: new Date().toISOString(),
  metadata: {},
  mfaVerified: true,
  ...overrides
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("InMemorySessionStore", () => {
  let store: InMemorySessionStore;

  beforeEach(() => {
    store = new InMemorySessionStore();
  });

  describe("create", () => {
    it("should store a session", async () => {
      const session = createTestSession();

      await store.create(session);

      const retrieved = await store.getById(session.id);
      assert.ok(retrieved);
      assert.equal(retrieved.id, session.id);
    });
  });

  describe("getById", () => {
    it("should return undefined for non-existent session", async () => {
      const retrieved = await store.getById("nonexistent");

      assert.equal(retrieved, undefined);
    });

    it("should return the correct session", async () => {
      const session = createTestSession({ id: "session-1" });
      await store.create(session);

      const retrieved = await store.getById("session-1");

      assert.ok(retrieved);
      assert.equal(retrieved.id, "session-1");
    });
  });

  describe("getByIdentityId", () => {
    it("should return all sessions for an identity", async () => {
      const session1 = createTestSession({
        id: "session-1",
        identityId: "user-123"
      });
      const session2 = createTestSession({
        id: "session-2",
        identityId: "user-123"
      });
      const session3 = createTestSession({
        id: "session-3",
        identityId: "user-456"
      });

      await store.create(session1);
      await store.create(session2);
      await store.create(session3);

      const sessions = await store.getByIdentityId("user-123");

      assert.equal(sessions.length, 2);
    });

    it("should return empty array for identity with no sessions", async () => {
      const sessions = await store.getByIdentityId("nonexistent");

      assert.equal(sessions.length, 0);
    });
  });

  describe("update", () => {
    it("should update session fields", async () => {
      const session = createTestSession();
      await store.create(session);

      const newExpiry = new Date(Date.now() + 172800000).toISOString();
      await store.update(session.id, { expiresAt: newExpiry });

      const updated = await store.getById(session.id);

      assert.ok(updated);
      assert.equal(updated.expiresAt, newExpiry);
    });

    it("should not update non-existent session", async () => {
      // Should not throw
      await store.update("nonexistent", {
        expiresAt: new Date().toISOString()
      });
    });
  });

  describe("delete", () => {
    it("should remove a session", async () => {
      const session = createTestSession();
      await store.create(session);

      await store.delete(session.id);

      const retrieved = await store.getById(session.id);
      assert.equal(retrieved, undefined);
    });
  });

  describe("deleteByIdentityId", () => {
    it("should remove all sessions for an identity", async () => {
      const session1 = createTestSession({
        id: "session-1",
        identityId: "user-123"
      });
      const session2 = createTestSession({
        id: "session-2",
        identityId: "user-123"
      });

      await store.create(session1);
      await store.create(session2);

      await store.deleteByIdentityId("user-123");

      const sessions = await store.getByIdentityId("user-123");
      assert.equal(sessions.length, 0);
    });
  });

  describe("deleteExpired", () => {
    it("should remove expired sessions", async () => {
      const expiredSession = createTestSession({
        id: "expired",
        expiresAt: new Date(Date.now() - 1000).toISOString()
      });
      const validSession = createTestSession({
        id: "valid",
        expiresAt: new Date(Date.now() + 86400000).toISOString()
      });

      await store.create(expiredSession);
      await store.create(validSession);

      const removed = await store.deleteExpired();

      assert.ok(removed >= 1);

      const retrieved = await store.getById("expired");
      assert.equal(retrieved, undefined);

      const validRetrieved = await store.getById("valid");
      assert.ok(validRetrieved);
    });
  });

  describe("close", () => {
    it("should clear all sessions", async () => {
      const session = createTestSession();
      await store.create(session);

      await store.close();

      const retrieved = await store.getById(session.id);
      assert.equal(retrieved, undefined);
    });
  });
});
