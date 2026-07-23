/**
 * SAML Provider — SAML 2.0 abstraction layer with pluggable token validation.
 */

import { randomUUID } from "node:crypto";
import type { EventBus } from "../application/ports/event-bus.js";
import type {
  AuthCredentials,
  AuthIdentity,
  AuthResult,
  SamlConfig
} from "./types.js";
import type { SecurityEventMap } from "./events.js";
import { SsoAuthenticator } from "./authenticator.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface SamlTokenValidator {
  validate(samlResponse: string): Promise<SamlValidationResult>;
}

export interface SamlValidationResult {
  readonly valid: boolean;
  readonly nameId?: string;
  readonly attributes?: Readonly<Record<string, string>>;
  readonly sessionIndex?: string;
  readonly error?: string;
}

// ---------------------------------------------------------------------------
// Default validator (basic XML parsing)
// ---------------------------------------------------------------------------

class DefaultSamlValidator implements SamlTokenValidator {
  private readonly config: SamlConfig;

  public constructor(config: SamlConfig) {
    this.config = config;
  }

  public async validate(samlResponse: string): Promise<SamlValidationResult> {
    try {
      // Decode base64 SAML response
      const decoded = Buffer.from(samlResponse, "base64").toString("utf-8");

      // Basic XML parsing (in production, use a proper SAML library)
      const nameId = this.extractTag(decoded, "saml:NameID") ?? this.extractTag(decoded, "NameID");
      const sessionIndex = this.extractAttribute(decoded, "SessionIndex");

      // Extract attributes
      const attributes: Record<string, string> = {};
      const attributeStatements = decoded.match(/<saml:AttributeStatement[^>]*>[\s\S]*?<\/saml:AttributeStatement>/g)
        ?? decoded.match(/<AttributeStatement[^>]*>[\s\S]*?<\/AttributeStatement>/g);

      if (attributeStatements !== null) {
        for (const statement of attributeStatements) {
          const attributeMatches = statement.matchAll(/<saml:Attribute\s+Name="([^"]+)"[^>]*>[\s\S]*?<saml:AttributeValue[^>]*>([^<]*)<\/saml:AttributeValue>/g)
            ?? statement.matchAll(/<Attribute\s+Name="([^"]+)"[^>]*>[\s\S]*?<AttributeValue[^>]*>([^<]*)<\/AttributeValue>/g);

          for (const match of attributeMatches) {
            if (match[1] !== undefined && match[2] !== undefined) {
              attributes[match[1]] = match[2];
            }
          }
        }
      }

      // Validate issuer if configured
      if (this.config.issuer !== undefined) {
        const issuer = this.extractTag(decoded, "saml:Issuer") ?? this.extractTag(decoded, "Issuer");
        if (issuer !== this.config.issuer) {
          return { valid: false, error: `Issuer mismatch: expected ${this.config.issuer}, got ${issuer}` };
        }
      }

      if (nameId === undefined) {
        return { valid: false, error: "No NameID found in SAML response" };
      }

      return {
        valid: true,
        nameId,
        attributes: Object.freeze(attributes),
        ...(sessionIndex !== undefined ? { sessionIndex } : {})
      };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      return { valid: false, error: `SAML validation failed: ${message}` };
    }
  }

  private extractTag(xml: string, tagName: string): string | undefined {
    const regex = new RegExp(`<${tagName}[^>]*>([^<]*)<\\/${tagName}>`);
    const match = xml.match(regex);
    return match?.[1];
  }

  private extractAttribute(xml: string, attributeName: string): string | undefined {
    const regex = new RegExp(`${attributeName}="([^"]*)"`);
    const match = xml.match(regex);
    return match?.[1];
  }
}

// ---------------------------------------------------------------------------
// SAML Provider
// ---------------------------------------------------------------------------

export class SamlProvider extends SsoAuthenticator {
  public override readonly name = "saml";
  protected override readonly providerType = "saml";

  private readonly config: SamlConfig;
  private readonly validator: SamlTokenValidator;

  public constructor(
    config: SamlConfig,
    eventBus: EventBus<SecurityEventMap> | undefined = undefined,
    validator?: SamlTokenValidator
  ) {
    super(eventBus);
    this.config = config;
    this.validator = validator ?? new DefaultSamlValidator(config);
  }

  public async authenticate(credentials: AuthCredentials): Promise<AuthResult> {
    if (credentials.type !== "saml") {
      return {
        status: "failed",
        failureCode: "INVALID_TOKEN",
        failureReason: "Invalid credential type for SAML provider"
      };
    }

    try {
      const result = await this.validator.validate(credentials.samlResponse);

      if (!result.valid) {
        await this.publishFailure(undefined, "INVALID_TOKEN", result.error ?? "SAML validation failed");
        return {
          status: "failed",
          failureCode: "INVALID_TOKEN",
          failureReason: result.error ?? "SAML validation failed"
        };
      }

      const identity = this.mapToIdentity(result);
      await this.publishSuccess(identity);

      return { status: "authenticated", identity };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      await this.publishFailure(undefined, "INVALID_TOKEN", `SAML authentication failed: ${message}`);
      return {
        status: "failed",
        failureCode: "INVALID_TOKEN",
        failureReason: `SAML authentication failed: ${message}`
      };
    }
  }

  // -----------------------------------------------------------------------
  // Mapping
  // -----------------------------------------------------------------------

  private mapToIdentity(result: SamlValidationResult): AuthIdentity {
    const attributes = result.attributes ?? {};
    const roles = this.extractRoles(attributes);
    const metadata: Record<string, string> = { ...attributes };

    return {
      id: result.nameId ?? "unknown",
      type: "api",
      roles,
      metadata: Object.freeze(metadata)
    };
  }

  private extractRoles(attributes: Readonly<Record<string, string>>): readonly string[] {
    // Look for role-related attributes
    const roleKeys = ["role", "roles", "groups", "memberOf", "group"];
    for (const key of roleKeys) {
      const value = attributes[key];
      if (value !== undefined) {
        // Handle comma-separated or array values
        if (value.includes(",")) {
          return value.split(",").map((r) => r.trim()).filter((r) => r.length > 0);
        }
        return [value];
      }
    }
    return ["developer"];
  }
}
