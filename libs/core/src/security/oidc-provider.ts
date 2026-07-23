/**
 * OIDC Provider — OpenID Connect authenticator with JWKS validation
 * and discovery document support.
 */

import { randomUUID, createVerify, createPublicKey } from "node:crypto";
import type { EventBus } from "../application/ports/event-bus.js";
import type {
  AuthCredentials,
  AuthIdentity,
  AuthResult,
  OidcConfig
} from "./types.js";
import type { SecurityEventMap } from "./events.js";
import { SsoAuthenticator } from "./authenticator.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface OidcDiscoveryDocument {
  readonly issuer: string;
  readonly authorization_endpoint: string;
  readonly token_endpoint: string;
  readonly userinfo_endpoint: string;
  readonly jwks_uri: string;
  readonly revocation_endpoint?: string;
  readonly end_session_endpoint?: string;
  readonly [key: string]: unknown;
}

interface JsonWebKeySet {
  readonly keys: readonly JsonWebKeyDefinition[];
}

interface JsonWebKeyDefinition {
  readonly kty?: string;
  readonly kid?: string;
  readonly n?: string;
  readonly e?: string;
  readonly alg?: string;
  readonly use?: string;
  readonly [key: string]: unknown;
}

interface IdTokenClaims {
  readonly iss?: string;
  readonly sub?: string;
  readonly aud?: string | readonly string[];
  readonly exp?: number;
  readonly iat?: number;
  readonly nbf?: number;
  readonly nonce?: string;
  readonly name?: string;
  readonly email?: string;
  readonly preferred_username?: string;
  readonly roles?: readonly string[];
  readonly groups?: readonly string[];
  readonly [key: string]: unknown;
}

// ---------------------------------------------------------------------------
// OIDC Provider
// ---------------------------------------------------------------------------

export class OidcProvider extends SsoAuthenticator {
  public override readonly name = "oidc";
  protected override readonly providerType = "oidc";

  private readonly config: OidcConfig;
  private readonly clockToleranceSeconds: number;

  // Cached discovery document and JWKS
  private discoveryDocument: OidcDiscoveryDocument | undefined;
  private discoveryDocumentFetchedAt: number = 0;
  private jwksCache: JsonWebKeySet | undefined;
  private jwksCacheFetchedAt: number = 0;
  private readonly cacheTtlMs = 3_600_000; // 1 hour

  public constructor(
    config: OidcConfig,
    eventBus: EventBus<SecurityEventMap> | undefined = undefined
  ) {
    super(eventBus);
    this.config = config;
    this.clockToleranceSeconds = config.clockToleranceSeconds ?? 30;
  }

  public async authenticate(credentials: AuthCredentials): Promise<AuthResult> {
    if (credentials.type !== "oidc") {
      return {
        status: "failed",
        failureCode: "INVALID_TOKEN",
        failureReason: "Invalid credential type for OIDC provider"
      };
    }

    try {
      // Fetch discovery document
      const discovery = await this.fetchDiscoveryDocument();

      // Fetch JWKS
      const jwks = await this.fetchJwks(discovery.jwks_uri);

      // Validate ID token
      const claims = await this.validateIdToken(credentials.idToken, jwks, discovery.issuer);

      // Optionally fetch userinfo for additional claims
      let finalClaims = claims;
      if (credentials.accessToken !== undefined) {
        const userInfo = await this.fetchUserInfo(discovery.userinfo_endpoint, credentials.accessToken);
        if (userInfo !== undefined) {
          finalClaims = { ...claims, ...userInfo };
        }
      }

      // Map claims to identity
      const identity = this.mapClaimsToIdentity(finalClaims);
      await this.publishSuccess(identity);

      return { status: "authenticated", identity };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      await this.publishFailure(undefined, "INVALID_TOKEN", `OIDC validation failed: ${message}`);
      return {
        status: "failed",
        failureCode: "INVALID_TOKEN",
        failureReason: `OIDC validation failed: ${message}`
      };
    }
  }

  // -----------------------------------------------------------------------
  // Discovery document
  // -----------------------------------------------------------------------

  private async fetchDiscoveryDocument(): Promise<OidcDiscoveryDocument> {
    const now = Date.now();

    if (this.discoveryDocument !== undefined && now - this.discoveryDocumentFetchedAt < this.cacheTtlMs) {
      return this.discoveryDocument;
    }

    const response = await fetch(this.config.discoveryUrl);
    if (!response.ok) {
      throw new Error(`Failed to fetch OIDC discovery document: ${response.status}`);
    }

    this.discoveryDocument = await response.json() as OidcDiscoveryDocument;
    this.discoveryDocumentFetchedAt = now;
    return this.discoveryDocument;
  }

  // -----------------------------------------------------------------------
  // JWKS
  // -----------------------------------------------------------------------

  private async fetchJwks(jwksUri: string): Promise<JsonWebKeySet> {
    const now = Date.now();

    if (this.jwksCache !== undefined && now - this.jwksCacheFetchedAt < this.cacheTtlMs) {
      return this.jwksCache;
    }

    const response = await fetch(jwksUri);
    if (!response.ok) {
      throw new Error(`Failed to fetch JWKS: ${response.status}`);
    }

    this.jwksCache = await response.json() as JsonWebKeySet;
    this.jwksCacheFetchedAt = now;
    return this.jwksCache;
  }

  // -----------------------------------------------------------------------
  // ID token validation
  // -----------------------------------------------------------------------

  private async validateIdToken(
    idToken: string,
    jwks: JsonWebKeySet,
    expectedIssuer: string
  ): Promise<IdTokenClaims> {
    const parts = idToken.split(".");
    if (parts.length !== 3) {
      throw new Error("Invalid ID token format");
    }

    const [headerB64, payloadB64, signatureB64] = parts as [string, string, string];

    // Decode header
    const header = JSON.parse(Buffer.from(headerB64, "base64url").toString()) as {
      alg?: string;
      kid?: string;
    };

    if (header.alg === undefined) {
      throw new Error("ID token missing algorithm in header");
    }

    // Find the correct key
    const kid = header.kid;
    const key = kid !== undefined
      ? jwks.keys.find((k) => k.kid === kid)
      : jwks.keys[0];

    if (key === undefined) {
      throw new Error("No matching key found in JWKS");
    }

    // Verify signature
    const data = `${headerB64}.${payloadB64}`;
    const signature = Buffer.from(signatureB64, "base64url");

    const verifier = createVerify("RSA-SHA256");
    verifier.update(data);

    // Convert JWK to PEM for verification
    const publicKeyPem = this.jwkToPem(key);
    const isValid = verifier.verify(publicKeyPem, signature);

    if (!isValid) {
      throw new Error("ID token signature verification failed");
    }

    // Decode and validate claims
    const claims = JSON.parse(Buffer.from(payloadB64, "base64url").toString()) as IdTokenClaims;

    // Validate issuer
    if (claims.iss !== expectedIssuer) {
      throw new Error(`ID token issuer mismatch: expected ${expectedIssuer}, got ${claims.iss}`);
    }

    // Validate audience
    const clientId = this.config.clientId;
    const audience = claims.aud;
    if (audience !== undefined) {
      const isValidAudience = Array.isArray(audience)
        ? audience.includes(clientId)
        : audience === clientId;

      if (!isValidAudience) {
        throw new Error(`ID token audience mismatch: expected ${clientId}`);
      }
    }

    // Validate expiration with clock tolerance
    const now = Math.floor(Date.now() / 1000);
    if (claims.exp !== undefined && now > claims.exp + this.clockToleranceSeconds) {
      throw new Error("ID token has expired");
    }

    // Validate not before
    if (claims.nbf !== undefined && now < claims.nbf - this.clockToleranceSeconds) {
      throw new Error("ID token is not yet valid");
    }

    return claims;
  }

  // -----------------------------------------------------------------------
  // UserInfo
  // -----------------------------------------------------------------------

  private async fetchUserInfo(
    userInfoUrl: string,
    accessToken: string
  ): Promise<Partial<IdTokenClaims> | undefined> {
    try {
      const response = await fetch(userInfoUrl, {
        headers: {
          "Authorization": `Bearer ${accessToken}`
        }
      });

      if (!response.ok) {
        return undefined;
      }

      return await response.json() as Partial<IdTokenClaims>;
    } catch {
      return undefined;
    }
  }

  // -----------------------------------------------------------------------
  // Mapping
  // -----------------------------------------------------------------------

  private mapClaimsToIdentity(claims: IdTokenClaims): AuthIdentity {
    const sub = claims.sub;
    if (sub === undefined || typeof sub !== "string") {
      throw new Error("ID token missing subject (sub)");
    }

    const roles = Array.isArray(claims.roles)
      ? claims.roles.filter((r): r is string => typeof r === "string")
      : ["developer"];

    const metadata: Record<string, string> = {};
    if (claims.name !== undefined) {
      metadata.name = String(claims.name);
    }
    if (claims.email !== undefined) {
      metadata.email = String(claims.email);
    }
    if (claims.preferred_username !== undefined) {
      metadata.preferred_username = String(claims.preferred_username);
    }

    return {
      id: sub,
      type: "api",
      roles,
      metadata: Object.freeze(metadata)
    };
  }

  // -----------------------------------------------------------------------
  // Helpers
  // -----------------------------------------------------------------------

  private jwkToPem(jwk: JsonWebKeyDefinition): string {
    // For RSA keys, convert to PEM format
    if (jwk.kty === "RSA" && jwk.n !== undefined && jwk.e !== undefined) {
      const keyObject = createPublicKey({
        key: { kty: jwk.kty, n: jwk.n, e: jwk.e } satisfies Record<string, string>,
        format: "jwk"
      });
      return keyObject.export({ type: "spki", format: "pem" }) as string;
    }
    throw new Error("Unsupported JWK key type");
  }
}
