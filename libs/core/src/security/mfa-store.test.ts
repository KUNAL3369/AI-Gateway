/**
 * Tests for MFA Store — InMemory implementation.
 */

import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { InMemoryMfaStore } from "./mfa-store.js";
import type { MfaRecord } from "./mfa-store.js";

// ---------------------------------------------------------------------------
// Test data
// ---------------------------------------------------------------------------

const createTestRecord = (overrides?: Partial<MfaRecord>): MfaRecord => ({
  identityId: "user-123",
  totpSecret: "JBSWY3DPEHPK3PXP",
  backupCodes: ["CODE1234", "CODE5678"],
  methods: ["totp"],
  verified: false,
  ...overrides
});

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("InMemoryMfaStore", () => {
  let store: InMemoryMfaStore;

  beforeEach(() => {
    store = new InMemoryMfaStore();
  });

  describe("upsert", () => {
    it("should store an MFA record", async () => {
      const record = createTestRecord();

      await store.upsert(record);

      const retrieved = await store.getByIdentityId(record.identityId);
      assert.ok(retrieved);
      assert.equal(retrieved.identityId, record.identityId);
    });

    it("should update existing record", async () => {
      const record = createTestRecord();
      await store.upsert(record);

      const updated = createTestRecord({ verified: true });
      await store.upsert(updated);

      const retrieved = await store.getByIdentityId(record.identityId);
      assert.ok(retrieved?.verified);
    });
  });

  describe("getByIdentityId", () => {
    it("should return undefined for non-existent identity", async () => {
      const retrieved = await store.getByIdentityId("nonexistent");

      assert.equal(retrieved, undefined);
    });

    it("should return the correct record", async () => {
      const record = createTestRecord({ identityId: "user-456" });
      await store.upsert(record);

      const retrieved = await store.getByIdentityId("user-456");

      assert.ok(retrieved);
      assert.equal(retrieved.identityId, "user-456");
    });
  });

  describe("delete", () => {
    it("should remove an MFA record", async () => {
      const record = createTestRecord();
      await store.upsert(record);

      await store.delete(record.identityId);

      const retrieved = await store.getByIdentityId(record.identityId);
      assert.equal(retrieved, undefined);
    });

    it("should not throw for non-existent identity", async () => {
      // Should not throw
      await store.delete("nonexistent");
    });
  });

  describe("close", () => {
    it("should clear all records", async () => {
      const record = createTestRecord();
      await store.upsert(record);

      await store.close();

      const retrieved = await store.getByIdentityId(record.identityId);
      assert.equal(retrieved, undefined);
    });
  });
});
