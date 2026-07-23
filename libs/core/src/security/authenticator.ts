/**
 * Authentication providers: API Keys, Workspace Keys, Project Keys, JWT, OAuth2.
 *
 * Each provider implements the Authenticator interface and can be composed
 * into an AuthenticationPipeline for multi-strategy auth.
 */

import { randomUUID, createHash, timingSafeEqual } from "node:crypto";
import type { EventBus } from "../application/ports/event-bus.js";
import type {
  AuthCredentials,
  AuthIdentity,
  AuthResult,
  ApiKeyConfig,
  ApiKeyEntry,
  JwtConfig,
  SecurityConfig
} from "./types.js";
import type { SecurityEventMap } from "./events.js";

// ---------------------------------------------------------------------------
// Authenticator interface
// ---------------------------------------------------------------------------

export interface Authenticator {
  readonly name: string;
  authenticate(credentials: AuthCredentials): Promise<AuthResult>;
}

// ---------------------------------------------------------------------------
// Authentication pipeline
// ---------------------------------------------------------------------------

export class AuthenticationPipeline {
  private readonly providers: Authenticator[];

  public constructor(providers?: Authenticator[]) {
    this.providers = [...(providers ?? [])];
  }

  public register(provider: Authenticator): void {
    this.providers.push(provider);
  }

  public async authenticate(credentials: AuthCredentials): Promise<AuthResult> {
    for (const provider of this.providers) {
      const result = await provider.authenticate(credentials);
      if (result.status === "authenticated") {
        return result;
      }
      // If credentials match this provider type but authentication failed,
      // return the failure unless another provider should be tried.
      if (matchesCredentialsType(provider, credentials) && result.failureCode !== undefined) {
        return result;
      }
    }

    return {
      status: "failed",
      failureCode: "INVALID_KEY",
      failureReason: "No authenticator could validate the credentials"
    };
  }

  public clear(): void {
    this.providers.length = 0;
  }
}

function matchesCredentialsType(provider: Authenticator, credentials: AuthCredentials): boolean {
  if (provider instanceof ApiKeyAuthenticator && credentials.type === "api_key") return true;
  if (provider instanceof JwtAuthenticator && credentials.type === "jwt") return true;
  if (provider instanceof OAuth2Authenticator && credentials.type === "oauth2") return true;
  // Check by name for new providers to avoid circular imports
  if (provider.name === "oidc" && credentials.type === "oidc") return true;
  if (provider.name === "saml" && credentials.type === "saml") return true;
  if (provider.name === "ldap" && credentials.type === "ldap") return true;
  return false;
}

// ---------------------------------------------------------------------------
// API Key Authenticator
// ---------------------------------------------------------------------------

export class ApiKeyAuthenticator implements Authenticator {
  public readonly name = "api_key";
  private readonly config: ApiKeyConfig;
  private readonly eventBus: EventBus<SecurityEventMap> | undefined;

  public constructor(config: ApiKeyConfig, eventBus: EventBus<SecurityEventMap> | undefined = undefined) {
    this.config = config;
    this.eventBus = eventBus;
  }

  public async authenticate(credentials: AuthCredentials): Promise<AuthResult> {
    if (credentials.type !== "api_key") {
      return { status: "failed", failureReason: "Invalid credential type for API key authenticator", failureCode: "INVALID_KEY" };
    }

    const entry = this.findKey(credentials.key);
    if (entry === undefined) {
      await this.publishFailure(undefined, "INVALID_KEY", "API key not found");
      return { status: "failed", failureCode: "INVALID_KEY", failureReason: "API key not found" };
    }

    if (!entry.enabled) {
      await this.publishFailure(entry.id, "KEY_REVOKED", "API key is revoked");
      return { status: "failed", failureCode: "KEY_REVOKED", failureReason: "API key is revoked" };
    }

    if (entry.expiresAt !== undefined && new Date(entry.expiresAt) < new Date()) {
      await this.publishFailure(entry.id, "EXPIRED_KEY", "API key has expired");
      return { status: "failed", failureCode: "EXPIRED_KEY", failureReason: "API key has expired" };
    }

    const identity: AuthIdentity = {
      id: entry.id,
      type: entry.keyType,
      ...(entry.tenantId !== undefined ? { tenantId: entry.tenantId } : {}),
      ...(entry.workspaceId !== undefined ? { workspaceId: entry.workspaceId } : {}),
      ...(entry.projectId !== undefined ? { projectId: entry.projectId } : {}),
      roles: [...entry.roles],
      metadata: { ...(entry.metadata ?? {}) }
    };

    await this.publishSuccess(identity);

    return {
      status: "authenticated",
      identity
    };
  }

  private findKey(key: string): ApiKeyEntry | undefined {
    // In production, look up by hash. For now, direct comparison against config entries.
    const keyHash = hashKey(key);
    return this.config.keys.find((entry) => {
      try {
        return timingSafeEqual(Buffer.from(entry.keyHash), Buffer.from(keyHash));
      } catch {
        return entry.keyHash === keyHash;
      }
    });
  }

  private async publishSuccess(identity: AuthIdentity): Promise<void> {
    if (this.eventBus === undefined) return;
    await this.eventBus.publish({
      id: randomUUID(),
      name: "AuthenticationSucceeded",
      occurredAt: new Date(),
      payload: {
        identityId: identity.id,
        identityType: identity.type,
        ...(identity.tenantId !== undefined ? { tenantId: identity.tenantId } : {}),
        ...(identity.workspaceId !== undefined ? { workspaceId: identity.workspaceId } : {}),
        method: "api_key",
        timestamp: new Date().toISOString()
      }
    } as SecurityEventMap["AuthenticationSucceeded"]);
  }

  private async publishFailure(identityId: string | undefined, code: string, reason: string): Promise<void> {
    if (this.eventBus === undefined) return;
    await this.eventBus.publish({
      id: randomUUID(),
      name: "AuthenticationFailed",
      occurredAt: new Date(),
      payload: {
        ...(identityId !== undefined ? { identityId } : {}),
        failureCode: code as import("./types.js").AuthFailureCode,
        failureReason: reason,
        method: "api_key",
        timestamp: new Date().toISOString()
      }
    } as SecurityEventMap["AuthenticationFailed"]);
  }
}

// ---------------------------------------------------------------------------
// JWT Authenticator (abstraction)
// ---------------------------------------------------------------------------

export class JwtAuthenticator implements Authenticator {
  public readonly name = "jwt";
  private readonly config: JwtConfig;
  private readonly eventBus: EventBus<SecurityEventMap> | undefined;

  public constructor(config: JwtConfig, eventBus: EventBus<SecurityEventMap> | undefined = undefined) {
    this.config = config;
    this.eventBus = eventBus;
  }

  public async authenticate(credentials: AuthCredentials): Promise<AuthResult> {
    if (credentials.type !== "jwt") {
      return { status: "failed", failureReason: "Invalid credential type for JWT authenticator", failureCode: "INVALID_TOKEN" };
    }

    if (!this.config.enabled) {
      return { status: "failed", failureCode: "INVALID_TOKEN", failureReason: "JWT authentication is not enabled" };
    }

    // Validate token structure
    const payload = credentials.payload;
    if (typeof payload !== "object" || payload === null) {
      return this.fail(undefined, "INVALID_TOKEN", "Invalid JWT payload");
    }

    const sub = payload.sub as string | undefined;
    if (sub === undefined || typeof sub !== "string") {
      return this.fail(undefined, "INVALID_TOKEN", "JWT missing subject (sub)");
    }

    // Check expiration
    const exp = payload.exp as number | undefined;
    if (exp !== undefined && Date.now() / 1000 > exp) {
      return this.fail(sub, "EXPIRED_TOKEN", "JWT has expired");
    }

    // Check "not before" — do not accept tokens before their valid start time
    const nbf = payload.nbf as number | undefined;
    if (nbf !== undefined && Date.now() / 1000 < nbf) {
      return this.fail(sub, "INVALID_TOKEN", "JWT is not yet valid (nbf)");
    }

    // Check issuer
    const iss = payload.iss as string | undefined;
    if (this.config.issuer !== undefined && iss !== this.config.issuer) {
      return this.fail(sub, "INVALID_TOKEN", "JWT issuer does not match");
    }

    // Check audience
    const aud = payload.aud as string | undefined;
    if (this.config.audience !== undefined && aud !== this.config.audience) {
      return this.fail(sub, "INVALID_TOKEN", "JWT audience does not match");
    }

    const identity: AuthIdentity = {
      id: sub,
      type: "api",
      roles: extractRoles(payload),
      metadata: extractMetadata(payload)
    };

    await this.publishSuccess(identity);

    return {
      status: "authenticated",
      identity
    };
  }

  private async fail(identityId: string | undefined, code: string, reason: string): Promise<AuthResult> {
    await this.publishFailure(identityId, code, reason);
    return {
      status: "failed",
      failureCode: code as import("./types.js").AuthFailureCode,
      failureReason: reason
    };
  }

  private async publishSuccess(identity: AuthIdentity): Promise<void> {
    if (this.eventBus === undefined) return;
    await this.eventBus.publish({
      id: randomUUID(),
      name: "AuthenticationSucceeded",
      occurredAt: new Date(),
      payload: {
        identityId: identity.id,
        identityType: identity.type,
        method: "jwt",
        timestamp: new Date().toISOString()
      }
    } as SecurityEventMap["AuthenticationSucceeded"]);
  }

  private async publishFailure(identityId: string | undefined, code: string, reason: string): Promise<void> {
    if (this.eventBus === undefined) return;
    await this.eventBus.publish({
      id: randomUUID(),
      name: "AuthenticationFailed",
      occurredAt: new Date(),
      payload: {
        ...(identityId !== undefined ? { identityId } : {}),
        failureCode: code as import("./types.js").AuthFailureCode,
        failureReason: reason,
        method: "jwt",
        timestamp: new Date().toISOString()
      }
    } as SecurityEventMap["AuthenticationFailed"]);
  }
}

// ---------------------------------------------------------------------------
// OAuth2 Authenticator (abstraction / extension point)
// ---------------------------------------------------------------------------

export class OAuth2Authenticator implements Authenticator {
  public readonly name = "oauth2";
  private readonly eventBus: EventBus<SecurityEventMap> | undefined;

  public constructor(eventBus: EventBus<SecurityEventMap> | undefined = undefined) {
    this.eventBus = eventBus;
  }

  public async authenticate(credentials: AuthCredentials): Promise<AuthResult> {
    // OAuth2 requires external validation via the configured provider.
    // This is an abstraction point — actual implementations delegate
    // to the OAuth2 provider's introspection endpoint.
    //
    // To implement: override this method or extend this class.
    if (credentials.type !== "oauth2") {
      return { status: "failed", failureReason: "Invalid credential type for OAuth2 authenticator", failureCode: "INVALID_TOKEN" };
    }

    // Default behavior: treat as unconfigured
    await this.publishFailure(undefined, "INVALID_TOKEN", "OAuth2 provider not configured");
    return {
      status: "failed",
      failureCode: "INVALID_TOKEN",
      failureReason: "OAuth2 authentication is not configured"
    };
  }

  private async publishFailure(identityId: string | undefined, code: string, reason: string): Promise<void> {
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

// ---------------------------------------------------------------------------
// SSO Extension Point
// ---------------------------------------------------------------------------

/**
 * SSO authenticator base class — extend this to implement
 * SAML, OIDC, or custom SSO providers.
 */
export abstract class SsoAuthenticator implements Authenticator {
  public abstract readonly name: string;
  protected abstract readonly providerType: string;
  protected readonly eventBus: EventBus<SecurityEventMap> | undefined;

  public constructor(eventBus: EventBus<SecurityEventMap> | undefined = undefined) {
    this.eventBus = eventBus;
  }

  public abstract authenticate(credentials: AuthCredentials): Promise<AuthResult>;

  protected async publishSuccess(identity: AuthIdentity): Promise<void> {
    if (this.eventBus === undefined) return;
    await this.eventBus.publish({
      id: randomUUID(),
      name: "AuthenticationSucceeded",
      occurredAt: new Date(),
      payload: {
        identityId: identity.id,
        identityType: identity.type,
        method: this.providerType,
        timestamp: new Date().toISOString()
      }
    } as SecurityEventMap["AuthenticationSucceeded"]);
  }

  protected async publishFailure(identityId: string | undefined, code: string, reason: string): Promise<void> {
    if (this.eventBus === undefined) return;
    await this.eventBus.publish({
      id: randomUUID(),
      name: "AuthenticationFailed",
      occurredAt: new Date(),
      payload: {
        ...(identityId !== undefined ? { identityId } : {}),
        failureCode: code as import("./types.js").AuthFailureCode,
        failureReason: reason,
        method: this.providerType,
        timestamp: new Date().toISOString()
      }
    } as SecurityEventMap["AuthenticationFailed"]);
  }
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function hashKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

function extractRoles(payload: Record<string, unknown>): string[] {
  const roles = payload.roles;
  if (Array.isArray(roles)) {
    return roles.filter((r): r is string => typeof r === "string");
  }
  return ["developer"];
}

function extractMetadata(payload: Record<string, unknown>): Readonly<Record<string, string>> {
  const metadata: Record<string, string> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (["sub", "exp", "iat", "iss", "aud", "roles"].includes(key)) continue;
    if (typeof value === "string") {
      metadata[key] = value;
    }
  }
  return metadata;
}
