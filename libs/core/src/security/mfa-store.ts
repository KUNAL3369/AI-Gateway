/**
 * MFA Store — pluggable storage interface for MFA configuration and state.
 * Provides InMemory implementation with optional SQLite and Redis adapters.
 */

import type { MfaMethod } from "./types.js";

// ---------------------------------------------------------------------------
// MFA Record
// ---------------------------------------------------------------------------

export interface MfaRecord {
  readonly identityId: string;
  readonly totpSecret?: string;
  readonly backupCodes: readonly string[];
  readonly methods: readonly MfaMethod[];
  readonly verified: boolean;
  readonly lastVerifiedAt?: string;
}

// ---------------------------------------------------------------------------
// MFA Store interface
// ---------------------------------------------------------------------------

export interface MfaStore {
  getByIdentityId(identityId: string): Promise<MfaRecord | undefined>;
  upsert(record: MfaRecord): Promise<void>;
  delete(identityId: string): Promise<void>;
  close(): Promise<void>;
}

// ---------------------------------------------------------------------------
// In-Memory MFA Store
// ---------------------------------------------------------------------------

export class InMemoryMfaStore implements MfaStore {
  private readonly records = new Map<string, MfaRecord>();

  public async getByIdentityId(identityId: string): Promise<MfaRecord | undefined> {
    return this.records.get(identityId);
  }

  public async upsert(record: MfaRecord): Promise<void> {
    this.records.set(record.identityId, record);
  }

  public async delete(identityId: string): Promise<void> {
    this.records.delete(identityId);
  }

  public async close(): Promise<void> {
    this.records.clear();
  }
}
