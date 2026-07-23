/**
 * Tests for Role Manager — CRUD, inheritance, prevent circular, system role protection.
 */

import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { RoleManager } from "./role-manager.js";
import { createInProcessEventBus } from "../application/ports/event-bus.js";
import type { RoleDefinition, RoleAssignment, Permission } from "./types.js";
import type { EventBus } from "../application/ports/event-bus.js";
import type { SecurityEventMap } from "./events.js";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("RoleManager", () => {
  let manager: RoleManager;
  let eventBus: EventBus<SecurityEventMap>;

  beforeEach(() => {
    eventBus = createInProcessEventBus<SecurityEventMap>();
    manager = new RoleManager(eventBus);
  });

  describe("createRole", () => {
    it("should create a new custom role", async () => {
      const definition: Omit<RoleDefinition, "isSystem"> = {
        name: "editor",
        description: "Can edit content",
        permissions: ["content:read", "content:write"] as Permission[]
      };

      const result = await manager.createRole(definition);

      assert.ok(result.ok);
      if (result.ok) {
        assert.equal(result.value.name, "editor");
        assert.equal(result.value.isSystem, false);
      }
    });

    it("should reject duplicate role names", async () => {
      const definition: Omit<RoleDefinition, "isSystem"> = {
        name: "editor",
        description: "Can edit content",
        permissions: []
      };

      await manager.createRole(definition);
      const result = await manager.createRole(definition);

      assert.ok(!result.ok);
      if (!result.ok) {
        assert.equal(result.error.code, "ROLE_EXISTS");
      }
    });

    it("should reject system role names", async () => {
      const definition: Omit<RoleDefinition, "isSystem"> = {
        name: "admin",
        description: "Admin role",
        permissions: []
      };

      const result = await manager.createRole(definition);

      assert.ok(!result.ok);
      if (!result.ok) {
        assert.equal(result.error.code, "ROLE_EXISTS");
      }
    });

    it("should detect circular inheritance", async () => {
      await manager.createRole({
        name: "role-a",
        description: "Role A",
        permissions: [],
        inheritsFrom: ["role-b"]
      });

      const result = await manager.createRole({
        name: "role-b",
        description: "Role B",
        permissions: [],
        inheritsFrom: ["role-a"]
      });

      assert.ok(!result.ok);
      if (!result.ok) {
        assert.equal(result.error.code, "CIRCULAR_INHERITANCE");
      }
    });
  });

  describe("updateRole", () => {
    it("should update an existing custom role", async () => {
      await manager.createRole({
        name: "editor",
        description: "Editor",
        permissions: []
      });

      const result = await manager.updateRole("editor", {
        description: "Content Editor"
      });

      assert.ok(result.ok);
      if (result.ok) {
        assert.equal(result.value.description, "Content Editor");
      }
    });

    it("should reject updates to system roles", async () => {
      const result = await manager.updateRole("admin", {
        description: "Modified Admin"
      });

      assert.ok(!result.ok);
      if (!result.ok) {
        assert.equal(result.error.code, "CANNOT_MODIFY_SYSTEM_ROLE");
      }
    });

    it("should return error for non-existent role", async () => {
      const result = await manager.updateRole("nonexistent", {
        description: "Test"
      });

      assert.ok(!result.ok);
      if (!result.ok) {
        assert.equal(result.error.code, "ROLE_NOT_FOUND");
      }
    });
  });

  describe("deleteRole", () => {
    it("should delete a custom role", async () => {
      await manager.createRole({
        name: "editor",
        description: "Editor",
        permissions: []
      });

      const result = await manager.deleteRole("editor");

      assert.ok(result.ok);
      assert.equal(await manager.getRole("editor"), undefined);
    });

    it("should reject deleting system roles", async () => {
      const result = await manager.deleteRole("admin");

      assert.ok(!result.ok);
      if (!result.ok) {
        assert.equal(result.error.code, "CANNOT_DELETE_SYSTEM_ROLE");
      }
    });

    it("should return error for non-existent role", async () => {
      const result = await manager.deleteRole("nonexistent");

      assert.ok(!result.ok);
      if (!result.ok) {
        assert.equal(result.error.code, "ROLE_NOT_FOUND");
      }
    });
  });

  describe("getRole", () => {
    it("should return system role definition", async () => {
      const role = await manager.getRole("admin");

      assert.ok(role);
      assert.equal(role.name, "admin");
      assert.equal(role.isSystem, true);
    });

    it("should return custom role definition", async () => {
      await manager.createRole({
        name: "editor",
        description: "Editor",
        permissions: ["content:read"]
      });

      const role = await manager.getRole("editor");

      assert.ok(role);
      assert.equal(role.name, "editor");
      assert.equal(role.isSystem, false);
    });

    it("should return undefined for non-existent role", async () => {
      const role = await manager.getRole("nonexistent");

      assert.equal(role, undefined);
    });
  });

  describe("listRoles", () => {
    it("should list all system roles", async () => {
      const roles = await manager.listRoles();

      assert.ok(roles.length >= 4);
      const systemRoles = roles.filter((r) => r.isSystem);
      assert.equal(systemRoles.length, 4);
    });

    it("should include custom roles", async () => {
      await manager.createRole({
        name: "editor",
        description: "Editor",
        permissions: []
      });

      const roles = await manager.listRoles();
      const customRoles = roles.filter((r) => !r.isSystem);

      assert.ok(customRoles.length >= 1);
    });
  });

  describe("assignRole", () => {
    it("should assign a role to an identity", async () => {
      const assignment: RoleAssignment = {
        identityId: "user-123",
        roleName: "admin",
        scope: "global",
        assignedAt: new Date().toISOString()
      };

      await manager.assignRole(assignment);

      const roles = await manager.getRolesForIdentity("user-123");
      assert.equal(roles.length, 1);
      assert.equal(roles[0]?.roleName, "admin");
    });

    it("should not duplicate assignments", async () => {
      const assignment: RoleAssignment = {
        identityId: "user-123",
        roleName: "admin",
        scope: "global",
        assignedAt: new Date().toISOString()
      };

      await manager.assignRole(assignment);
      await manager.assignRole(assignment);

      const roles = await manager.getRolesForIdentity("user-123");
      assert.equal(roles.length, 1);
    });
  });

  describe("revokeRole", () => {
    it("should revoke a role from an identity", async () => {
      const assignment: RoleAssignment = {
        identityId: "user-123",
        roleName: "admin",
        scope: "global",
        assignedAt: new Date().toISOString()
      };

      await manager.assignRole(assignment);
      await manager.revokeRole("user-123", "admin", "global");

      const roles = await manager.getRolesForIdentity("user-123");
      assert.equal(roles.length, 0);
    });
  });

  describe("getPermissionsForRole", () => {
    it("should return permissions for a role", async () => {
      await manager.createRole({
        name: "editor",
        description: "Editor",
        permissions: ["content:read", "content:write"]
      });

      const permissions = await manager.getPermissionsForRole("editor");

      assert.ok(permissions.includes("content:read" as Permission));
      assert.ok(permissions.includes("content:write" as Permission));
    });

    it("should include inherited permissions", async () => {
      await manager.createRole({
        name: "reader",
        description: "Reader",
        permissions: ["content:read"]
      });

      await manager.createRole({
        name: "editor",
        description: "Editor",
        permissions: ["content:write"],
        inheritsFrom: ["reader"]
      });

      const permissions = await manager.getPermissionsForRole("editor");

      assert.ok(permissions.includes("content:read" as Permission));
      assert.ok(permissions.includes("content:write" as Permission));
    });
  });
});
