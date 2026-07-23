/**
 * MFA Manager — Multi-Factor Authentication management with TOTP support,
 * backup codes, and verification status tracking.
 */

import { randomUUID } from "node:crypto";
import type { EventBus } from "../application/ports/event-bus.js";
import type {
  AuthIdentity,
  MfaConfig,
  MfaMethod,
  MfaStatus
} from "./types.js";
import type { SecurityEventMap } from "./events.js";
import type { MfaStore, MfaRecord } from "./mfa-store.js";
import { TotpManager, type TotpSecret } from "./totp.js";

// ---------------------------------------------------------------------------
// MFA Manager
// ---------------------------------------------------------------------------

export class MfaManager {
  private readonly config: MfaConfig;
  private readonly store: MfaStore;
  private readonly totpManager: TotpManager;
  private readonly eventBus: EventBus<SecurityEventMap> | undefined;

  public constructor(
    config: MfaConfig,
    store: MfaStore,
    eventBus?: EventBus<SecurityEventMap>
  ) {
    this.config = config;
    this.store = store;
    this.totpManager = new TotpManager({
      issuer: config.totpIssuer ?? "AIGateway",
      period: config.totpPeriodSeconds ?? 30,
      digits: config.totpDigits ?? 6,
      algorithm: "sha1"
    });
    this.eventBus = eventBus;
  }

  /**
   * Set up TOTP for a user.
   * Returns the secret and backup codes for the user to store.
   */
  public async setupTotp(identityId: string): Promise<TotpSecret> {
    const backupCodeCount = this.config.backupCodeCount ?? 10;
    const secret = this.totpManager.generateSecret(backupCodeCount);

    // Create or update MFA record
    const existing = await this.store.getByIdentityId(identityId);
    const record: MfaRecord = {
      identityId,
      totpSecret: secret.secret,
      backupCodes: secret.backupCodes,
      methods: ["totp"],
      verified: false,
      ...(existing?.lastVerifiedAt !== undefined ? { lastVerifiedAt: existing.lastVerifiedAt } : {})
    };

    await this.store.upsert(record);

    // Publish setup event
    await this.publishMfaSetup(identityId, "totp");

    return secret;
  }

  /**
   * Verify a TOTP code for a user.
   * On successful verification, marks MFA as verified.
   */
  public async verifyTotp(
    identityId: string,
    code: string
  ): Promise<boolean> {
    const record = await this.store.getByIdentityId(identityId);
    if (record?.totpSecret === undefined) {
      await this.publishMfaFailed(identityId, "totp", "TOTP not configured");
      return false;
    }

    const isValid = this.totpManager.verifyCode(record.totpSecret, code);

    if (isValid) {
      // Update record with verification status
      const updated: MfaRecord = {
        ...record,
        verified: true,
        lastVerifiedAt: new Date().toISOString()
      };
      await this.store.upsert(updated);

      await this.publishMfaVerified(identityId, "totp");
      return true;
    }

    await this.publishMfaFailed(identityId, "totp", "Invalid TOTP code");
    return false;
  }

  /**
   * Verify and consume a backup code.
   */
  public async verifyBackupCode(
    identityId: string,
    code: string
  ): Promise<boolean> {
    const record = await this.store.getByIdentityId(identityId);
    if (record === undefined) {
      await this.publishMfaFailed(identityId, "backup_codes", "MFA not configured");
      return false;
    }

    const result = this.totpManager.verifyBackupCode(record.backupCodes, code);

    if (result.valid) {
      // Update record with remaining backup codes
      const updated: MfaRecord = {
        ...record,
        backupCodes: result.remaining,
        verified: true,
        lastVerifiedAt: new Date().toISOString()
      };
      await this.store.upsert(updated);

      await this.publishMfaVerified(identityId, "backup_codes");
      return true;
    }

    await this.publishMfaFailed(identityId, "backup_codes", "Invalid backup code");
    return false;
  }

  /**
   * Get MFA status for a user.
   */
  public async getMfaStatus(identityId: string): Promise<MfaStatus> {
    const record = await this.store.getByIdentityId(identityId);

    if (record === undefined) {
      return {
        identityId,
        methods: [],
        verified: false
      };
    }

    return {
      identityId,
      methods: record.methods,
      verified: record.verified,
      ...(record.lastVerifiedAt !== undefined ? { lastVerifiedAt: record.lastVerifiedAt } : {}),
      backupCodesRemaining: record.backupCodes.length
    };
  }

  /**
   * Disable MFA for a user.
   * Requires a valid TOTP code or backup code to confirm.
   */
  public async disableMfa(
    identityId: string,
    confirmationCode: string
  ): Promise<boolean> {
    const record = await this.store.getByIdentityId(identityId);
    if (record === undefined) return false;

    // Verify the confirmation code
    let isValid = false;

    if (record.totpSecret !== undefined) {
      isValid = this.totpManager.verifyCode(record.totpSecret, confirmationCode);
    }

    if (!isValid) {
      const backupResult = this.totpManager.verifyBackupCode(
        record.backupCodes,
        confirmationCode
      );
      isValid = backupResult.valid;
    }

    if (!isValid) return false;

    // Remove MFA record
    await this.store.delete(identityId);

    await this.publishMfaDisabled(identityId);
    return true;
  }

  /**
   * Check if MFA is required for this user's roles.
   */
  public isMfaRequired(identity: AuthIdentity): boolean {
    if (!this.config.enabled) return false;
    if (this.config.requiredForRoles.length === 0) return false;

    return identity.roles.some((role) =>
      this.config.requiredForRoles.includes(role as never)
    );
  }

  /**
   * Get the TOTP manager for QR code generation.
   */
  public getTotpManager(): TotpManager {
    return this.totpManager;
  }

  /**
   * Close the MFA store.
   */
  public async close(): Promise<void> {
    await this.store.close();
  }

  // -----------------------------------------------------------------------
  // Event publishing
  // -----------------------------------------------------------------------

  private async publishMfaSetup(
    identityId: string,
    method: MfaMethod
  ): Promise<void> {
    if (this.eventBus === undefined) return;

    await this.eventBus.publish({
      id: randomUUID(),
      name: "MfaSetup",
      occurredAt: new Date(),
      payload: {
        identityId,
        method,
        timestamp: new Date().toISOString()
      }
    } as SecurityEventMap["MfaSetup"]);
  }

  private async publishMfaVerified(
    identityId: string,
    method: MfaMethod
  ): Promise<void> {
    if (this.eventBus === undefined) return;

    await this.eventBus.publish({
      id: randomUUID(),
      name: "MfaVerified",
      occurredAt: new Date(),
      payload: {
        identityId,
        method,
        timestamp: new Date().toISOString()
      }
    } as SecurityEventMap["MfaVerified"]);
  }

  private async publishMfaFailed(
    identityId: string,
    method: MfaMethod,
    reason: string
  ): Promise<void> {
    if (this.eventBus === undefined) return;

    await this.eventBus.publish({
      id: randomUUID(),
      name: "MfaFailed",
      occurredAt: new Date(),
      payload: {
        identityId,
        method,
        reason,
        timestamp: new Date().toISOString()
      }
    } as SecurityEventMap["MfaFailed"]);
  }

  private async publishMfaDisabled(identityId: string): Promise<void> {
    if (this.eventBus === undefined) return;

    await this.eventBus.publish({
      id: randomUUID(),
      name: "MfaDisabled",
      occurredAt: new Date(),
      payload: {
        identityId,
        timestamp: new Date().toISOString()
      }
    } as SecurityEventMap["MfaDisabled"]);
  }
}
