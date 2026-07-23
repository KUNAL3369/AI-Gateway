/**
 * Role-Based Access Control (RBAC) with workspace and project isolation.
 *
 * The Authorizer checks whether an authenticated identity has the required
 * permissions, and enforces workspace/project scoping.
 */

import { randomUUID } from "node:crypto";
import type { EventBus } from "../application/ports/event-bus.js";
import type {
  AuthIdentity,
  AuthorizationResult,
  Permission,
  RbacConfig,
  RoleName
} from "./types.js";
import { DEFAULT_RBAC_CONFIG } from "./types.js";
import type { SecurityEventMap } from "./events.js";
import type { AbacEngine } from "./abac.js";

// ---------------------------------------------------------------------------
// Authorization context
// ---------------------------------------------------------------------------

export interface AuthorizationContext {
  readonly identity: AuthIdentity;
  readonly requiredPermission: Permission;
  readonly resource: string;
  readonly workspaceId?: string;
  readonly projectId?: string;
  // ABAC fields
  readonly clientIp?: string;
  readonly resourceAttributes?: Readonly<Record<string, string | number | boolean>>;
}

// ---------------------------------------------------------------------------
// Authorizer
// ---------------------------------------------------------------------------

export class Authorizer {
  private readonly config: RbacConfig;
  private readonly eventBus: EventBus<SecurityEventMap> | undefined;
  private readonly abacEngine: AbacEngine | undefined;

  public constructor(
    config?: Partial<RbacConfig>,
    eventBus: EventBus<SecurityEventMap> | undefined = undefined,
    abacEngine?: AbacEngine
  ) {
    this.config = {
      ...DEFAULT_RBAC_CONFIG,
      ...config,
      roles: {
        ...DEFAULT_RBAC_CONFIG.roles,
        ...(config?.roles ?? {})
      }
    };
    this.eventBus = eventBus;
    this.abacEngine = abacEngine;
  }

  /**
   * Check whether an identity is authorized to perform an action.
   */
  public async authorize(context: AuthorizationContext): Promise<AuthorizationResult> {
    if (!this.config.enabled) {
      // RBAC disabled — still run ABAC if configured
      if (this.abacEngine !== undefined) {
        return this.runAbac(context);
      }
      return { authorized: true };
    }

    const { identity, requiredPermission, resource, workspaceId, projectId } = context;

    // Check workspace isolation
    if (workspaceId !== undefined && identity.workspaceId !== undefined) {
      if (identity.workspaceId !== workspaceId) {
        await this.publishDenied(identity, requiredPermission, resource, "Workspace access denied");
        return {
          authorized: false,
          reason: "Workspace access denied",
          requiredPermissions: [requiredPermission]
        };
      }
    }

    // Check project isolation
    if (projectId !== undefined && identity.projectId !== undefined) {
      if (identity.projectId !== projectId) {
        await this.publishDenied(identity, requiredPermission, resource, "Project access denied");
        return {
          authorized: false,
          reason: "Project access denied",
          requiredPermissions: [requiredPermission]
        };
      }
    }

    // Check all roles the identity has
    const allowed = identity.roles.some((roleName) => {
      const role = this.config.roles[roleName as RoleName];
      if (role === undefined) return false;
      return role.permissions.includes(requiredPermission);
    });

    if (!allowed) {
      await this.publishDenied(identity, requiredPermission, resource, "Insufficient permissions");
      return {
        authorized: false,
        reason: "Insufficient permissions",
        requiredPermissions: [requiredPermission]
      };
    }

    // RBAC allows — run ABAC as post-check if configured
    if (this.abacEngine !== undefined) {
      return this.runAbac(context);
    }

    return { authorized: true };
  }

  /**
   * Run ABAC evaluation as a post-RBAC check.
   * Extracts the action from the permission string (e.g. "chat:create" → "create").
   */
  private async runAbac(context: AuthorizationContext): Promise<AuthorizationResult> {
    if (this.abacEngine === undefined) {
      return { authorized: true };
    }

    const action = context.requiredPermission.split(":")[1] ?? context.requiredPermission;

    const abacContext: import("./abac.js").AbacContext = {
      identity: context.identity,
      resource: context.resource,
      action,
      timestamp: new Date(),
      ...(context.clientIp !== undefined ? { clientIp: context.clientIp } : {}),
      ...(context.resourceAttributes !== undefined ? { resourceAttributes: context.resourceAttributes } : {})
    };

    const abacResult = await this.abacEngine.evaluate(abacContext);

    if (!abacResult.authorized) {
      await this.publishDenied(
        context.identity,
        context.requiredPermission,
        context.resource,
        abacResult.reason ?? "ABAC denied"
      );
    }

    const result: AuthorizationResult = {
      authorized: abacResult.authorized,
      ...(abacResult.reason !== undefined ? { reason: abacResult.reason } : {}),
      ...(abacResult.policyId !== undefined ? { policyId: abacResult.policyId } : {}),
      ...(abacResult.matchedConditions !== undefined ? { matchedConditions: abacResult.matchedConditions } : {})
    };

    return result;
  }

  /**
   * Check if a role has a specific permission.
   */
  public roleHasPermission(roleName: RoleName, permission: Permission): boolean {
    const role = this.config.roles[roleName];
    if (role === undefined) return false;
    return role.permissions.includes(permission);
  }

  /**
   * Get all permissions for a set of roles.
   */
  public getPermissions(roles: readonly string[]): readonly Permission[] {
    const permissions = new Set<Permission>();
    for (const roleName of roles) {
      const role = this.config.roles[roleName as RoleName];
      if (role !== undefined) {
        for (const permission of role.permissions) {
          permissions.add(permission);
        }
      }
    }
    return [...permissions];
  }

  /**
   * Get the role configuration.
   */
  public getConfig(): RbacConfig {
    return { ...this.config };
  }

  private async publishDenied(
    identity: AuthIdentity,
    permission: Permission,
    resource: string,
    reason: string
  ): Promise<void> {
    if (this.eventBus === undefined) return;
    await this.eventBus.publish({
      id: randomUUID(),
      name: "PermissionDenied",
      occurredAt: new Date(),
      payload: {
        identityId: identity.id,
        identityType: identity.type,
        requiredPermission: permission,
        resource,
        reason,
        timestamp: new Date().toISOString()
      }
    } as SecurityEventMap["PermissionDenied"]);
  }
}
