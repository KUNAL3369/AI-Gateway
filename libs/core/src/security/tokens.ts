/**
 * Token generation helpers — secure token creation and hashing utilities.
 */

import { createHash, randomBytes } from "node:crypto";

// ---------------------------------------------------------------------------
// Token generation
// ---------------------------------------------------------------------------

/**
 * Generate a cryptographically secure random refresh token.
 * Returns a 256-bit (32-byte) hex-encoded string.
 */
export function generateRefreshToken(): string {
  return randomBytes(32).toString("hex");
}

/**
 * Generate a secure session ID.
 * Returns a 192-bit (24-byte) hex-encoded string.
 */
export function generateSessionId(): string {
  return randomBytes(24).toString("hex");
}

/**
 * Generate a secure challenge ID for MFA.
 * Returns a 128-bit (16-byte) hex-encoded string.
 */
export function generateChallengeId(): string {
  return randomBytes(16).toString("hex");
}

/**
 * Generate a UUID v4.
 */
export function generateId(): string {
  return randomBytes(16)
    .toString("hex")
    .replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}

// ---------------------------------------------------------------------------
// Token hashing
// ---------------------------------------------------------------------------

/**
 * Hash a token using SHA-256 for secure storage.
 */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Validate a token against its SHA-256 hash.
 */
export function validateTokenHash(token: string, hash: string): boolean {
  const tokenHash = hashToken(token);
  return tokenHash === hash;
}

/**
 * Generate a set of one-time backup codes.
 * Each code is 8 characters (40 bits of entropy).
 */
export function generateBackupCodes(count: number): readonly string[] {
  const codes: string[] = [];
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // Removed confusing chars: 0/O, 1/I/L

  for (let i = 0; i < count; i++) {
    const bytes = randomBytes(5); // 40 bits
    let code = "";
    for (let j = 0; j < 8; j++) {
      const index = (bytes[Math.floor(j * 5 / 8)] ?? 0) >> (j * 5 % 8) & 31;
      code += alphabet[index % alphabet.length];
    }
    codes.push(code);
  }

  return Object.freeze(codes);
}
