/**
 * Security event definitions for authentication, authorization, and audit.
 */

import type { DomainEvent } from "../domain/events/index.js";
import type { AuthFailureCode, AuthIdentity, MfaMethod, Permission } from "./types.js";

// ---------------------------------------------------------------------------
// Event payloads
// ---------------------------------------------------------------------------

export interface AuthenticationSucceededPayload {
  readonly identityId: string;
  readonly identityType: string;
  readonly tenantId?: string;
  readonly workspaceId?: string;
  readonly method: string;
  readonly timestamp: string;
}

export interface AuthenticationFailedPayload {
  readonly identityId?: string;
  readonly failureCode: AuthFailureCode;
  readonly failureReason: string;
  readonly method: string;
  readonly timestamp: string;
}

export interface PermissionDeniedPayload {
  readonly identityId: string;
  readonly identityType: string;
  readonly requiredPermission: Permission;
  readonly resource: string;
  readonly reason: string;
  readonly timestamp: string;
}

export interface QuotaExceededPayload {
  readonly identityId: string;
  readonly scope: string;
  readonly scopeId?: string;
  readonly window: string;
  readonly limit: number;
  readonly current: number;
  readonly timestamp: string;
}

export interface RateLimitExceededPayload {
  readonly identityId?: string;
  readonly clientKey: string;
  readonly rule: string;
  readonly maxRequests: number;
  readonly windowMs: number;
  readonly timestamp: string;
}

export interface TokenExpiredPayload {
  readonly identityId?: string;
  readonly tokenType: string;
  readonly expiredAt: string;
  readonly timestamp: string;
}

export interface InvalidSignaturePayload {
  readonly identityId?: string;
  readonly reason: string;
  readonly keyType?: string;
  readonly timestamp: string;
}

export interface SecurityAuditEventPayload {
  readonly eventType: string;
  readonly identityId?: string;
  readonly action: string;
  readonly resource: string;
  readonly outcome: "success" | "failure";
  readonly details?: string;
  readonly timestamp: string;
}

// ---------------------------------------------------------------------------
// Session event payloads
// ---------------------------------------------------------------------------

export interface SessionCreatedPayload {
  readonly sessionId: string;
  readonly identityId: string;
  readonly tenantId?: string;
  readonly mfaVerified: boolean;
  readonly timestamp: string;
}

export interface SessionRefreshedPayload {
  readonly sessionId: string;
  readonly identityId: string;
  readonly timestamp: string;
}

export interface SessionInvalidatedPayload {
  readonly sessionId: string;
  readonly identityId: string;
  readonly reason: string;
  readonly timestamp: string;
}

// ---------------------------------------------------------------------------
// Refresh token event payloads
// ---------------------------------------------------------------------------

export interface RefreshTokenRotatedPayload {
  readonly oldTokenId: string;
  readonly newTokenId: string;
  readonly identityId: string;
  readonly sessionId: string;
  readonly timestamp: string;
}

export interface RefreshTokenReuseDetectedPayload {
  readonly tokenId: string;
  readonly identityId: string;
  readonly familyId: string;
  readonly timestamp: string;
}

// ---------------------------------------------------------------------------
// MFA event payloads
// ---------------------------------------------------------------------------

export interface MfaSetupPayload {
  readonly identityId: string;
  readonly method: MfaMethod;
  readonly timestamp: string;
}

export interface MfaVerifiedPayload {
  readonly identityId: string;
  readonly method: MfaMethod;
  readonly timestamp: string;
}

export interface MfaFailedPayload {
  readonly identityId: string;
  readonly method: MfaMethod;
  readonly reason: string;
  readonly timestamp: string;
}

export interface MfaDisabledPayload {
  readonly identityId: string;
  readonly timestamp: string;
}

// ---------------------------------------------------------------------------
// Auth provider audit payloads
// ---------------------------------------------------------------------------

export interface AuthProviderAuditPayload {
  readonly eventType: "auth.oauth2" | "auth.oidc" | "auth.saml" | "auth.ldap";
  readonly identityId?: string;
  readonly success: boolean;
  readonly error?: string;
  readonly timestamp: string;
}

// ---------------------------------------------------------------------------
// Role event payloads
// ---------------------------------------------------------------------------

export interface RoleAssignedPayload {
  readonly identityId: string;
  readonly roleName: string;
  readonly scope: string;
  readonly scopeId?: string;
  readonly assignedBy?: string;
  readonly timestamp: string;
}

export interface RoleRevokedPayload {
  readonly identityId: string;
  readonly roleName: string;
  readonly scope: string;
  readonly scopeId?: string;
  readonly timestamp: string;
}

// ---------------------------------------------------------------------------
// Security event map extension
// ---------------------------------------------------------------------------

export interface SecurityEventMap {
  readonly AuthenticationSucceeded: DomainEvent<
    "AuthenticationSucceeded",
    AuthenticationSucceededPayload
  >;
  readonly AuthenticationFailed: DomainEvent<
    "AuthenticationFailed",
    AuthenticationFailedPayload
  >;
  readonly PermissionDenied: DomainEvent<
    "PermissionDenied",
    PermissionDeniedPayload
  >;
  readonly QuotaExceeded: DomainEvent<
    "QuotaExceeded",
    QuotaExceededPayload
  >;
  readonly RateLimitExceeded: DomainEvent<
    "RateLimitExceeded",
    RateLimitExceededPayload
  >;
  readonly TokenExpired: DomainEvent<
    "TokenExpired",
    TokenExpiredPayload
  >;
  readonly InvalidSignature: DomainEvent<
    "InvalidSignature",
    InvalidSignaturePayload
  >;
  readonly SecurityAuditEvent: DomainEvent<
    "SecurityAuditEvent",
    SecurityAuditEventPayload
  >;
  readonly SessionCreated: DomainEvent<
    "SessionCreated",
    SessionCreatedPayload
  >;
  readonly SessionRefreshed: DomainEvent<
    "SessionRefreshed",
    SessionRefreshedPayload
  >;
  readonly SessionInvalidated: DomainEvent<
    "SessionInvalidated",
    SessionInvalidatedPayload
  >;
  readonly RefreshTokenRotated: DomainEvent<
    "RefreshTokenRotated",
    RefreshTokenRotatedPayload
  >;
  readonly RefreshTokenReuseDetected: DomainEvent<
    "RefreshTokenReuseDetected",
    RefreshTokenReuseDetectedPayload
  >;
  readonly MfaSetup: DomainEvent<
    "MfaSetup",
    MfaSetupPayload
  >;
  readonly MfaVerified: DomainEvent<
    "MfaVerified",
    MfaVerifiedPayload
  >;
  readonly MfaFailed: DomainEvent<
    "MfaFailed",
    MfaFailedPayload
  >;
  readonly MfaDisabled: DomainEvent<
    "MfaDisabled",
    MfaDisabledPayload
  >;
  readonly AuthProviderAudit: DomainEvent<
    "AuthProviderAudit",
    AuthProviderAuditPayload
  >;
  readonly RoleAssigned: DomainEvent<
    "RoleAssigned",
    RoleAssignedPayload
  >;
  readonly RoleRevoked: DomainEvent<
    "RoleRevoked",
    RoleRevokedPayload
  >;
}
