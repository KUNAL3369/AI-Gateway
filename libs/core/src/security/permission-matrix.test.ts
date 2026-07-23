/**
 * Tests for Permission Matrix — matrix computation, effective permissions, inheritance.
 */

import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { PermissionMatrixManager } from "./permission-matrix.js";
import { RoleManager } from "./role-manager.js";
import { createInProcessEventBus } from "../application/ports/event-bus.js";
import type { Permission } from "./types.js";
import type { EventBus } from "../application/ports/event-bus.js";
import type { SecurityEventMap } from "./events.js";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("PermissionMatrixManager", () => {
  let manager: PermissionMatrixManager;
  let roleManager: RoleManager;
  let eventBus: EventBus<SecurityEventMap>;

  beforeEach(() => {
    eventBus = createInProcessEventBus<SecurityEventMap>();
    roleManager = new RoleManager(eventBus);
    manager = new PermissionMatrixManager(roleManager);
  });

  describe("getMatrix", () => {
    it("should return matrix with system roles", async () => {
      const matrix = await manager.getMatrix();

      assert.ok(matrix.roles);
      assert.ok(matrix.effectivePermissions);
      assert.ok("admin" in matrix.roles);
      assert.ok("developer" in matrix.roles);
    });

    it("should include custom roles in matrix", async () => {
      await roleManager.createRole({
        name: "editor",
        description: "Editor",
        permissions: ["content:read", "content:write"]
      });

      const matrix = await manager.getMatrix();

      assert.ok("editor" in matrix.roles);
    });
  });

  describe("getEffectivePermissions", () => {
    it("should return permissions from all assigned roles", async () => {
      await roleManager.createRole({
        name: "editor",
        description: "Editor",
        permissions: ["content:read", "content:write"]
      });

      await roleManager.assignRole({
        identityId: "user-123",
        roleName: "editor",
        scope: "global",
        assignedAt: new Date().toISOString()
      });

      const permissions = await manager.getEffectivePermissions("user-123");

      assert.ok(permissions.includes("content:read" as Permission));
      assert.ok(permissions.includes("content:write" as Permission));
    });

    it("should include custom permissions", async () => {
      await manager.addCustomPermission("custom:permission" as Permission);

      const permissions = await manager.getEffectivePermissions("user-123");

      assert.ok(permissions.includes("custom:permission" as Permission));
    });

    it("should aggregate permissions from multiple roles", async () => {
      await roleManager.createRole({
        name: "reader",
        description: "Reader",
        permissions: ["content:read"]
      });

      await roleManager.createRole({
        name: "writer",
        description: "Writer",
        permissions: ["content:write"]
      });

      await roleManager.assignRole({
        identityId: "user-123",
        roleName: "reader",
        scope: "global",
        assignedAt: new Date().toISOString()
      });

      await roleManager.assignRole({
        identityId: "user-123",
        roleName: "writer",
        scope: "global",
        assignedAt: new Date().toISOString()
      });

      const permissions = await manager.getEffectivePermissions("user-123");

      assert.ok(permissions.includes("content:read" as Permission));
      assert.ok(permissions.includes("content:write" as Permission));
    });
  });

  describe("grantPermission", () => {
    it("should grant a permission to a role", async () => {
      await roleManager.createRole({
        name: "editor",
        description: "Editor",
        permissions: []
      });

      await manager.grantPermission("editor", "content:write");

      const role = await roleManager.getRole("editor");
      assert.ok(role?.permissions.includes("content:write" as Permission));
    });
  });

  describe("revokePermission", () => {
    it("should revoke a permission from a role", async () => {
      await roleManager.createRole({
        name: "editor",
        description: "Editor",
        permissions: ["content:read", "content:write"]
      });

      await manager.revokePermission("editor", "content:write");

      const role = await roleManager.getRole("editor");
      assert.ok(!role?.permissions.includes("content:write" as Permission));
    });
  });

  describe("getPermissionsByCategory", () => {
    it("should group permissions by category", async () => {
      await roleManager.createRole({
        name: "editor",
        description: "Editor",
        permissions: ["content:read", "content:write", "admin:manage"]
      });

      const categories = await manager.getPermissionsByCategory();

      assert.ok("content" in categories);
      assert.ok("admin" in categories);
    });
  });
});
