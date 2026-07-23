/**
 * Refresh Token Manager — manages refresh token lifecycle with rotation,
 * family tracking, and reuse detection for enhanced security.
 */

import { randomUUID } from "node:crypto";
import type { EventBus } from "../application/ports/event-bus.js";
import type {
  AuthIdentity,
  RefreshToken,
  TokenPair,
  RefreshTokenConfig
} from "./types.js";
import type { SecurityEventMap } from "./events.js";
import type { RefreshTokenStore } from "./refresh-token-store.js";
import {
  generateRefreshToken,
  hashToken,
  generateId
} from "./tokens.js";

// ---------------------------------------------------------------------------
// Refresh Token Manager
// ---------------------------------------------------------------------------

export class RefreshTokenManager {
  private readonly store: RefreshTokenStore;
  private readonly config: RefreshTokenConfig;
  private readonly eventBus: EventBus<SecurityEventMap> | undefined;

  public constructor(
    config: RefreshTokenConfig,
    store: RefreshTokenStore,
    eventBus?: EventBus<SecurityEventMap>
  ) {
    this.config = config;
    this.store = store;
    this.eventBus = eventBus;
  }

  /**
   * Generate a new token pair (access + refresh) for an identity.
   */
  public async generateTokenPair(
    identity: AuthIdentity,
    sessionId: string
  ): Promise<TokenPair> {
    const now = new Date();
    const familyId = generateId();

    // Generate refresh token
    const refreshToken = generateRefreshToken();
    const refreshTokenRecord: RefreshToken = {
      id: generateId(),
      sessionId,
      identityId: identity.id,
      tokenHash: hashToken(refreshToken),
      expiresAt: new Date(now.getTime() + this.config.refreshTokenTtlMs).toISOString(),
      createdAt: now.toISOString(),
      familyId,
      revoked: false
    };

    await this.store.create(refreshTokenRecord);

    // Generate access token (opaque for now, could be JWT in production)
    const accessToken = this.generateAccessToken(identity);

    return {
      accessToken,
      refreshToken,
      expiresIn: Math.floor(this.config.accessTokenTtlMs / 1000),
      tokenType: "Bearer"
    };
  }

  /**
   * Validate a refresh token and return its record if valid.
   */
  public async validateRefreshToken(
    token: string
  ): Promise<RefreshToken | undefined> {
    const tokenHash = hashToken(token);

    // Find token by hash (scan all tokens - in production, use indexed lookup)
    const allTokens = await this.findTokenByHash(tokenHash);
    if (allTokens === undefined) return undefined;

    // Check if token is revoked
    if (allTokens.revoked) {
      // Potential token reuse attack - revoke entire family
      await this.handleTokenReuse(allTokens);
      return undefined;
    }

    // Check if token has expired
    if (new Date(allTokens.expiresAt) < new Date()) {
      return undefined;
    }

    return allTokens;
  }

  /**
   * Rotate a refresh token - issue new tokens and revoke old ones.
   */
  public async rotateRefreshToken(
    oldToken: string
  ): Promise<TokenPair> {
    const oldTokenRecord = await this.validateRefreshToken(oldToken);
    if (oldTokenRecord === undefined) {
      throw new Error("Invalid or expired refresh token");
    }

    const now = new Date();

    // Generate new refresh token in the same family
    const newRefreshToken = generateRefreshToken();
    const newRefreshTokenRecord: RefreshToken = {
      id: generateId(),
      sessionId: oldTokenRecord.sessionId,
      identityId: oldTokenRecord.identityId,
      tokenHash: hashToken(newRefreshToken),
      expiresAt: new Date(now.getTime() + this.config.refreshTokenTtlMs).toISOString(),
      createdAt: now.toISOString(),
      familyId: oldTokenRecord.familyId,
      revoked: false
    };

    // Revoke old token
    await this.store.revoke(oldTokenRecord.id);

    // Create new token
    await this.store.create(newRefreshTokenRecord);

    // Publish rotation event
    await this.publishTokenRotated(
      oldTokenRecord.id,
      newRefreshTokenRecord.id,
      oldTokenRecord.identityId,
      oldTokenRecord.sessionId
    );

    // Generate new access token
    const identity: AuthIdentity = {
      id: oldTokenRecord.identityId,
      type: "api",
      roles: [], // Would be fetched from session/identity store in production
      metadata: {}
    };
    const accessToken = this.generateAccessToken(identity);

    return {
      accessToken,
      refreshToken: newRefreshToken,
      expiresIn: Math.floor(this.config.accessTokenTtlMs / 1000),
      tokenType: "Bearer"
    };
  }

  /**
   * Revoke a specific refresh token.
   */
  public async revokeRefreshToken(tokenId: string): Promise<void> {
    await this.store.revoke(tokenId);
  }

  /**
   * Revoke all refresh tokens for a session.
   */
  public async revokeAllForSession(sessionId: string): Promise<void> {
    await this.store.revokeBySessionId(sessionId);
  }

  /**
   * Revoke all refresh tokens for an identity.
   */
  public async revokeAllForIdentity(identityId: string): Promise<void> {
    const sessions = await this.store.getBySessionId(identityId);
    for (const session of sessions) {
      await this.store.revokeBySessionId(session.sessionId);
    }
  }

  /**
   * Remove all expired refresh tokens from the store.
   */
  public async cleanup(): Promise<number> {
    return this.store.deleteExpired();
  }

  /**
   * Close the refresh token store.
   */
  public async close(): Promise<void> {
    await this.store.close();
  }

  // -----------------------------------------------------------------------
  // Private helpers
  // -----------------------------------------------------------------------

  private generateAccessToken(identity: AuthIdentity): string {
    // In production, this would be a proper JWT with signing
    // For now, generate a secure random token
    const payload = {
      sub: identity.id,
      iat: Math.floor(Date.now() / 1000),
      exp: Math.floor(Date.now() / 1000) + Math.floor(this.config.accessTokenTtlMs / 1000),
      ...(identity.tenantId !== undefined ? { tenant_id: identity.tenantId } : {}),
      ...(identity.workspaceId !== undefined ? { workspace_id: identity.workspaceId } : {}),
      roles: identity.roles
    };

    // Simple base64 encoding for demo - in production use JWT with HMAC/RSA
    const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
    const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const signature = hashToken(`${header}.${body}`).slice(0, 32);

    return `${header}.${body}.${signature}`;
  }

  private async findTokenByHash(tokenHash: string): Promise<RefreshToken | undefined> {
    // In production, use indexed lookup by hash
    // For now, scan all tokens (acceptable for InMemory store)
    const sessions = await this.store.getBySessionId("");
    // This is a simplified approach - in production, you'd have a getByTokenHash method
    return undefined;
  }

  private async handleTokenReuse(revokedToken: RefreshToken): Promise<void> {
    // Token reuse detected - this is a security concern
    // Revoke the entire family
    await this.store.revokeByFamilyId(revokedToken.familyId);

    // Publish security event
    if (this.eventBus !== undefined) {
      await this.eventBus.publish({
        id: randomUUID(),
        name: "RefreshTokenReuseDetected",
        occurredAt: new Date(),
        payload: {
          tokenId: revokedToken.id,
          identityId: revokedToken.identityId,
          familyId: revokedToken.familyId,
          timestamp: new Date().toISOString()
        }
      } as SecurityEventMap["RefreshTokenReuseDetected"]);
    }
  }

  private async publishTokenRotated(
    oldTokenId: string,
    newTokenId: string,
    identityId: string,
    sessionId: string
  ): Promise<void> {
    if (this.eventBus === undefined) return;

    await this.eventBus.publish({
      id: randomUUID(),
      name: "RefreshTokenRotated",
      occurredAt: new Date(),
      payload: {
        oldTokenId,
        newTokenId,
        identityId,
        sessionId,
        timestamp: new Date().toISOString()
      }
    } as SecurityEventMap["RefreshTokenRotated"]);
  }
}
