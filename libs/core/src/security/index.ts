/**
 * Security module — enterprise-grade authentication, authorization,
 * rate limiting, quota management, and audit logging.
 */

// Types
export type {
  KeyType,
  ApiKeyCredentials,
  JwtCredentials,
  OAuth2Credentials,
  LdapCredentials,
  SamlCredentials,
  OidcCredentials,
  AuthCredentials,
  AuthResultStatus,
  AuthResult,
  AuthFailureCode,
  AuthIdentity,
  Permission,
  RoleName,
  Role,
  AuthorizationResult,
  SecurityConfig,
  ApiKeyConfig,
  ApiKeyEntry,
  JwtConfig,
  RbacConfig,
  RateLimitingConfig,
  RateLimitRule,
  RedisConfig,
  QuotaConfig,
  QuotaLimit,
  QuotaScope,
  QuotaWindow,
  MfaMethod,
  MfaConfig,
  MfaStatus,
  MfaChallenge,
  OAuth2ProviderConfig,
  OidcConfig,
  SamlConfig,
  LdapConfig,
  AbacConditionType,
  AbacOperator,
  AbacCondition,
  AbacPolicy,
  Session,
  SessionConfig,
  RefreshToken,
  TokenPair,
  RefreshTokenConfig,
  RoleDefinition,
  RoleError,
  RoleAssignment,
  PermissionMatrix
} from "./types.js";

export { DEFAULT_ROLES, DEFAULT_RBAC_CONFIG } from "./types.js";

// Events
export type {
  AuthenticationSucceededPayload,
  AuthenticationFailedPayload,
  PermissionDeniedPayload,
  QuotaExceededPayload,
  RateLimitExceededPayload,
  TokenExpiredPayload,
  InvalidSignaturePayload,
  SecurityAuditEventPayload,
  SessionCreatedPayload,
  SessionRefreshedPayload,
  SessionInvalidatedPayload,
  RefreshTokenRotatedPayload,
  RefreshTokenReuseDetectedPayload,
  MfaSetupPayload,
  MfaVerifiedPayload,
  MfaFailedPayload,
  MfaDisabledPayload,
  AuthProviderAuditPayload,
  RoleAssignedPayload,
  RoleRevokedPayload,
  SecurityEventMap
} from "./events.js";

// Authentication
export type { Authenticator } from "./authenticator.js";
export {
  AuthenticationPipeline,
  ApiKeyAuthenticator,
  JwtAuthenticator,
  OAuth2Authenticator,
  SsoAuthenticator
} from "./authenticator.js";

// Authorization
export type { AuthorizationContext } from "./rbac.js";
export { Authorizer } from "./rbac.js";

// Rate Limiting
export type { RateLimitResult, RateLimiter, RedisClient } from "./rate-limiter.js";
export {
  RateLimiterMiddleware,
  InMemoryRateLimiter,
  TokenBucketRateLimiter,
  RedisRateLimiter,
  ConcurrentRequestLimiter
} from "./rate-limiter.js";

// Quota Management
export type { QuotaCheckResult } from "./quota-manager.js";
export { QuotaManager } from "./quota-manager.js";

// Audit Logging
export type { AuditEntry, AuditFilter, AuditStore } from "./audit-log.js";
export { InMemoryAuditStore, AuditLogger } from "./audit-log.js";

// OAuth2 Provider
export { OAuth2Provider } from "./oauth2-provider.js";

// OIDC Provider
export { OidcProvider } from "./oidc-provider.js";

// SAML Provider
export { SamlProvider } from "./saml-provider.js";
export type { SamlTokenValidator, SamlValidationResult } from "./saml-provider.js";

// LDAP Provider
export { LdapProvider } from "./ldap-provider.js";
export type { LdapClient, LdapSearchOptions, LdapSearchResult, LdapEntry, LdapRoleMapping } from "./ldap-provider.js";

// ABAC Engine
export { AbacEngine } from "./abac.js";
export type { AbacContext, AuthorizationResult as AbacAuthorizationResult } from "./abac.js";

// Session Management
export { SessionManager } from "./session.js";
export { InMemorySessionStore } from "./session-store.js";
export type { SessionStore } from "./session-store.js";

// Refresh Token Management
export { RefreshTokenManager } from "./refresh-tokens.js";
export { InMemoryRefreshTokenStore } from "./refresh-token-store.js";
export type { RefreshTokenStore } from "./refresh-token-store.js";

// Token Utilities
export {
  generateRefreshToken,
  generateSessionId,
  generateChallengeId,
  generateId,
  hashToken,
  validateTokenHash,
  generateBackupCodes
} from "./tokens.js";

// TOTP
export { TotpManager } from "./totp.js";
export type { TotpConfig, TotpSecret } from "./totp.js";

// MFA
export { MfaManager } from "./mfa.js";
export { InMemoryMfaStore } from "./mfa-store.js";
export type { MfaStore, MfaRecord } from "./mfa-store.js";

// Role Management
export { RoleManager } from "./role-manager.js";
export type { RoleError as RoleManagerError } from "./role-manager.js";

// Permission Matrix
export { PermissionMatrixManager } from "./permission-matrix.js";
export type { PermissionMatrix as PermissionMatrixType } from "./permission-matrix.js";
