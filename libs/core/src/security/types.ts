/**
 * Core security types for authentication, authorization, and audit.
 */

// ---------------------------------------------------------------------------
// Authentication types
// ---------------------------------------------------------------------------

export type KeyType = "api" | "workspace" | "project";

export interface ApiKeyCredentials {
  readonly type: "api_key";
  readonly key: string;
  readonly keyType: KeyType;
  readonly tenantId?: string;
}

export interface JwtCredentials {
  readonly type: "jwt";
  readonly token: string;
  readonly payload: Record<string, unknown>;
}

export interface OAuth2Credentials {
  readonly type: "oauth2";
  readonly token: string;
  readonly provider: string;
  readonly scopes: readonly string[];
}

export interface LdapCredentials {
  readonly type: "ldap";
  readonly username: string;
  readonly password: string;
}

export interface SamlCredentials {
  readonly type: "saml";
  readonly samlResponse: string;
  readonly relayState?: string;
}

export interface OidcCredentials {
  readonly type: "oidc";
  readonly idToken: string;
  readonly accessToken?: string;
  readonly code?: string;
  readonly state?: string;
}

export type AuthCredentials = ApiKeyCredentials | JwtCredentials | OAuth2Credentials | LdapCredentials | SamlCredentials | OidcCredentials;

export type AuthResultStatus = "authenticated" | "failed" | "expired";

export interface AuthResult {
  readonly status: AuthResultStatus;
  readonly identity?: AuthIdentity;
  readonly failureReason?: string;
  readonly failureCode?: AuthFailureCode;
}

export type AuthFailureCode =
  | "INVALID_KEY"
  | "EXPIRED_KEY"
  | "INVALID_TOKEN"
  | "EXPIRED_TOKEN"
  | "INVALID_SIGNATURE"
  | "KEY_REVOKED"
  | "TOKEN_REVOKED";

export interface AuthIdentity {
  readonly id: string;
  readonly type: KeyType;
  readonly tenantId?: string;
  readonly workspaceId?: string;
  readonly projectId?: string;
  readonly roles: readonly string[];
  readonly metadata: Readonly<Record<string, string>>;
  readonly mfaStatus?: MfaStatus;
}

// ---------------------------------------------------------------------------
// MFA types
// ---------------------------------------------------------------------------

export type MfaMethod = "totp" | "sms" | "email" | "webauthn" | "backup_codes";

export interface MfaConfig {
  readonly enabled: boolean;
  readonly requiredForRoles: readonly RoleName[];
  readonly allowedMethods: readonly MfaMethod[];
  readonly totpIssuer?: string;
  readonly totpPeriodSeconds?: number;
  readonly totpDigits?: number;
  readonly backupCodeCount?: number;
}

export interface MfaStatus {
  readonly identityId: string;
  readonly methods: readonly MfaMethod[];
  readonly verified: boolean;
  readonly lastVerifiedAt?: string;
  readonly backupCodesRemaining?: number;
}

export interface MfaChallenge {
  readonly challengeId: string;
  readonly method: MfaMethod;
  readonly expiresAt: string;
  readonly metadata?: Readonly<Record<string, string>>;
}

// ---------------------------------------------------------------------------
// OAuth2 Provider config
// ---------------------------------------------------------------------------

export interface OAuth2ProviderConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly tokenIntrospectionUrl: string;
  readonly userInfoUrl?: string;
  readonly scopes: readonly string[];
  readonly tokenEndpointAuthMethod?: "client_secret_basic" | "client_secret_post";
}

// ---------------------------------------------------------------------------
// OIDC Provider config
// ---------------------------------------------------------------------------

export interface OidcConfig {
  readonly issuer: string;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly discoveryUrl: string;
  readonly scopes: readonly string[];
  readonly validateIdToken?: boolean;
  readonly clockToleranceSeconds?: number;
}

// ---------------------------------------------------------------------------
// SAML Provider config
// ---------------------------------------------------------------------------

export interface SamlConfig {
  readonly entryPoint: string;
  readonly issuer: string;
  readonly callbackUrl: string;
  readonly wantAssertionsSigned: boolean;
  readonly wantAuthnResponseSigned: boolean;
  readonly certificate?: string;
}

// ---------------------------------------------------------------------------
// LDAP Provider config
// ---------------------------------------------------------------------------

export interface LdapConfig {
  readonly url: string;
  readonly bindDn: string;
  readonly bindPassword: string;
  readonly searchBase: string;
  readonly searchFilter: string;
  readonly groupSearchBase?: string;
  readonly groupSearchFilter?: string;
  readonly groupMemberAttribute?: string;
  readonly tls?: boolean;
}

// ---------------------------------------------------------------------------
// ABAC types
// ---------------------------------------------------------------------------

export type AbacConditionType = "time_of_day" | "day_of_week" | "ip_range" | "resource_owner" | "attribute";

export type AbacOperator = "eq" | "neq" | "gt" | "lt" | "gte" | "lte" | "in" | "not_in" | "contains";

export interface AbacCondition {
  readonly type: AbacConditionType;
  readonly attribute?: string;
  readonly operator?: AbacOperator;
  readonly value?: string | number | boolean | readonly string[];
  readonly startTime?: string;
  readonly endTime?: string;
  readonly days?: readonly string[];
  readonly ranges?: readonly string[];
  readonly ownerAttribute?: string;
}

export interface AbacPolicy {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly effect: "allow" | "deny";
  readonly priority: number;
  readonly conditions: readonly AbacCondition[];
}

// ---------------------------------------------------------------------------
// Session types
// ---------------------------------------------------------------------------

export interface Session {
  readonly id: string;
  readonly identityId: string;
  readonly tenantId?: string;
  readonly workspaceId?: string;
  readonly roles: readonly string[];
  readonly createdAt: string;
  readonly expiresAt: string;
  readonly lastAccessedAt: string;
  readonly metadata: Readonly<Record<string, string>>;
  readonly mfaVerified: boolean;
}

export interface SessionConfig {
  readonly maxSessionsPerUser: number;
  readonly sessionTimeoutMs: number;
  readonly absoluteTimeoutMs: number;
  readonly requireMfa: boolean;
}

// ---------------------------------------------------------------------------
// Refresh token types
// ---------------------------------------------------------------------------

export interface RefreshToken {
  readonly id: string;
  readonly sessionId: string;
  readonly identityId: string;
  readonly tokenHash: string;
  readonly expiresAt: string;
  readonly createdAt: string;
  readonly familyId: string;
  readonly revoked: boolean;
}

export interface TokenPair {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly expiresIn: number;
  readonly tokenType: "Bearer";
}

export interface RefreshTokenConfig {
  readonly accessTokenTtlMs: number;
  readonly refreshTokenTtlMs: number;
  readonly enableRotation: boolean;
  readonly maxRefreshTokensPerSession: number;
  readonly enableFamilyTracking: boolean;
}

// ---------------------------------------------------------------------------
// Role management types
// ---------------------------------------------------------------------------

export interface RoleDefinition {
  readonly name: string;
  readonly description: string;
  readonly permissions: readonly Permission[];
  readonly inheritsFrom?: readonly string[];
  readonly isSystem: boolean;
}

export interface RoleError {
  readonly code: "ROLE_NOT_FOUND" | "ROLE_EXISTS" | "CANNOT_DELETE_SYSTEM_ROLE" | "CANNOT_MODIFY_SYSTEM_ROLE" | "INVALID_PERMISSION" | "CIRCULAR_INHERITANCE";
  readonly message: string;
}

export interface RoleAssignment {
  readonly identityId: string;
  readonly roleName: string;
  readonly scope: "global" | "tenant" | "workspace";
  readonly scopeId?: string;
  readonly assignedAt: string;
  readonly assignedBy?: string;
}

// ---------------------------------------------------------------------------
// Permission matrix types
// ---------------------------------------------------------------------------

export interface PermissionMatrix {
  readonly roles: Readonly<Record<string, readonly Permission[]>>;
  readonly customPermissions: readonly Permission[];
  readonly effectivePermissions: Readonly<Record<string, readonly Permission[]>>;
}

// ---------------------------------------------------------------------------
// Authorization types
// ---------------------------------------------------------------------------

export type Permission =
  | "chat:create"
  | "chat:read"
  | "embeddings:create"
  | "models:list"
  | "admin:health"
  | "admin:metrics"
  | "admin:config"
  | "admin:reload"
  | "admin:manage"
  | "quotas:read"
  | "audit:read"
  | "keys:manage"
  | "workspace:manage"
  | "project:manage"
  | "content:read"
  | "content:write";

export type RoleName = "admin" | "workspace_admin" | "project_admin" | "developer" | "viewer";

export interface Role {
  readonly name: RoleName;
  readonly permissions: readonly Permission[];
  readonly description: string;
}

export interface AuthorizationResult {
  readonly authorized: boolean;
  readonly reason?: string;
  readonly requiredPermissions?: readonly Permission[];
  // ABAC enrichment fields (set when ABAC engine is active)
  readonly policyId?: string;
  readonly matchedConditions?: readonly string[];
}

// ---------------------------------------------------------------------------
// Security configuration
// ---------------------------------------------------------------------------

export interface SecurityConfig {
  readonly apiKeys?: ApiKeyConfig;
  readonly jwt?: JwtConfig;
  readonly rbac?: RbacConfig;
  readonly rateLimiting?: RateLimitingConfig;
  readonly quotas?: QuotaConfig;
  readonly oauth2?: OAuth2ProviderConfig;
  readonly oidc?: OidcConfig;
  readonly saml?: SamlConfig;
  readonly ldap?: LdapConfig;
  readonly mfa?: MfaConfig;
}

export interface ApiKeyConfig {
  readonly enabled: boolean;
  readonly keys: readonly ApiKeyEntry[];
}

export interface ApiKeyEntry {
  readonly id: string;
  readonly keyHash: string;
  readonly keyType: KeyType;
  readonly tenantId?: string;
  readonly workspaceId?: string;
  readonly projectId?: string;
  readonly roles: readonly RoleName[];
  readonly metadata?: Readonly<Record<string, string>>;
  readonly expiresAt?: string;
  readonly enabled: boolean;
}

export interface JwtConfig {
  readonly enabled: boolean;
  readonly issuer?: string;
  readonly audience?: string;
  readonly publicKey?: string;
  readonly jwksUrl?: string;
  readonly allowedAlgorithms?: readonly string[];
}

export interface RbacConfig {
  readonly enabled: boolean;
  readonly roles: Readonly<Record<RoleName, Role>>;
  readonly defaultRole: RoleName;
}

export interface RateLimitingConfig {
  readonly enabled: boolean;
  readonly strategy: "sliding_window" | "token_bucket";
  readonly global: RateLimitRule;
  readonly perKey?: RateLimitRule;
  readonly perWorkspace?: RateLimitRule;
  readonly endpoints?: Readonly<Record<string, RateLimitRule>>;
  readonly redis?: RedisConfig;
}

export interface RateLimitRule {
  readonly maxRequests: number;
  readonly windowMs: number;
  readonly burstMax?: number;
  readonly concurrency?: number;
}

export interface RedisConfig {
  readonly host: string;
  readonly port: number;
  readonly password?: string;
  readonly tls?: boolean;
  readonly keyPrefix?: string;
}

export interface QuotaConfig {
  readonly enabled: boolean;
  readonly limits: readonly QuotaLimit[];
}

export interface QuotaLimit {
  readonly id: string;
  readonly scope: QuotaScope;
  readonly scopeId?: string;
  readonly window: QuotaWindow;
  readonly maxValue: number;
  readonly currentValue?: number;
  readonly resetAt?: string;
}

export type QuotaScope = "global" | "key" | "workspace" | "project" | "provider" | "model";

export type QuotaWindow = "daily" | "monthly";

// ---------------------------------------------------------------------------
// Default roles
// ---------------------------------------------------------------------------

const ADMIN_ROLE: Role = {
  name: "admin",
  description: "Full access to all resources and configuration",
  permissions: [
    "chat:create", "chat:read",
    "embeddings:create",
    "models:list",
    "admin:health", "admin:metrics", "admin:config", "admin:reload",
    "quotas:read", "audit:read",
    "keys:manage", "workspace:manage", "project:manage"
  ]
};

const WORKSPACE_ADMIN_ROLE: Role = {
  name: "workspace_admin",
  description: "Full access within a workspace",
  permissions: [
    "chat:create", "chat:read",
    "embeddings:create",
    "models:list",
    "quotas:read",
    "project:manage"
  ]
};

const PROJECT_ADMIN_ROLE: Role = {
  name: "project_admin",
  description: "Full access within a project",
  permissions: [
    "chat:create", "chat:read",
    "embeddings:create",
    "models:list",
    "quotas:read"
  ]
};

const DEVELOPER_ROLE: Role = {
  name: "developer",
  description: "Can create chat completions and embeddings",
  permissions: [
    "chat:create", "chat:read",
    "embeddings:create",
    "models:list"
  ]
};

const VIEWER_ROLE: Role = {
  name: "viewer",
  description: "Read-only access to models",
  permissions: [
    "models:list"
  ]
};

export const DEFAULT_ROLES: Readonly<Record<RoleName, Role>> = {
  admin: ADMIN_ROLE,
  workspace_admin: WORKSPACE_ADMIN_ROLE,
  project_admin: PROJECT_ADMIN_ROLE,
  developer: DEVELOPER_ROLE,
  viewer: VIEWER_ROLE
};

export const DEFAULT_RBAC_CONFIG: RbacConfig = {
  enabled: true,
  roles: DEFAULT_ROLES,
  defaultRole: "developer"
};
