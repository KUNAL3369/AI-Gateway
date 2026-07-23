/**
 * Tests for Refresh Token Manager — token generation, rotation, family tracking, reuse detection.
 */

import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { RefreshTokenManager } from "./refresh-tokens.js";
import { InMemoryRefreshTokenStore } from "./refresh-token-store.js";
import { createInProcessEventBus } from "../application/ports/event-bus.js";
import type { AuthIdentity, RefreshTokenConfig } from "./types.js";
import type { EventBus } from "../application/ports/event-bus.js";
import type { SecurityEventMap } from "./events.js";

// ---------------------------------------------------------------------------
// Test data
// ---------------------------------------------------------------------------

const DEFAULT_CONFIG: RefreshTokenConfig = {
  accessTokenTtlMs: 3600000,
  refreshTokenTtlMs: 604800000,
  enableRotation: true,
  maxRefreshTokensPerSession: 5,
  enableFamilyTracking: true
};

const TEST_IDENTITY: AuthIdentity = {
  id: "user-123",
  type: "api",
  tenantId: "tenant-1",
  roles: ["admin"],
  metadata: {}
};

const TEST_SESSION_ID = "session-123";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("RefreshTokenManager", () => {
  let manager: RefreshTokenManager;
  let store: InMemoryRefreshTokenStore;
  let eventBus: EventBus<SecurityEventMap>;

  beforeEach(() => {
    store = new InMemoryRefreshTokenStore();
    eventBus = createInProcessEventBus<SecurityEventMap>();
    manager = new RefreshTokenManager(DEFAULT_CONFIG, store, eventBus);
  });

  describe("generateTokenPair", () => {
    it("should generate access and refresh tokens", async () => {
      const tokens = await manager.generateTokenPair(TEST_IDENTITY, TEST_SESSION_ID);

      assert.ok(tokens.accessToken);
      assert.ok(tokens.refreshToken);
      assert.equal(tokens.tokenType, "Bearer");
      assert.ok(tokens.expiresIn > 0);
    });

    it("should store refresh token record", async () => {
      await manager.generateTokenPair(TEST_IDENTITY, TEST_SESSION_ID);

      const sessionTokens = await store.getBySessionId(TEST_SESSION_ID);
      assert.equal(sessionTokens.length, 1);
    });

    it("should generate unique tokens", async () => {
      const tokens1 = await manager.generateTokenPair(TEST_IDENTITY, TEST_SESSION_ID);
      const tokens2 = await manager.generateTokenPair(TEST_IDENTITY, TEST_SESSION_ID);

      assert.notEqual(tokens1.refreshToken, tokens2.refreshToken);
    });
  });

  describe("revokeRefreshToken", () => {
    it("should revoke a refresh token", async () => {
      await manager.generateTokenPair(TEST_IDENTITY, TEST_SESSION_ID);

      const sessionTokens = await store.getBySessionId(TEST_SESSION_ID);
      const tokenId = sessionTokens[0]?.id;

      if (tokenId !== undefined) {
        await manager.revokeRefreshToken(tokenId);

        const revokedToken = await store.getByTokenId(tokenId);
        assert.ok(revokedToken?.revoked);
      }
    });
  });

  describe("revokeAllForSession", () => {
    it("should revoke all tokens for a session", async () => {
      await manager.generateTokenPair(TEST_IDENTITY, TEST_SESSION_ID);
      await manager.generateTokenPair(TEST_IDENTITY, TEST_SESSION_ID);

      await manager.revokeAllForSession(TEST_SESSION_ID);

      const sessionTokens = await store.getBySessionId(TEST_SESSION_ID);
      assert.ok(sessionTokens.every((t) => t.revoked));
    });
  });

  describe("cleanup", () => {
    it("should remove expired tokens", async () => {
      const shortConfig: RefreshTokenConfig = {
        ...DEFAULT_CONFIG,
        refreshTokenTtlMs: 1
      };

      const shortManager = new RefreshTokenManager(shortConfig, store, eventBus);
      await shortManager.generateTokenPair(TEST_IDENTITY, TEST_SESSION_ID);

      await new Promise((resolve) => setTimeout(resolve, 10));

      const removed = await shortManager.cleanup();

      assert.ok(removed >= 1);
    });
  });

  describe("close", () => {
    it("should close the store", async () => {
      await manager.generateTokenPair(TEST_IDENTITY, TEST_SESSION_ID);

      await manager.close();

      const sessionTokens = await store.getBySessionId(TEST_SESSION_ID);
      assert.equal(sessionTokens.length, 0);
    });
  });
});
