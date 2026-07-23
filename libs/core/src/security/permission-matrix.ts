/**
 * Permission Matrix — comprehensive permission management with
 * role-based aggregation and inheritance support.
 */

import type { Permission } from "./types.js";
import type { RoleManager } from "./role-manager.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export interface PermissionMatrix {
  readonly roles: Readonly<Record<string, readonly Permission[]>>;
  readonly customPermissions: readonly Permission[];
  readonly effectivePermissions: Readonly<Record<string, readonly Permission[]>>;
}

// ---------------------------------------------------------------------------
// Permission Matrix Manager
// ---------------------------------------------------------------------------

export class PermissionMatrixManager {
  private readonly roleManager: RoleManager;
  private readonly customPermissions: Set<Permission>;

  public constructor(roleManager: RoleManager) {
    this.roleManager = roleManager;
    this.customPermissions = new Set();
  }

  /**
   * Get the full permission matrix with inherited permissions.
   */
  public async getMatrix(): Promise<PermissionMatrix> {
    const roles = await this.roleManager.listRoles();
    const rolesPermissions: Record<string, readonly Permission[]> = {};

    // Compute effective permissions for each role
    for (const role of roles) {
      const permissions = await this.roleManager.getPermissionsForRole(role.name);
      rolesPermissions[role.name] = permissions;
    }

    // Compute effective permissions per role (with inheritance)
    const effectivePermissions: Record<string, readonly Permission[]> = {};
    for (const role of roles) {
      effectivePermissions[role.name] = await this.computeEffectivePermissions(
        role.name
      );
    }

    return {
      roles: rolesPermissions,
      customPermissions: [...this.customPermissions],
      effectivePermissions
    };
  }

  /**
   * Get effective permissions for a specific identity
   * based on their assigned roles.
   */
  public async getEffectivePermissions(
    identityId: string
  ): Promise<readonly Permission[]> {
    const assignments = await this.roleManager.getRolesForIdentity(identityId);
    const permissions = new Set<Permission>();

    // Aggregate permissions from all assigned roles
    for (const assignment of assignments) {
      const rolePermissions = await this.roleManager.getPermissionsForRole(
        assignment.roleName
      );
      for (const perm of rolePermissions) {
        permissions.add(perm);
      }
    }

    // Add custom permissions
    for (const perm of this.customPermissions) {
      permissions.add(perm);
    }

    return [...permissions];
  }

  /**
   * Add a custom permission (not tied to any role).
   */
  public async addCustomPermission(permission: Permission): Promise<void> {
    this.customPermissions.add(permission);
  }

  /**
   * Remove a custom permission.
   */
  public async removeCustomPermission(permission: Permission): Promise<void> {
    this.customPermissions.delete(permission);
  }

  /**
   * Grant a permission to a role.
   */
  public async grantPermission(
    roleName: string,
    permission: Permission
  ): Promise<void> {
    const role = await this.roleManager.getRole(roleName);
    if (role === undefined) return;

    // Immutability: create new permissions array
    const updatedPermissions = [...role.permissions, permission];
    await this.roleManager.updateRole(roleName, {
      permissions: updatedPermissions
    });
  }

  /**
   * Revoke a permission from a role.
   */
  public async revokePermission(
    roleName: string,
    permission: Permission
  ): Promise<void> {
    const role = await this.roleManager.getRole(roleName);
    if (role === undefined) return;

    // Immutability: create new permissions array without the revoked permission
    const updatedPermissions = role.permissions.filter((p) => p !== permission);
    await this.roleManager.updateRole(roleName, {
      permissions: updatedPermissions
    });
  }

  /**
   * Get permissions grouped by category.
   */
  public async getPermissionsByCategory(): Promise<
    Readonly<Record<string, readonly Permission[]>>
  > {
    const matrix = await this.getMatrix();
    const categories: Record<string, Permission[]> = {};

    // Group all permissions by category
    const allPermissions = new Set<Permission>();

    // Add from roles
    for (const permissions of Object.values(matrix.effectivePermissions)) {
      for (const perm of permissions) {
        allPermissions.add(perm);
      }
    }

    // Add custom permissions
    for (const perm of matrix.customPermissions) {
      allPermissions.add(perm);
    }

    // Categorize permissions
    for (const perm of allPermissions) {
      const category = this.getCategoryFromPermission(perm);
      if (categories[category] === undefined) {
        categories[category] = [];
      }
      categories[category].push(perm);
    }

    // Freeze the result
    const result: Record<string, readonly Permission[]> = {};
    for (const [key, value] of Object.entries(categories)) {
      result[key] = value;
    }

    return result;
  }

  // -----------------------------------------------------------------------
  // Private helpers
  // -----------------------------------------------------------------------

  private async computeEffectivePermissions(
    roleName: string
  ): Promise<readonly Permission[]> {
    const role = await this.roleManager.getRole(roleName);
    if (role === undefined) return [];

    const permissions = new Set<Permission>(role.permissions);

    // Recursively add inherited permissions
    if (role.inheritsFrom !== undefined) {
      for (const parentRole of role.inheritsFrom) {
        const parentPermissions = await this.computeEffectivePermissions(
          parentRole
        );
        for (const perm of parentPermissions) {
          permissions.add(perm);
        }
      }
    }

    return [...permissions];
  }

  private getCategoryFromPermission(permission: Permission): string {
    // Extract category from permission string (e.g., "chat:create" -> "chat")
    const parts = permission.split(":");
    return parts[0] ?? "unknown";
  }
}
