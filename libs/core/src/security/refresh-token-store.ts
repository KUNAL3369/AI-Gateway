/**
 * Refresh Token Store — pluggable storage interface for refresh tokens.
 * Provides InMemory implementation with optional SQLite and Redis adapters.
 */

import type { RefreshToken } from "./types.js";

// ---------------------------------------------------------------------------
// Refresh Token Store interface
// ---------------------------------------------------------------------------

export interface RefreshTokenStore {
  create(token: RefreshToken): Promise<void>;
  getByTokenId(tokenId: string): Promise<RefreshToken | undefined>;
  getBySessionId(sessionId: string): Promise<readonly RefreshToken[]>;
  getByFamilyId(familyId: string): Promise<readonly RefreshToken[]>;
  revoke(tokenId: string): Promise<void>;
  revokeBySessionId(sessionId: string): Promise<void>;
  revokeByFamilyId(familyId: string): Promise<void>;
  deleteExpired(): Promise<number>;
  close(): Promise<void>;
}

// ---------------------------------------------------------------------------
// In-Memory Refresh Token Store
// ---------------------------------------------------------------------------

export class InMemoryRefreshTokenStore implements RefreshTokenStore {
  private readonly tokens = new Map<string, RefreshToken>();

  public async create(token: RefreshToken): Promise<void> {
    this.tokens.set(token.id, token);
  }

  public async getByTokenId(tokenId: string): Promise<RefreshToken | undefined> {
    return this.tokens.get(tokenId);
  }

  public async getBySessionId(sessionId: string): Promise<readonly RefreshToken[]> {
    const tokens: RefreshToken[] = [];
    for (const token of this.tokens.values()) {
      if (token.sessionId === sessionId) {
        tokens.push(token);
      }
    }
    return tokens;
  }

  public async getByFamilyId(familyId: string): Promise<readonly RefreshToken[]> {
    const tokens: RefreshToken[] = [];
    for (const token of this.tokens.values()) {
      if (token.familyId === familyId) {
        tokens.push(token);
      }
    }
    return tokens;
  }

  public async revoke(tokenId: string): Promise<void> {
    const existing = this.tokens.get(tokenId);
    if (existing !== undefined) {
      // Immutability: create new token object with revoked flag
      const revoked: RefreshToken = { ...existing, revoked: true };
      this.tokens.set(tokenId, revoked);
    }
  }

  public async revokeBySessionId(sessionId: string): Promise<void> {
    for (const [id, token] of this.tokens.entries()) {
      if (token.sessionId === sessionId && !token.revoked) {
        this.tokens.set(id, { ...token, revoked: true });
      }
    }
  }

  public async revokeByFamilyId(familyId: string): Promise<void> {
    for (const [id, token] of this.tokens.entries()) {
      if (token.familyId === familyId && !token.revoked) {
        this.tokens.set(id, { ...token, revoked: true });
      }
    }
  }

  public async deleteExpired(): Promise<number> {
    const now = new Date();
    const toDelete: string[] = [];

    for (const [id, token] of this.tokens.entries()) {
      if (new Date(token.expiresAt) < now) {
        toDelete.push(id);
      }
    }

    for (const id of toDelete) {
      this.tokens.delete(id);
    }

    return toDelete.length;
  }

  public async close(): Promise<void> {
    this.tokens.clear();
  }
}
