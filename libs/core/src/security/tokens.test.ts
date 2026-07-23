/**
 * Tests for Token Utilities — secure token creation and hashing.
 */

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  generateRefreshToken,
  generateSessionId,
  generateChallengeId,
  generateId,
  hashToken,
  validateTokenHash,
  generateBackupCodes
} from "./tokens.js";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("Token Utilities", () => {
  describe("generateRefreshToken", () => {
    it("should generate a 64-character hex string", () => {
      const token = generateRefreshToken();

      assert.equal(token.length, 64);
      assert.match(token, /^[0-9a-f]{64}$/);
    });

    it("should generate unique tokens", () => {
      const token1 = generateRefreshToken();
      const token2 = generateRefreshToken();

      assert.notEqual(token1, token2);
    });
  });

  describe("generateSessionId", () => {
    it("should generate a 48-character hex string", () => {
      const sessionId = generateSessionId();

      assert.equal(sessionId.length, 48);
      assert.match(sessionId, /^[0-9a-f]{48}$/);
    });

    it("should generate unique session IDs", () => {
      const id1 = generateSessionId();
      const id2 = generateSessionId();

      assert.notEqual(id1, id2);
    });
  });

  describe("generateChallengeId", () => {
    it("should generate a 32-character hex string", () => {
      const challengeId = generateChallengeId();

      assert.equal(challengeId.length, 32);
      assert.match(challengeId, /^[0-9a-f]{32}$/);
    });
  });

  describe("generateId", () => {
    it("should generate a UUID-like string", () => {
      const id = generateId();

      assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
    });

    it("should generate unique IDs", () => {
      const id1 = generateId();
      const id2 = generateId();

      assert.notEqual(id1, id2);
    });
  });

  describe("hashToken", () => {
    it("should generate a SHA-256 hash", () => {
      const token = "test-token-123";
      const hash = hashToken(token);

      assert.equal(hash.length, 64);
      assert.match(hash, /^[0-9a-f]{64}$/);
    });

    it("should generate consistent hashes", () => {
      const token = "test-token-123";
      const hash1 = hashToken(token);
      const hash2 = hashToken(token);

      assert.equal(hash1, hash2);
    });

    it("should generate different hashes for different tokens", () => {
      const hash1 = hashToken("token-1");
      const hash2 = hashToken("token-2");

      assert.notEqual(hash1, hash2);
    });
  });

  describe("validateTokenHash", () => {
    it("should return true for matching token and hash", () => {
      const token = "test-token-123";
      const hash = hashToken(token);

      const isValid = validateTokenHash(token, hash);

      assert.ok(isValid);
    });

    it("should return false for non-matching token and hash", () => {
      const token = "test-token-123";
      const wrongToken = "wrong-token-456";
      const hash = hashToken(token);

      const isValid = validateTokenHash(wrongToken, hash);

      assert.equal(isValid, false);
    });
  });

  describe("generateBackupCodes", () => {
    it("should generate specified number of codes", () => {
      const codes = generateBackupCodes(5);

      assert.equal(codes.length, 5);
    });

    it("should generate 8-character codes", () => {
      const codes = generateBackupCodes(10);

      for (const code of codes) {
        assert.equal(code.length, 8);
      }
    });

    it("should generate uppercase alphanumeric codes", () => {
      const codes = generateBackupCodes(10);

      for (const code of codes) {
        assert.match(code, /^[A-Z2-9]+$/);
      }
    });

    it("should generate unique codes", () => {
      const codes = generateBackupCodes(20);
      const uniqueCodes = new Set(codes);

      assert.equal(uniqueCodes.size, 20);
    });

    it("should return frozen array", () => {
      const codes = generateBackupCodes(5);

      assert.ok(Object.isFrozen(codes));
    });
  });
});
