/**
 * OAuth2 Provider — full implementation with token introspection (RFC 7662)
 * and userInfo endpoint support.
 */

import { randomUUID } from "node:crypto";
import type { EventBus } from "../application/ports/event-bus.js";
import type {
  AuthCredentials,
  AuthIdentity,
  AuthResult,
  OAuth2ProviderConfig
} from "./types.js";
import type { SecurityEventMap } from "./events.js";
import type { Authenticator } from "./authenticator.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface TokenIntrospectionResponse {
  readonly active: boolean;
  readonly sub?: string;
  readonly client_id?: string;
  readonly scope?: string;
  readonly exp?: number;
  readonly iat?: number;
  readonly nbf?: number;
  readonly iss?: string;
  readonly aud?: string | readonly string[];
  readonly token_type?: string;
  readonly username?: string;
  readonly email?: string;
  readonly [key: string]: unknown;
}

interface UserInfoResponse {
  readonly sub: string;
  readonly name?: string;
  readonly email?: string;
  readonly preferred_username?: string;
  readonly roles?: readonly string[];
  readonly groups?: readonly string[];
  readonly [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// OAuth2 Provider
// ---------------------------------------------------------------------------

export class OAuth2Provider implements Authenticator {
  public readonly name = "oauth2";
  private readonly config: OAuth2ProviderConfig;
  private readonly eventBus: EventBus<SecurityEventMap> | undefined;

  public constructor(
    config: OAuth2ProviderConfig,
    eventBus: EventBus<SecurityEventMap> | undefined = undefined
  ) {
    this.config = config;
    this.eventBus = eventBus;
  }

  public async authenticate(credentials: AuthCredentials): Promise<AuthResult> {
    if (credentials.type !== "oauth2") {
      return {
        status: "failed",
        failureCode: "INVALID_KEY",
        failureReason: "Invalid credential type for OAuth2 provider"
      };
    }

    try {
      // Try token introspection first
      const introspection = await this.introspectToken(credentials.token);

      if (introspection.active && introspection.sub !== undefined) {
        const identity = this.mapToIntrospectionResult(introspection);
        await this.publishSuccess(identity);
        return { status: "authenticated", identity };
      }

      // Fallback to userInfo endpoint if configured
      if (this.config.userInfoUrl !== undefined) {
        const userInfo = await this.fetchUserInfo(credentials.token);
        if (userInfo !== undefined) {
          const identity = this.mapUserInfoToIdentity(userInfo);
          await this.publishSuccess(identity);
          return { status: "authenticated", identity };
        }
      }

      await this.publishFailure(undefined, "INVALID_TOKEN", "Token is not active");
      return {
        status: "failed",
        failureCode: "INVALID_TOKEN",
        failureReason: "Token is not active or expired"
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      await this.publishFailure(undefined, "INVALID_TOKEN", `OAuth2 validation failed: ${message}`);
      return {
        status: "failed",
        failureCode: "INVALID_TOKEN",
        failureReason: `OAuth2 validation failed: ${message}`
      };
    }
  }

  // -----------------------------------------------------------------------
  // Token introspection (RFC 7662)
  // -----------------------------------------------------------------------

  private async introspectToken(token: string): Promise<TokenIntrospectionResponse> {
    const body = new URLSearchParams({
      token,
      token_type_hint: "access_token"
    });

    // Add client authentication
    if (this.config.tokenEndpointAuthMethod === "client_secret_basic") {
      const credentials = Buffer.from(`${this.config.clientId}:${this.config.clientSecret}`).toString("base64");
      const response = await fetch(this.config.tokenIntrospectionUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "Authorization": `Basic ${credentials}`
        },
        body: body.toString()
      });

      if (!response.ok) {
        return { active: false };
      }

      return await response.json() as TokenIntrospectionResponse;
    }

    // Default: client_secret_post
    body.append("client_id", this.config.clientId);
    body.append("client_secret", this.config.clientSecret);

    const response = await fetch(this.config.tokenIntrospectionUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded"
      },
      body: body.toString()
    });

    if (!response.ok) {
      return { active: false };
    }

    return await response.json() as TokenIntrospectionResponse;
  }

  // -----------------------------------------------------------------------
  // UserInfo endpoint
  // -----------------------------------------------------------------------

  private async fetchUserInfo(token: string): Promise<UserInfoResponse | undefined> {
    if (this.config.userInfoUrl === undefined) return undefined;

    const response = await fetch(this.config.userInfoUrl, {
      method: "GET",
      headers: {
        "Authorization": `Bearer ${token}`
      }
    });

    if (!response.ok) {
      return undefined;
    }

    return await response.json() as UserInfoResponse;
  }

  // -----------------------------------------------------------------------
  // Mapping
  // -----------------------------------------------------------------------

  private mapToIntrospectionResult(introspection: TokenIntrospectionResponse): AuthIdentity {
    const roles = this.extractRoles(introspection);
    const metadata: Record<string, string> = {};

    if (introspection.username !== undefined) {
      metadata.username = String(introspection.username);
    }
    if (introspection.email !== undefined) {
      metadata.email = String(introspection.email);
    }

    return {
      id: introspection.sub ?? "unknown",
      type: "api",
      roles,
      metadata: Object.freeze(metadata)
    };
  }

  private mapUserInfoToIdentity(userInfo: UserInfoResponse): AuthIdentity {
    const roles = this.extractRolesFromUserInfo(userInfo);
    const metadata: Record<string, string> = {};

    if (userInfo.name !== undefined) {
      metadata.name = String(userInfo.name);
    }
    if (userInfo.email !== undefined) {
      metadata.email = String(userInfo.email);
    }
    if (userInfo.preferred_username !== undefined) {
      metadata.preferred_username = String(userInfo.preferred_username);
    }

    return {
      id: userInfo.sub,
      type: "api",
      roles,
      metadata: Object.freeze(metadata)
    };
  }

  private extractRoles(introspection: TokenIntrospectionResponse): readonly string[] {
    const scope = introspection.scope;
    if (typeof scope === "string") {
      return scope.split(" ").filter((s) => s.length > 0);
    }
    return ["developer"];
  }

  private extractRolesFromUserInfo(userInfo: UserInfoResponse): readonly string[] {
    if (Array.isArray(userInfo.roles)) {
      return userInfo.roles.filter((r): r is string => typeof r === "string");
    }
    return ["developer"];
  }

  // -----------------------------------------------------------------------
  // Event publishing
  // -----------------------------------------------------------------------

  private async publishSuccess(identity: AuthIdentity): Promise<void> {
    if (this.eventBus === undefined) return;
    await this.eventBus.publish({
      id: randomUUID(),
      name: "AuthenticationSucceeded",
      occurredAt: new Date(),
      payload: {
        identityId: identity.id,
        identityType: identity.type,
        method: "oauth2",
        timestamp: new Date().toISOString()
      }
    } as SecurityEventMap["AuthenticationSucceeded"]);
  }

  private async publishFailure(
    identityId: string | undefined,
    code: string,
    reason: string
  ): Promise<void> {
    if (this.eventBus === undefined) return;
    await this.eventBus.publish({
      id: randomUUID(),
      name: "AuthenticationFailed",
      occurredAt: new Date(),
      payload: {
        ...(identityId !== undefined ? { identityId } : {}),
        failureCode: code as import("./types.js").AuthFailureCode,
        failureReason: reason,
        method: "oauth2",
        timestamp: new Date().toISOString()
      }
    } as SecurityEventMap["AuthenticationFailed"]);
  }
}
