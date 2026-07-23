// ---------------------------------------------------------------------------
// Tenant
// ---------------------------------------------------------------------------

export type TenantStatus = "active" | "suspended" | "deleted";

export interface TenantRateLimits {
  readonly requestsPerMinute?: number;
  readonly tokensPerMinute?: number;
  readonly dailyRequestCap?: number;
}

export interface TenantQuotas {
  readonly maxTokensPerDay?: number;
  readonly maxRequestsPerDay?: number;
  readonly maxTokensPerMonth?: number;
}

export interface TenantConfig {
  readonly rateLimits: TenantRateLimits;
  readonly quotas: TenantQuotas;
  readonly allowedProviders: readonly string[];
  readonly maxWorkspaces: number;
}

export interface Tenant {
  readonly id: string;
  readonly name: string;
  readonly status: TenantStatus;
  readonly createdAt: string;
  readonly config: TenantConfig;
}

// ---------------------------------------------------------------------------
// Workspace
// ---------------------------------------------------------------------------

export type WorkspaceStatus = "active" | "suspended" | "deleted";

export interface Workspace {
  readonly id: string;
  readonly tenantId: string;
  readonly name: string;
  readonly status: WorkspaceStatus;
  readonly apiKeyRef: string;
  readonly createdAt: string;
}

// ---------------------------------------------------------------------------
// Tenant Resolution
// ---------------------------------------------------------------------------

export type TenantResolutionSource = "header" | "jwt" | "subdomain";

export interface TenantResolution {
  readonly source: TenantResolutionSource;
  readonly tenantId: string;
}

// ---------------------------------------------------------------------------
// Error types
// ---------------------------------------------------------------------------

export type TenantErrorCode =
  | "TENANT_NOT_FOUND"
  | "TENANT_ALREADY_EXISTS"
  | "TENANT_SUSPENDED"
  | "TENANT_LIMIT_REACHED"
  | "WORKSPACE_NOT_FOUND"
  | "WORKSPACE_ALREADY_EXISTS"
  | "WORKSPACE_SUSPENDED"
  | "WORKSPACE_LIMIT_REACHED";

export interface TenantError {
  readonly code: TenantErrorCode;
  readonly message: string;
}

// ---------------------------------------------------------------------------
// Error factories
// ---------------------------------------------------------------------------

export function tenantNotFound(tenantId: string): TenantError {
  return {
    code: "TENANT_NOT_FOUND",
    message: `Tenant not found: ${tenantId}`
  };
}

export function tenantAlreadyExists(tenantId: string): TenantError {
  return {
    code: "TENANT_ALREADY_EXISTS",
    message: `Tenant already exists: ${tenantId}`
  };
}

export function tenantSuspended(tenantId: string): TenantError {
  return {
    code: "TENANT_SUSPENDED",
    message: `Tenant is suspended: ${tenantId}`
  };
}

export function tenantLimitReached(tenantId: string): TenantError {
  return {
    code: "TENANT_LIMIT_REACHED",
    message: `Tenant limit reached for: ${tenantId}`
  };
}

export function workspaceNotFound(workspaceId: string): TenantError {
  return {
    code: "WORKSPACE_NOT_FOUND",
    message: `Workspace not found: ${workspaceId}`
  };
}

export function workspaceAlreadyExists(workspaceId: string): TenantError {
  return {
    code: "WORKSPACE_ALREADY_EXISTS",
    message: `Workspace already exists: ${workspaceId}`
  };
}

export function workspaceSuspended(workspaceId: string): TenantError {
  return {
    code: "WORKSPACE_SUSPENDED",
    message: `Workspace is suspended: ${workspaceId}`
  };
}

export function workspaceLimitReached(tenantId: string): TenantError {
  return {
    code: "WORKSPACE_LIMIT_REACHED",
    message: `Workspace limit reached for tenant: ${tenantId}`
  };
}

// ---------------------------------------------------------------------------
// Default config
// ---------------------------------------------------------------------------

export const DEFAULT_TENANT_CONFIG: TenantConfig = Object.freeze({
  rateLimits: Object.freeze({
    requestsPerMinute: 60,
    tokensPerMinute: 100_000
  }),
  quotas: Object.freeze({
    maxTokensPerDay: 1_000_000,
    maxRequestsPerDay: 10_000
  }),
  allowedProviders: Object.freeze(["openai", "anthropic", "google"]),
  maxWorkspaces: 10
});
