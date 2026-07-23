/**
 * Role Manager — dynamic role management with CRUD operations,
 * inheritance support, and system role protection.
 */

import { randomUUID } from "node:crypto";
import type { EventBus } from "../application/ports/event-bus.js";
import type {
  Permission,
  RoleDefinition,
  RoleAssignment,
  SecurityConfig
} from "./types.js";
import type { SecurityEventMap } from "./events.js";

// ---------------------------------------------------------------------------
// Role Error
// ---------------------------------------------------------------------------

export interface RoleError {
  readonly code:
    | "ROLE_NOT_FOUND"
    | "ROLE_EXISTS"
    | "CANNOT_DELETE_SYSTEM_ROLE"
    | "CANNOT_MODIFY_SYSTEM_ROLE"
    | "INVALID_PERMISSION"
    | "CIRCULAR_INHERITANCE";
  readonly message: string;
}

// ---------------------------------------------------------------------------
// Result type (inline to avoid circular imports)
// ---------------------------------------------------------------------------

interface SuccessResult<T> {
  readonly ok: true;
  readonly value: T;
}

interface ErrorResult<E> {
  readonly ok: false;
  readonly error: E;
}

type Result<T, E> = SuccessResult<T> | ErrorResult<E>;

function ok<T>(value: T): SuccessResult<T> {
  return { ok: true, value };
}

function err<E>(error: E): ErrorResult<E> {
  return { ok: false, error };
}

// ---------------------------------------------------------------------------
// System roles (cannot be modified or deleted)
// ---------------------------------------------------------------------------

const SYSTEM_ROLES: readonly string[] = [
  "admin",
  "developer",
  "viewer",
  "auditor"
];

// ---------------------------------------------------------------------------
// Role Manager
// ---------------------------------------------------------------------------

export class RoleManager {
  private readonly eventBus: EventBus<SecurityEventMap> | undefined;
  private readonly customRoles: Map<string, RoleDefinition>;
  private readonly roleAssignments: Map<string, RoleAssignment[]>;

  public constructor(eventBus?: EventBus<SecurityEventMap>) {
    this.eventBus = eventBus;
    this.customRoles = new Map();
    this.roleAssignments = new Map();
  }

  /**
   * Create a new custom role.
   */
  public async createRole(
    definition: Omit<RoleDefinition, "isSystem">
  ): Promise<Result<RoleDefinition, RoleError>> {
    // Check if role already exists
    if (this.isSystemRole(definition.name) || this.customRoles.has(definition.name)) {
      return err({
        code: "ROLE_EXISTS",
        message: `Role "${definition.name}" already exists`
      });
    }

    // Check for circular inheritance
    if (definition.inheritsFrom !== undefined) {
      const circular = await this.detectCircularInheritance(
        definition.name,
        definition.inheritsFrom
      );
      if (circular) {
        return err({
          code: "CIRCULAR_INHERITANCE",
          message: `Circular inheritance detected for role "${definition.name}"`
        });
      }
    }

    const role: RoleDefinition = {
      ...definition,
      isSystem: false
    };

    this.customRoles.set(role.name, role);

    // Publish event
    await this.publishRoleCreated(role);

    return ok(role);
  }

  /**
   * Update an existing custom role.
   */
  public async updateRole(
    name: string,
    updates: Partial<Pick<RoleDefinition, "description" | "permissions" | "inheritsFrom">>
  ): Promise<Result<RoleDefinition, RoleError>> {
    // System roles cannot be modified
    if (this.isSystemRole(name)) {
      return err({
        code: "CANNOT_MODIFY_SYSTEM_ROLE",
        message: `Cannot modify system role "${name}"`
      });
    }

    const existing = this.customRoles.get(name);
    if (existing === undefined) {
      return err({
        code: "ROLE_NOT_FOUND",
        message: `Role "${name}" not found`
      });
    }

    // Check for circular inheritance if inheritsFrom is being updated
    if (updates.inheritsFrom !== undefined) {
      const circular = await this.detectCircularInheritance(
        name,
        updates.inheritsFrom
      );
      if (circular) {
        return err({
          code: "CIRCULAR_INHERITANCE",
          message: `Circular inheritance detected for role "${name}"`
        });
      }
    }

    // Immutability: create new role object
    const updated: RoleDefinition = {
      ...existing,
      ...(updates.description !== undefined ? { description: updates.description } : {}),
      ...(updates.permissions !== undefined ? { permissions: updates.permissions } : {}),
      ...(updates.inheritsFrom !== undefined ? { inheritsFrom: updates.inheritsFrom } : {})
    };

    this.customRoles.set(name, updated);

    return ok(updated);
  }

  /**
   * Delete a custom role.
   */
  public async deleteRole(
    name: string
  ): Promise<Result<void, RoleError>> {
    // System roles cannot be deleted
    if (this.isSystemRole(name)) {
      return err({
        code: "CANNOT_DELETE_SYSTEM_ROLE",
        message: `Cannot delete system role "${name}"`
      });
    }

    if (!this.customRoles.has(name)) {
      return err({
        code: "ROLE_NOT_FOUND",
        message: `Role "${name}" not found`
      });
    }

    this.customRoles.delete(name);

    // Remove all assignments of this role
    for (const [identityId, assignments] of this.roleAssignments.entries()) {
      const filtered = assignments.filter((a) => a.roleName !== name);
      if (filtered.length === 0) {
        this.roleAssignments.delete(identityId);
      } else {
        this.roleAssignments.set(identityId, filtered);
      }
    }

    return ok(undefined);
  }

  /**
   * Get a role by name.
   */
  public async getRole(name: string): Promise<RoleDefinition | undefined> {
    if (this.isSystemRole(name)) {
      return {
        name,
        description: `System role: ${name}`,
        permissions: [],
        isSystem: true
      };
    }
    return this.customRoles.get(name);
  }

  /**
   * List all roles (system + custom).
   */
  public async listRoles(): Promise<readonly RoleDefinition[]> {
    const systemRoles: RoleDefinition[] = SYSTEM_ROLES.map((name) => ({
      name,
      description: `System role: ${name}`,
      permissions: [],
      isSystem: true
    }));

    return [...systemRoles, ...this.customRoles.values()];
  }

  /**
   * Assign a role to an identity.
   */
  public async assignRole(assignment: RoleAssignment): Promise<void> {
    const existing = this.roleAssignments.get(assignment.identityId) ?? [];

    // Check if already assigned
    const alreadyAssigned = existing.some(
      (a) =>
        a.roleName === assignment.roleName &&
        a.scope === assignment.scope &&
        a.scopeId === assignment.scopeId
    );

    if (alreadyAssigned) return;

    // Immutability: create new array
    const updated = [...existing, {
      ...assignment,
      assignedAt: new Date().toISOString()
    }];

    this.roleAssignments.set(assignment.identityId, updated);

    await this.publishRoleAssigned(assignment);
  }

  /**
   * Revoke a role from an identity.
   */
  public async revokeRole(
    identityId: string,
    roleName: string,
    scope: string,
    scopeId?: string
  ): Promise<void> {
    const existing = this.roleAssignments.get(identityId);
    if (existing === undefined) return;

    const filtered = existing.filter(
      (a) =>
        !(
          a.roleName === roleName &&
          a.scope === scope &&
          a.scopeId === scopeId
        )
    );

    if (filtered.length === 0) {
      this.roleAssignments.delete(identityId);
    } else {
      this.roleAssignments.set(identityId, filtered);
    }

    await this.publishRoleRevoked(identityId, roleName, scope, scopeId);
  }

  /**
   * Get all role assignments for an identity.
   */
  public async getRolesForIdentity(
    identityId: string
  ): Promise<readonly RoleAssignment[]> {
    return this.roleAssignments.get(identityId) ?? [];
  }

  /**
   * Get all identities with a specific role.
   */
  public async getIdentitiesWithRole(
    roleName: string
  ): Promise<readonly string[]> {
    const identities: string[] = [];

    for (const [identityId, assignments] of this.roleAssignments.entries()) {
      if (assignments.some((a) => a.roleName === roleName)) {
        identities.push(identityId);
      }
    }

    return identities;
  }

  /**
   * Get all permissions for a role, including inherited permissions.
   */
  public async getPermissionsForRole(
    roleName: string
  ): Promise<readonly Permission[]> {
    const role = await this.getRole(roleName);
    if (role === undefined) return [];

    const permissions = new Set<Permission>(role.permissions);

    // Add inherited permissions
    if (role.inheritsFrom !== undefined) {
      for (const parentRole of role.inheritsFrom) {
        const parentPermissions = await this.getPermissionsForRole(parentRole);
        for (const perm of parentPermissions) {
          permissions.add(perm);
        }
      }
    }

    return [...permissions];
  }

  // -----------------------------------------------------------------------
  // Private helpers
  // -----------------------------------------------------------------------

  private isSystemRole(name: string): boolean {
    return SYSTEM_ROLES.includes(name);
  }

  private async detectCircularInheritance(
    roleName: string,
    parents: readonly string[]
  ): Promise<boolean> {
    const visited = new Set<string>([roleName]);
    const queue = [...parents];

    while (queue.length > 0) {
      const current = queue.shift()!;
      if (visited.has(current)) return true;

      visited.add(current);

      const role = await this.getRole(current);
      if (role?.inheritsFrom !== undefined) {
        queue.push(...role.inheritsFrom);
      }
    }

    return false;
  }

  // -----------------------------------------------------------------------
  // Event publishing
  // -----------------------------------------------------------------------

  private async publishRoleCreated(role: RoleDefinition): Promise<void> {
    if (this.eventBus === undefined) return;

    await this.eventBus.publish({
      id: randomUUID(),
      name: "RoleAssigned",
      occurredAt: new Date(),
      payload: {
        identityId: "system",
        roleName: role.name,
        scope: "global",
        timestamp: new Date().toISOString()
      }
    } as SecurityEventMap["RoleAssigned"]);
  }

  private async publishRoleAssigned(assignment: RoleAssignment): Promise<void> {
    if (this.eventBus === undefined) return;

    await this.eventBus.publish({
      id: randomUUID(),
      name: "RoleAssigned",
      occurredAt: new Date(),
      payload: {
        identityId: assignment.identityId,
        roleName: assignment.roleName,
        scope: assignment.scope,
        timestamp: new Date().toISOString()
      }
    } as SecurityEventMap["RoleAssigned"]);
  }

  private async publishRoleRevoked(
    identityId: string,
    roleName: string,
    scope: string,
    scopeId?: string
  ): Promise<void> {
    if (this.eventBus === undefined) return;

    await this.eventBus.publish({
      id: randomUUID(),
      name: "RoleRevoked",
      occurredAt: new Date(),
      payload: {
        identityId,
        roleName,
        scope,
        ...(scopeId !== undefined ? { scopeId } : {}),
        timestamp: new Date().toISOString()
      }
    } as SecurityEventMap["RoleRevoked"]);
  }
}
