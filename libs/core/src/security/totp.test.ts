/**
 * Tests for TOTP Manager — code generation, verification with window tolerance.
 */

import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { TotpManager } from "./totp.js";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("TotpManager", () => {
  let manager: TotpManager;

  beforeEach(() => {
    manager = new TotpManager({
      issuer: "TestApp",
      period: 30,
      digits: 6,
      algorithm: "sha1"
    });
  });

  describe("generateSecret", () => {
    it("should generate a valid Base32 secret", () => {
      const result = manager.generateSecret();

      assert.ok(result.secret);
      assert.ok(result.secret.length > 0);
      // Base32 only contains A-Z and 2-7
      assert.match(result.secret, /^[A-Z2-7]+$/);
    });

    it("should generate backup codes", () => {
      const result = manager.generateSecret(8);

      assert.equal(result.backupCodes.length, 8);
      for (const code of result.backupCodes) {
        assert.equal(code.length, 8);
        // Backup codes only contain uppercase letters and digits (no confusing chars)
        assert.match(code, /^[A-Z2-9]+$/);
      }
    });

    it("should generate unique secrets", () => {
      const result1 = manager.generateSecret();
      const result2 = manager.generateSecret();

      assert.notEqual(result1.secret, result2.secret);
    });
  });

  describe("generateCode", () => {
    it("should generate a 6-digit code", () => {
      const secret = manager.generateSecret().secret;
      const code = manager.generateCode(secret);

      assert.equal(code.length, 6);
      assert.match(code, /^\d{6}$/);
    });
  });

  describe("verifyCode", () => {
    it("should verify a valid code", () => {
      const secret = manager.generateSecret().secret;
      const code = manager.generateCode(secret);

      const isValid = manager.verifyCode(secret, code);
      assert.ok(isValid);
    });

    it("should reject an invalid code", () => {
      const secret = manager.generateSecret().secret;

      const isValid = manager.verifyCode(secret, "000000");
      assert.ok(!isValid);
    });

    it("should verify code with time window tolerance", () => {
      const secret = manager.generateSecret().secret;
      const code = manager.generateCode(secret);

      // Code should be valid within window
      const isValid = manager.verifyCode(secret, code, 2);
      assert.ok(isValid);
    });
  });

  describe("generateQrCodeUri", () => {
    it("should generate a valid otpauth URI", () => {
      const secret = manager.generateSecret().secret;
      const uri = manager.generateQrCodeUri(secret, "user@example.com");

      assert.ok(uri.startsWith("otpauth://totp/"));
      assert.ok(uri.includes("secret="));
      assert.ok(uri.includes("issuer=TestApp"));
      assert.ok(uri.includes("digits=6"));
      assert.ok(uri.includes("period=30"));
    });
  });

  describe("generateBackupCodes", () => {
    it("should generate specified number of backup codes", () => {
      const codes = manager.generateBackupCodes(5);

      assert.equal(codes.length, 5);
      for (const code of codes) {
        assert.equal(code.length, 8);
      }
    });

    it("should generate unique backup codes", () => {
      const codes = manager.generateBackupCodes(10);
      const uniqueCodes = new Set(codes);

      assert.equal(uniqueCodes.size, 10);
    });
  });

  describe("verifyBackupCode", () => {
    it("should verify a valid backup code", () => {
      const codes = manager.generateBackupCodes(5);
      const firstCode = codes[0] ?? "";

      const result = manager.verifyBackupCode(codes, firstCode);

      assert.ok(result.valid);
      assert.equal(result.remaining.length, 4);
    });

    it("should reject an invalid backup code", () => {
      const codes = manager.generateBackupCodes(5);

      const result = manager.verifyBackupCode(codes, "INVALID1");

      assert.ok(!result.valid);
      assert.equal(result.remaining.length, 5);
    });

    it("should consume backup code after use", () => {
      const codes = manager.generateBackupCodes(3);
      const firstCode = codes[0] ?? "";

      // Use the code
      const result1 = manager.verifyBackupCode(codes, firstCode);
      assert.ok(result1.valid);

      // Try to use it again
      const result2 = manager.verifyBackupCode(result1.remaining, firstCode);
      assert.ok(!result2.valid);
    });
  });

  describe("algorithm support", () => {
    it("should work with SHA256", () => {
      const sha256Manager = new TotpManager({
        issuer: "TestApp",
        period: 30,
        digits: 6,
        algorithm: "sha256"
      });

      const secret = sha256Manager.generateSecret().secret;
      const code = sha256Manager.generateCode(secret);

      assert.equal(code.length, 6);
      assert.ok(sha256Manager.verifyCode(secret, code));
    });

    it("should work with SHA512", () => {
      const sha512Manager = new TotpManager({
        issuer: "TestApp",
        period: 30,
        digits: 6,
        algorithm: "sha512"
      });

      const secret = sha512Manager.generateSecret().secret;
      const code = sha512Manager.generateCode(secret);

      assert.equal(code.length, 6);
      assert.ok(sha512Manager.verifyCode(secret, code));
    });
  });
});
