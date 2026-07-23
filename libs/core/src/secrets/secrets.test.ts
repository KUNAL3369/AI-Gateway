import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";

import { EnvSecretsProvider } from "./env-secrets-provider.js";
import type { SecretEntry } from "./types.js";

// ---------------------------------------------------------------------------
// Test helpers
// ---------------------------------------------------------------------------

const TEST_PREFIX = "__AIGW_TEST_SECRET_";

function cleanupEnv(keys: string[]): void {
  for (const key of keys) {
    // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
    delete process.env[key];
  }
}

// ---------------------------------------------------------------------------
// EnvSecretsProvider
// ---------------------------------------------------------------------------

describe("EnvSecretsProvider", () => {
  let provider: EnvSecretsProvider;
  let trackedKeys: string[];

  beforeEach(() => {
    provider = new EnvSecretsProvider();
    trackedKeys = [];
  });

  afterEach(() => {
    cleanupEnv(trackedKeys);
  });

  // -----------------------------------------------------------------
  // get / set round-trip
  // -----------------------------------------------------------------

  describe("set and get round-trip", () => {
    it("stores and retrieves a secret by key", async () => {
      const key = `${TEST_PREFIX}ROUND_TRIP`;
      trackedKeys.push(key);

      // Arrange
      const value = "super-secret-value-123";

      // Act
      const setResult = await provider.set(key, value);
      const getResult = await provider.get(key);

      // Assert
      assert.equal(setResult.ok, true);
      assert.equal(getResult.ok, true);

      if (getResult.ok && getResult.value !== undefined) {
        assert.equal(getResult.value.key, key);
        assert.equal(getResult.value.value, value);
        assert.equal(getResult.value.version, 1);
        assert.ok(getResult.value.createdAt instanceof Date);
        assert.ok(getResult.value.updatedAt instanceof Date);
      }
    });

    it("overwrites an existing secret", async () => {
      const key = `${TEST_PREFIX}OVERWRITE`;
      trackedKeys.push(key);

      // Arrange
      await provider.set(key, "first-value");

      // Act
      const setResult = await provider.set(key, "second-value");
      const getResult = await provider.get(key);

      // Assert
      assert.equal(setResult.ok, true);
      assert.equal(getResult.ok, true);

      if (getResult.ok && getResult.value !== undefined) {
        assert.equal(getResult.value.value, "second-value");
      }
    });
  });

  // -----------------------------------------------------------------
  // get for non-existent key
  // -----------------------------------------------------------------

  describe("get for non-existent key", () => {
    it("returns undefined for a key that does not exist", async () => {
      // Arrange
      const key = `${TEST_PREFIX}NONEXISTENT_${Date.now()}`;

      // Act
      const result = await provider.get(key);

      // Assert
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value, undefined);
      }
    });
  });

  // -----------------------------------------------------------------
  // list with prefix filter
  // -----------------------------------------------------------------

  describe("list with prefix filter", () => {
    it("returns only secrets matching the given prefix", async () => {
      const prefix = `${TEST_PREFIX}LIST_`;
      const key1 = `${prefix}ALPHA`;
      const key2 = `${prefix}BETA`;
      const key3 = `${TEST_PREFIX}OTHER`;
      trackedKeys.push(key1, key2, key3);

      // Arrange
      await provider.set(key1, "value-a");
      await provider.set(key2, "value-b");
      await provider.set(key3, "value-c");

      // Act
      const result = await provider.list(prefix);

      // Assert
      assert.equal(result.ok, true);
      if (result.ok) {
        const keys = result.value.map((entry: SecretEntry) => entry.key);
        assert.ok(keys.includes(key1));
        assert.ok(keys.includes(key2));
        assert.ok(!keys.includes(key3));
      }
    });

    it("returns all secrets when no prefix is provided", async () => {
      const key = `${TEST_PREFIX}LIST_ALL_${Date.now()}`;
      trackedKeys.push(key);

      // Arrange
      await provider.set(key, "value-all");

      // Act
      const result = await provider.list();

      // Assert
      assert.equal(result.ok, true);
      if (result.ok) {
        const keys = result.value.map((entry: SecretEntry) => entry.key);
        assert.ok(keys.includes(key));
      }
    });
  });

  // -----------------------------------------------------------------
  // rotate
  // -----------------------------------------------------------------

  describe("rotate", () => {
    it("bumps the version of an existing secret", async () => {
      const key = `${TEST_PREFIX}ROTATE`;
      trackedKeys.push(key);

      // Arrange
      await provider.set(key, "rotatable-value");

      // Act
      const rotateResult = await provider.rotate(key);

      // Assert
      assert.equal(rotateResult.ok, true);
      if (rotateResult.ok) {
        assert.equal(rotateResult.value.key, key);
        assert.equal(rotateResult.value.value, "rotatable-value");
        assert.equal(rotateResult.value.version, 2);
      }
    });

    it("returns error when rotating a non-existent key", async () => {
      // Arrange
      const key = `${TEST_PREFIX}ROTATE_MISSING_${Date.now()}`;

      // Act
      const result = await provider.rotate(key);

      // Assert
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.error.code, "SECRET_NOT_FOUND");
      }
    });
  });

  // -----------------------------------------------------------------
  // Error handling
  // -----------------------------------------------------------------

  describe("error handling", () => {
    it("returns error for empty key on get", async () => {
      // Act
      const result = await provider.get("");

      // Assert
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.error.code, "KEY_INVALID");
      }
    });

    it("returns error for empty key on set", async () => {
      // Act
      const result = await provider.set("", "value");

      // Assert
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.error.code, "KEY_INVALID");
      }
    });

    it("returns error for empty value on set", async () => {
      // Act
      const result = await provider.set("some-key", "");

      // Assert
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.error.code, "VALUE_INVALID");
      }
    });

    it("returns error for empty key on rotate", async () => {
      // Act
      const result = await provider.rotate("");

      // Assert
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.error.code, "KEY_INVALID");
      }
    });

    it("returns error for empty key on list", async () => {
      // Act — empty prefix is valid, but we test the key validation for set/get
      // This verifies the list with empty prefix still works (returns all)
      const result = await provider.list("");

      // Assert — empty string prefix should list all (no filtering)
      assert.equal(result.ok, true);
    });

    it("error object contains descriptive message", async () => {
      // Act
      const result = await provider.set("", "value");

      // Assert
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(typeof result.error.message, "string");
        assert.ok(result.error.message.length > 0);
      }
    });
  });

  // -----------------------------------------------------------------
  // Read model immutability
  // -----------------------------------------------------------------

  describe("read model immutability", () => {
    it("returns frozen SecretEntry objects", async () => {
      const key = `${TEST_PREFIX}FROZEN`;
      trackedKeys.push(key);

      // Arrange
      await provider.set(key, "frozen-value");

      // Act
      const result = await provider.get(key);

      // Assert
      assert.equal(result.ok, true);
      if (result.ok && result.value !== undefined) {
        assert.ok(Object.isFrozen(result.value));
      }
    });
  });
});
