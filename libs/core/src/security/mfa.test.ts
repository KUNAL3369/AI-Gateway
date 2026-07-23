/**
 * Tests for MFA Manager — TOTP setup, verification, backup codes, status tracking.
 */

import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { MfaManager } from "./mfa.js";
import { InMemoryMfaStore } from "./mfa-store.js";
import { createInProcessEventBus } from "../application/ports/event-bus.js";
import type { MfaConfig, AuthIdentity } from "./types.js";
import type { EventBus } from "../application/ports/event-bus.js";
import type { SecurityEventMap } from "./events.js";

// ---------------------------------------------------------------------------
// Test data
// ---------------------------------------------------------------------------

const DEFAULT_CONFIG: MfaConfig = {
  enabled: true,
  requiredForRoles: ["admin", "developer"],
  allowedMethods: ["totp", "backup_codes"],
  totpIssuer: "TestApp",
  totpPeriodSeconds: 30,
  totpDigits: 6,
  backupCodeCount: 10
};

const TEST_IDENTITY: AuthIdentity = {
  id: "user-123",
  type: "api",
  roles: ["admin"],
  metadata: {}
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("MfaManager", () => {
  let manager: MfaManager;
  let store: InMemoryMfaStore;
  let eventBus: EventBus<SecurityEventMap>;

  beforeEach(() => {
    store = new InMemoryMfaStore();
    eventBus = createInProcessEventBus<SecurityEventMap>();
    manager = new MfaManager(DEFAULT_CONFIG, store, eventBus);
  });

  describe("setupTotp", () => {
    it("should generate TOTP secret and backup codes", async () => {
      const result = await manager.setupTotp(TEST_IDENTITY.id);

      assert.ok(result.secret);
      assert.ok(result.backupCodes.length > 0);
      assert.equal(result.backupCodes.length, 10);
    });

    it("should store MFA record", async () => {
      await manager.setupTotp(TEST_IDENTITY.id);

      const status = await manager.getMfaStatus(TEST_IDENTITY.id);
      assert.ok(status.methods.includes("totp"));
      assert.equal(status.verified, false);
    });
  });

  describe("verifyTotp", () => {
    it("should verify a valid TOTP code", async () => {
      const secret = await manager.setupTotp(TEST_IDENTITY.id);
      const totpManager = manager.getTotpManager();
      const code = totpManager.generateCode(secret.secret);

      const result = await manager.verifyTotp(TEST_IDENTITY.id, code);

      assert.ok(result);
    });

    it("should mark MFA as verified after successful verification", async () => {
      const secret = await manager.setupTotp(TEST_IDENTITY.id);
      const totpManager = manager.getTotpManager();
      const code = totpManager.generateCode(secret.secret);

      await manager.verifyTotp(TEST_IDENTITY.id, code);

      const status = await manager.getMfaStatus(TEST_IDENTITY.id);
      assert.equal(status.verified, true);
      assert.ok(status.lastVerifiedAt);
    });

    it("should reject an invalid TOTP code", async () => {
      await manager.setupTotp(TEST_IDENTITY.id);

      const result = await manager.verifyTotp(TEST_IDENTITY.id, "000000");

      assert.equal(result, false);
    });

    it("should fail when TOTP not configured", async () => {
      const result = await manager.verifyTotp("nonexistent", "123456");

      assert.equal(result, false);
    });
  });

  describe("verifyBackupCode", () => {
    it("should verify a valid backup code", async () => {
      const secret = await manager.setupTotp(TEST_IDENTITY.id);
      const firstCode = secret.backupCodes[0] ?? "";

      const result = await manager.verifyBackupCode(TEST_IDENTITY.id, firstCode);

      assert.ok(result);
    });

    it("should consume backup code after use", async () => {
      const secret = await manager.setupTotp(TEST_IDENTITY.id);
      const firstCode = secret.backupCodes[0] ?? "";

      await manager.verifyBackupCode(TEST_IDENTITY.id, firstCode);

      const status = await manager.getMfaStatus(TEST_IDENTITY.id);
      assert.equal(status.backupCodesRemaining, 9);
    });

    it("should reject an invalid backup code", async () => {
      await manager.setupTotp(TEST_IDENTITY.id);

      const result = await manager.verifyBackupCode(TEST_IDENTITY.id, "INVALID1");

      assert.equal(result, false);
    });
  });

  describe("getMfaStatus", () => {
    it("should return empty status when no MFA configured", async () => {
      const status = await manager.getMfaStatus("nonexistent");

      assert.equal(status.identityId, "nonexistent");
      assert.deepEqual(status.methods, []);
      assert.equal(status.verified, false);
    });

    it("should return correct status after setup", async () => {
      await manager.setupTotp(TEST_IDENTITY.id);

      const status = await manager.getMfaStatus(TEST_IDENTITY.id);

      assert.equal(status.identityId, TEST_IDENTITY.id);
      assert.ok(status.methods.includes("totp"));
      assert.equal(status.backupCodesRemaining, 10);
    });
  });

  describe("disableMfa", () => {
    it("should disable MFA with valid confirmation code", async () => {
      const secret = await manager.setupTotp(TEST_IDENTITY.id);
      const totpManager = manager.getTotpManager();
      const code = totpManager.generateCode(secret.secret);

      const result = await manager.disableMfa(TEST_IDENTITY.id, code);

      assert.ok(result);

      const status = await manager.getMfaStatus(TEST_IDENTITY.id);
      assert.deepEqual(status.methods, []);
    });

    it("should reject invalid confirmation code", async () => {
      await manager.setupTotp(TEST_IDENTITY.id);

      const result = await manager.disableMfa(TEST_IDENTITY.id, "000000");

      assert.equal(result, false);
    });
  });

  describe("isMfaRequired", () => {
    it("should return true for required roles", () => {
      const identity: AuthIdentity = {
        id: "user-456",
        type: "api",
        roles: ["admin"],
        metadata: {}
      };

      assert.ok(manager.isMfaRequired(identity));
    });

    it("should return false for non-required roles", () => {
      const identity: AuthIdentity = {
        id: "user-789",
        type: "api",
        roles: ["viewer"],
        metadata: {}
      };

      assert.equal(manager.isMfaRequired(identity), false);
    });

    it("should return false when MFA disabled", () => {
      const disabledManager = new MfaManager(
        { ...DEFAULT_CONFIG, enabled: false },
        store,
        eventBus
      );

      const identity: AuthIdentity = {
        id: "user-789",
        type: "api",
        roles: ["admin"],
        metadata: {}
      };

      assert.equal(disabledManager.isMfaRequired(identity), false);
    });
  });

  describe("getTotpManager", () => {
    it("should return TOTP manager instance", () => {
      const totpManager = manager.getTotpManager();

      assert.ok(totpManager);
      assert.ok(typeof totpManager.generateSecret === "function");
    });
  });
});
