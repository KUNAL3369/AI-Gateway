/**
 * Tests for Refresh Token Store — InMemory implementation.
 */

import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { InMemoryRefreshTokenStore } from "./refresh-token-store.js";
import type { RefreshToken } from "./types.js";

// ---------------------------------------------------------------------------
// Test data
// ---------------------------------------------------------------------------

const createTestToken = (overrides?: Partial<RefreshToken>): RefreshToken => ({
  id: "token-123",
  sessionId: "session-123",
  identityId: "user-123",
  tokenHash: "hash-123",
  expiresAt: new Date(Date.now() + 86400000).toISOString(),
  createdAt: new Date().toISOString(),
  familyId: "family-123",
  revoked: false,
  ...overrides
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("InMemoryRefreshTokenStore", () => {
  let store: InMemoryRefreshTokenStore;

  beforeEach(() => {
    store = new InMemoryRefreshTokenStore();
  });

  describe("create", () => {
    it("should store a refresh token", async () => {
      const token = createTestToken();

      await store.create(token);

      const retrieved = await store.getByTokenId(token.id);
      assert.ok(retrieved);
      assert.equal(retrieved.id, token.id);
    });
  });

  describe("getByTokenId", () => {
    it("should return undefined for non-existent token", async () => {
      const retrieved = await store.getByTokenId("nonexistent");

      assert.equal(retrieved, undefined);
    });

    it("should return the correct token", async () => {
      const token = createTestToken({ id: "token-1" });
      await store.create(token);

      const retrieved = await store.getByTokenId("token-1");

      assert.ok(retrieved);
      assert.equal(retrieved.id, "token-1");
    });
  });

  describe("getBySessionId", () => {
    it("should return all tokens for a session", async () => {
      const token1 = createTestToken({
        id: "token-1",
        sessionId: "session-123"
      });
      const token2 = createTestToken({
        id: "token-2",
        sessionId: "session-123"
      });
      const token3 = createTestToken({
        id: "token-3",
        sessionId: "session-456"
      });

      await store.create(token1);
      await store.create(token2);
      await store.create(token3);

      const tokens = await store.getBySessionId("session-123");

      assert.equal(tokens.length, 2);
    });
  });

  describe("getByFamilyId", () => {
    it("should return all tokens in a family", async () => {
      const token1 = createTestToken({
        id: "token-1",
        familyId: "family-123"
      });
      const token2 = createTestToken({
        id: "token-2",
        familyId: "family-123"
      });
      const token3 = createTestToken({
        id: "token-3",
        familyId: "family-456"
      });

      await store.create(token1);
      await store.create(token2);
      await store.create(token3);

      const tokens = await store.getByFamilyId("family-123");

      assert.equal(tokens.length, 2);
    });
  });

  describe("revoke", () => {
    it("should revoke a token", async () => {
      const token = createTestToken();
      await store.create(token);

      await store.revoke(token.id);

      const revoked = await store.getByTokenId(token.id);
      assert.ok(revoked?.revoked);
    });

    it("should not throw for non-existent token", async () => {
      // Should not throw
      await store.revoke("nonexistent");
    });
  });

  describe("revokeBySessionId", () => {
    it("should revoke all tokens for a session", async () => {
      const token1 = createTestToken({
        id: "token-1",
        sessionId: "session-123"
      });
      const token2 = createTestToken({
        id: "token-2",
        sessionId: "session-123"
      });

      await store.create(token1);
      await store.create(token2);

      await store.revokeBySessionId("session-123");

      const tokens = await store.getBySessionId("session-123");
      assert.ok(tokens.every((t) => t.revoked));
    });
  });

  describe("revokeByFamilyId", () => {
    it("should revoke all tokens in a family", async () => {
      const token1 = createTestToken({
        id: "token-1",
        familyId: "family-123"
      });
      const token2 = createTestToken({
        id: "token-2",
        familyId: "family-123"
      });

      await store.create(token1);
      await store.create(token2);

      await store.revokeByFamilyId("family-123");

      const tokens = await store.getByFamilyId("family-123");
      assert.ok(tokens.every((t) => t.revoked));
    });
  });

  describe("deleteExpired", () => {
    it("should remove expired tokens", async () => {
      const expiredToken = createTestToken({
        id: "expired",
        expiresAt: new Date(Date.now() - 1000).toISOString()
      });
      const validToken = createTestToken({
        id: "valid",
        expiresAt: new Date(Date.now() + 86400000).toISOString()
      });

      await store.create(expiredToken);
      await store.create(validToken);

      const removed = await store.deleteExpired();

      assert.ok(removed >= 1);

      const retrieved = await store.getByTokenId("expired");
      assert.equal(retrieved, undefined);

      const validRetrieved = await store.getByTokenId("valid");
      assert.ok(validRetrieved);
    });
  });

  describe("close", () => {
    it("should clear all tokens", async () => {
      const token = createTestToken();
      await store.create(token);

      await store.close();

      const retrieved = await store.getByTokenId(token.id);
      assert.equal(retrieved, undefined);
    });
  });
});
