// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type {
  Tenant,
  TenantStatus,
  TenantConfig,
  TenantRateLimits,
  TenantQuotas,
  Workspace,
  WorkspaceStatus,
  TenantResolution,
  TenantResolutionSource,
  TenantError,
  TenantErrorCode
} from "./types.js";

export {
  DEFAULT_TENANT_CONFIG,
  tenantNotFound,
  tenantAlreadyExists,
  tenantSuspended,
  tenantLimitReached,
  workspaceNotFound,
  workspaceAlreadyExists,
  workspaceSuspended,
  workspaceLimitReached
} from "./types.js";

// ---------------------------------------------------------------------------
// TenantManager
// ---------------------------------------------------------------------------

export { TenantManager } from "./tenant-manager.js";
export type { TenantManagerOptions, TenantReadModel } from "./tenant-manager.js";

// ---------------------------------------------------------------------------
// WorkspaceManager
// ---------------------------------------------------------------------------

export { WorkspaceManager } from "./workspace-manager.js";
export type { WorkspaceManagerOptions, WorkspaceReadModel } from "./workspace-manager.js";

// ---------------------------------------------------------------------------
// TenantResolver
// ---------------------------------------------------------------------------

export { TenantResolver } from "./tenant-resolver.js";
