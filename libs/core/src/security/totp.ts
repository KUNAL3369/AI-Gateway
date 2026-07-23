/**
 * TOTP Manager — Time-based One-Time Password implementation
 * using Node.js built-in crypto for HMAC operations.
 */

import { createHmac, randomBytes } from "node:crypto";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface TotpConfig {
  readonly issuer: string;
  readonly period: number; // seconds
  readonly digits: number;
  readonly algorithm: "sha1" | "sha256" | "sha512";
}

export interface TotpSecret {
  readonly secret: string; // Base32 encoded
  readonly qrCodeUrl?: string;
  readonly backupCodes: readonly string[];
}

// ---------------------------------------------------------------------------
// Base32 encoding/decoding
// ---------------------------------------------------------------------------

const BASE32_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Encode(buffer: Buffer): string {
  let bits = "";
  for (const byte of buffer) {
    bits += byte.toString(2).padStart(8, "0");
  }

  let result = "";
  for (let i = 0; i < bits.length; i += 5) {
    const chunk = bits.slice(i, i + 5).padEnd(5, "0");
    const index = parseInt(chunk, 2);
    result += BASE32_CHARS[index] ?? "";
  }

  return result;
}

function base32Decode(str: string): Buffer {
  let bits = "";
  for (const char of str.toUpperCase()) {
    const index = BASE32_CHARS.indexOf(char);
    if (index === -1) continue;
    bits += index.toString(2).padStart(5, "0");
  }

  const bytes: number[] = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) {
    bytes.push(parseInt(bits.slice(i, i + 8), 2));
  }

  return Buffer.from(bytes);
}

// ---------------------------------------------------------------------------
// TOTP Manager
// ---------------------------------------------------------------------------

export class TotpManager {
  private readonly config: TotpConfig;

  public constructor(config: TotpConfig) {
    this.config = {
      issuer: config.issuer,
      period: config.period ?? 30,
      digits: config.digits ?? 6,
      algorithm: config.algorithm ?? "sha1"
    };
  }

  /**
   * Generate a new TOTP secret with backup codes.
   */
  public generateSecret(backupCodeCount: number = 10): TotpSecret {
    // Generate 20 bytes (160 bits) of randomness for the secret
    const secretBuffer = randomBytes(20);
    const secret = base32Encode(secretBuffer);

    // Generate backup codes
    const backupCodes = this.generateBackupCodes(backupCodeCount);

    return {
      secret,
      backupCodes: Object.freeze(backupCodes)
    };
  }

  /**
   * Generate the current TOTP code for a given secret.
   */
  public generateCode(secret: string): string {
    const counter = this.getCurrentCounter();
    return this.generateCodeFromCounter(secret, counter);
  }

  /**
   * Verify a TOTP code with optional time window tolerance.
   * Returns true if the code is valid within the window.
   */
  public verifyCode(
    secret: string,
    code: string,
    window: number = 1
  ): boolean {
    const currentCounter = this.getCurrentCounter();

    // Check current and adjacent time steps
    for (let i = -window; i <= window; i++) {
      const counter = currentCounter + i;
      const expectedCode = this.generateCodeFromCounter(secret, counter);

      if (this.constantTimeCompare(code, expectedCode)) {
        return true;
      }
    }

    return false;
  }

  /**
   * Generate otpauth:// URI for QR code generation.
   */
  public generateQrCodeUri(
    secret: string,
    accountName: string
  ): string {
    const params = new URLSearchParams({
      secret,
      issuer: this.config.issuer,
      algorithm: this.config.algorithm.toUpperCase(),
      digits: String(this.config.digits),
      period: String(this.config.period)
    });

    return `otpauth://totp/${encodeURIComponent(this.config.issuer)}:${encodeURIComponent(accountName)}?${params.toString()}`;
  }

  /**
   * Generate one-time backup codes.
   */
  public generateBackupCodes(count: number): readonly string[] {
    const codes: string[] = [];
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // Removed confusing chars

    for (let i = 0; i < count; i++) {
      const bytes = randomBytes(5);
      let code = "";
      for (let j = 0; j < 8; j++) {
        const byteIndex = Math.floor(j * 5 / 8);
        const bitOffset = (j * 5) % 8;
        const index = ((bytes[byteIndex] ?? 0) >> bitOffset) & 31;
        code += alphabet[index % alphabet.length];
      }
      codes.push(code);
    }

    return Object.freeze(codes);
  }

  /**
   * Verify and consume a backup code.
   * Returns the remaining valid backup codes.
   */
  public verifyBackupCode(
    backupCodes: readonly string[],
    code: string
  ): { valid: boolean; remaining: readonly string[] } {
    const upperCode = code.toUpperCase();
    const index = backupCodes.findIndex(
      (c) => this.constantTimeCompare(c, upperCode)
    );

    if (index === -1) {
      return { valid: false, remaining: backupCodes };
    }

    // Remove the used code (immutability)
    const remaining = [
      ...backupCodes.slice(0, index),
      ...backupCodes.slice(index + 1)
    ];

    return { valid: true, remaining: Object.freeze(remaining) };
  }

  // -----------------------------------------------------------------------
  // Private helpers
  // -----------------------------------------------------------------------

  private getCurrentCounter(): number {
    return Math.floor(Date.now() / 1000 / this.config.period);
  }

  private generateCodeFromCounter(secret: string, counter: number): string {
    const counterBuffer = Buffer.alloc(8);
    counterBuffer.writeBigInt64BE(BigInt(counter));

    const secretBuffer = base32Decode(secret);

    // Create HMAC
    const algorithm = this.config.algorithm === "sha256" ? "sha256"
      : this.config.algorithm === "sha512" ? "sha512"
      : "sha1";

    const hmac = createHmac(algorithm, secretBuffer);
    hmac.update(counterBuffer);
    const hash = hmac.digest();

    // Dynamic truncation
    const offset = (hash[hash.length - 1] ?? 0) & 0x0f;
    const binary =
      ((hash[offset] ?? 0) & 0x7f) << 24 |
      ((hash[offset + 1] ?? 0) & 0xff) << 16 |
      ((hash[offset + 2] ?? 0) & 0xff) << 8 |
      ((hash[offset + 3] ?? 0) & 0xff);

    const otp = binary % Math.pow(10, this.config.digits);
    return otp.toString().padStart(this.config.digits, "0");
  }

  private constantTimeCompare(a: string, b: string): boolean {
    if (a.length !== b.length) return false;

    let result = 0;
    for (let i = 0; i < a.length; i++) {
      result |= (a.charCodeAt(i) ?? 0) ^ (b.charCodeAt(i) ?? 0);
    }

    return result === 0;
  }
}
