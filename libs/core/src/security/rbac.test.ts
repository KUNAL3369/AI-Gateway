import { describe, it } from "node:test";
import assert from "node:assert/strict";

import type { EventBus } from "../application/ports/event-bus.js";
import type { SecurityEventMap } from "./events.js";
import type { AuthIdentity, AuthorizationResult, Permission, RoleName, AbacPolicy } from "./types.js";
import { DEFAULT_ROLES } from "./types.js";
import { Authorizer, AuthorizationContext } from "./rbac.js";
import { AbacEngine } from "./abac.js";
import { createInProcessEventBus } from "../application/ports/event-bus.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeIdentity(overrides: Partial<AuthIdentity> = {}): AuthIdentity {
  return {
    id: "test-user",
    type: "api",
    roles: ["developer"],
    metadata: {},
    ...overrides
  };
}

function makeContext(overrides: Partial<AuthorizationContext> = {}): AuthorizationContext {
  return {
    identity: makeIdentity(),
    requiredPermission: "chat:create",
    resource: "chat/completions",
    ...overrides
  };
}

function makeEventBus(): EventBus<SecurityEventMap> {
  return createInProcessEventBus<SecurityEventMap>();
}

// ---------------------------------------------------------------------------
// Authorizer
// ---------------------------------------------------------------------------

describe("Authorizer", () => {
  describe("authorize", () => {
    it("allows when rbac is disabled", async () => {
      const authz = new Authorizer({ enabled: false });
      const result = await authz.authorize(makeContext());
      assert.ok(result.authorized);
    });

    it("allows developer to create chat completions", async () => {
      const authz = new Authorizer();
      const identity = makeIdentity({ roles: ["developer"] });
      const result = await authz.authorize(
        makeContext({ identity, requiredPermission: "chat:create" })
      );
      assert.ok(result.authorized);
    });

    it("denies viewer from creating chat completions", async () => {
      const authz = new Authorizer();
      const identity = makeIdentity({ roles: ["viewer"] });
      const result = await authz.authorize(
        makeContext({ identity, requiredPermission: "chat:create" })
      );
      assert.ok(!result.authorized);
      assert.equal(result.reason, "Insufficient permissions");
    });

    it("allows viewer to list models", async () => {
      const authz = new Authorizer();
      const identity = makeIdentity({ roles: ["viewer"] });
      const result = await authz.authorize(
        makeContext({ identity, requiredPermission: "models:list" })
      );
      assert.ok(result.authorized);
    });

    it("allows admin to manage keys", async () => {
      const authz = new Authorizer();
      const identity = makeIdentity({ roles: ["admin"] });
      const result = await authz.authorize(
        makeContext({ identity, requiredPermission: "keys:manage" })
      );
      assert.ok(result.authorized);
    });

    it("denies developer from managing keys", async () => {
      const authz = new Authorizer();
      const identity = makeIdentity({ roles: ["developer"] });
      const result = await authz.authorize(
        makeContext({ identity, requiredPermission: "keys:manage" })
      );
      assert.ok(!result.authorized);
    });

    it("enforces workspace isolation — denies cross-workspace access", async () => {
      const authz = new Authorizer();
      const identity = makeIdentity({ roles: ["admin"], workspaceId: "ws-1" });
      const result = await authz.authorize(
        makeContext({ identity, requiredPermission: "chat:create", workspaceId: "ws-2" })
      );
      assert.ok(!result.authorized);
      assert.equal(result.reason, "Workspace access denied");
    });

    it("allows same-workspace access", async () => {
      const authz = new Authorizer();
      const identity = makeIdentity({ roles: ["developer"], workspaceId: "ws-1" });
      const result = await authz.authorize(
        makeContext({ identity, requiredPermission: "chat:create", workspaceId: "ws-1" })
      );
      assert.ok(result.authorized);
    });

    it("skips workspace check when identity has no workspaceId", async () => {
      const authz = new Authorizer();
      const identity = makeIdentity({ roles: ["developer"] });
      const result = await authz.authorize(
        makeContext({ identity, requiredPermission: "chat:create", workspaceId: "ws-1" })
      );
      assert.ok(result.authorized);
    });

    it("enforces project isolation — denies cross-project access", async () => {
      const authz = new Authorizer();
      const identity = makeIdentity({ roles: ["admin"], projectId: "proj-1" });
      const result = await authz.authorize(
        makeContext({ identity, requiredPermission: "chat:create", projectId: "proj-2" })
      );
      assert.ok(!result.authorized);
      assert.equal(result.reason, "Project access denied");
    });

    it("allows same-project access", async () => {
      const authz = new Authorizer();
      const identity = makeIdentity({ roles: ["developer"], projectId: "proj-1" });
      const result = await authz.authorize(
        makeContext({ identity, requiredPermission: "chat:create", projectId: "proj-1" })
      );
      assert.ok(result.authorized);
    });

    it("skips project check when identity has no projectId", async () => {
      const authz = new Authorizer();
      const identity = makeIdentity({ roles: ["developer"] });
      const result = await authz.authorize(
        makeContext({ identity, requiredPermission: "chat:create", projectId: "proj-1" })
      );
      assert.ok(result.authorized);
    });

    it("denies when role does not exist in config", async () => {
      const authz = new Authorizer();
      const identity = makeIdentity({ roles: ["nonexistent" as RoleName] });
      const result = await authz.authorize(
        makeContext({ identity, requiredPermission: "chat:create" })
      );
      assert.ok(!result.authorized);
    });

    it("returns requiredPermissions on denial", async () => {
      const authz = new Authorizer();
      const identity = makeIdentity({ roles: ["viewer"] });
      const result = await authz.authorize(
        makeContext({ identity, requiredPermission: "chat:create" })
      );
      assert.ok(!result.authorized);
      assert.deepEqual(result.requiredPermissions, ["chat:create"]);
    });
  });

  describe("roleHasPermission", () => {
    it("returns true when role has the permission", () => {
      const authz = new Authorizer();
      assert.ok(authz.roleHasPermission("admin", "keys:manage"));
    });

    it("returns false when role lacks the permission", () => {
      const authz = new Authorizer();
      assert.ok(!authz.roleHasPermission("viewer", "chat:create"));
    });

    it("returns false for unknown role", () => {
      const authz = new Authorizer();
      assert.ok(!authz.roleHasPermission("unknown" as RoleName, "chat:create"));
    });
  });

  describe("getPermissions", () => {
    it("returns all permissions for a set of roles", () => {
      const authz = new Authorizer();
      const perms = authz.getPermissions(["admin"]);
      assert.ok(perms.includes("keys:manage"));
      assert.ok(perms.includes("chat:create"));
    });

    it("deduplicates permissions across roles", () => {
      const authz = new Authorizer();
      // developer and workspace_admin both have chat:create
      const perms = authz.getPermissions(["developer", "workspace_admin"]);
      const chatCreate = perms.filter((p) => p === "chat:create");
      assert.equal(chatCreate.length, 1);
    });

    it("returns empty array for empty roles", () => {
      const authz = new Authorizer();
      assert.deepEqual(authz.getPermissions([]), []);
    });
  });

  describe("event publishing", () => {
    it("publishes PermissionDenied event when access is denied", async () => {
      const bus = makeEventBus();
      const authz = new Authorizer(undefined, bus);
      const identity = makeIdentity({ roles: ["viewer"] });

      const events: SecurityEventMap["PermissionDenied"][] = [];
      bus.subscribe("PermissionDenied", (e) => { events.push(e); });

      await authz.authorize(
        makeContext({ identity, requiredPermission: "chat:create" })
      );
      assert.equal(events.length, 1);
      assert.equal(events[0]!.payload.identityId, "test-user");
      assert.equal(events[0]!.payload.requiredPermission, "chat:create");
    });

    it("does not publish event when access is granted", async () => {
      const bus = makeEventBus();
      const authz = new Authorizer(undefined, bus);
      const identity = makeIdentity({ roles: ["admin"] });

      const events: SecurityEventMap["PermissionDenied"][] = [];
      bus.subscribe("PermissionDenied", (e) => { events.push(e); });

      await authz.authorize(
        makeContext({ identity, requiredPermission: "chat:create" })
      );
      assert.equal(events.length, 0);
    });
  });

  describe("getConfig", () => {
    it("returns a copy of the config with default roles", () => {
      const authz = new Authorizer();
      const config = authz.getConfig();
      assert.ok(config.enabled);
      assert.ok(config.roles.admin !== undefined);
      assert.ok(config.roles.developer !== undefined);
      assert.ok(config.roles.viewer !== undefined);
    });

    it("allows custom role overrides", () => {
      const authz = new Authorizer({
        roles: {
          ...DEFAULT_ROLES,
          developer: {
            name: "developer",
            description: "Custom",
            permissions: ["models:list"]
          }
        }
      });
      const config = authz.getConfig();
      const devPerms = config.roles.developer.permissions;
      assert.ok(!devPerms.includes("chat:create"));
      assert.ok(devPerms.includes("models:list"));
    });
  });

  describe("ABAC integration", () => {
    it("allows when ABAC engine is not configured (no-op)", async () => {
      const authz = new Authorizer();
      const result = await authz.authorize(makeContext());
      assert.ok(result.authorized);
    });

    it("allows when RBAC allows and ABAC has no matching policies (default allow)", async () => {
      const abac = new AbacEngine([]);
      const authz = new Authorizer(undefined, undefined, abac);
      const result = await authz.authorize(makeContext());
      assert.ok(result.authorized);
    });

    it("denies when RBAC allows but ABAC denies via policy", async () => {
      const denyPolicy: AbacPolicy = {
        id: "deny-after-hours",
        name: "Deny after hours",
        description: "Deny chat:create outside business hours",
        effect: "deny",
        priority: 10,
        conditions: [
          {
            type: "time_of_day",
            startTime: "22:00",
            endTime: "06:00"
          }
        ]
      };

      // Create a mock time that's outside business hours
      // The ABAC engine evaluates time_of_day against the current timestamp
      // We'll use a policy that matches the current time for testing
      const alwaysDenyPolicy: AbacPolicy = {
        id: "always-deny",
        name: "Always deny",
        description: "Deny all chat:create",
        effect: "deny",
        priority: 100,
        conditions: [] // Empty conditions = always matches
      };

      const abac = new AbacEngine([alwaysDenyPolicy]);
      const authz = new Authorizer(undefined, undefined, abac);
      const result = await authz.authorize(makeContext());
      assert.ok(!result.authorized);
      assert.ok(result.policyId === "always-deny");
    });

    it("allows when RBAC allows and ABAC explicitly allows", async () => {
      const allowPolicy: AbacPolicy = {
        id: "allow-business-hours",
        name: "Allow during business hours",
        description: "Allow during business hours",
        effect: "allow",
        priority: 10,
        conditions: [
          {
            type: "time_of_day",
            startTime: "00:00",
            endTime: "23:59"
          }
        ]
      };

      const abac = new AbacEngine([allowPolicy]);
      const authz = new Authorizer(undefined, undefined, abac);
      const result = await authz.authorize(makeContext());
      assert.ok(result.authorized);
      assert.ok(result.policyId === "allow-business-hours");
    });

    it("passes clientIp to ABAC engine", async () => {
      const denyIpPolicy: AbacPolicy = {
        id: "deny-external-ip",
        name: "Deny external IPs",
        description: "Deny requests from external IPs",
        effect: "deny",
        priority: 10,
        conditions: [
          {
            type: "ip_range",
            ranges: ["10.0.0.0/8"] // Only allow internal IPs
          }
        ]
      };

      const abac = new AbacEngine([denyIpPolicy]);
      const authz = new Authorizer(undefined, undefined, abac);
      const result = await authz.authorize(
        makeContext({ clientIp: "203.0.113.50" }) // External IP — won't match 10.x range
      );
      // The policy only matches internal IPs (10.x), so external IP won't match
      // No policies match → default allow
      assert.ok(result.authorized);
    });

    it("passes resourceAttributes to ABAC engine", async () => {
      // Use an attribute condition that checks a resource attribute directly
      const envPolicy: AbacPolicy = {
        id: "block-production",
        name: "Block production writes",
        description: "Deny writes to production resources",
        effect: "deny",
        priority: 10,
        conditions: [
          {
            type: "attribute",
            attribute: "environment",
            operator: "eq",
            value: "production"
          }
        ]
      };

      const abac = new AbacEngine([envPolicy]);
      const authz = new Authorizer(undefined, undefined, abac);

      // Resource has environment=production — policy matches → deny
      const result = await authz.authorize(
        makeContext({
          resourceAttributes: { environment: "production" }
        })
      );
      assert.ok(!result.authorized);
      assert.ok(result.policyId === "block-production");
    });

    it("still enforces RBAC when ABAC is configured", async () => {
      const abac = new AbacEngine([]);
      const authz = new Authorizer(undefined, undefined, abac);
      const identity = makeIdentity({ roles: ["viewer"] });
      const result = await authz.authorize(
        makeContext({ identity, requiredPermission: "chat:create" })
      );
      assert.ok(!result.authorized);
      assert.equal(result.reason, "Insufficient permissions");
    });

    it("still enforces workspace isolation when ABAC is configured", async () => {
      const abac = new AbacEngine([]);
      const authz = new Authorizer(undefined, undefined, abac);
      const identity = makeIdentity({ roles: ["admin"], workspaceId: "ws-1" });
      const result = await authz.authorize(
        makeContext({ identity, requiredPermission: "chat:create", workspaceId: "ws-2" })
      );
      assert.ok(!result.authorized);
      assert.equal(result.reason, "Workspace access denied");
    });

    it("runs ABAC even when RBAC is disabled", async () => {
      const alwaysDenyPolicy: AbacPolicy = {
        id: "always-deny",
        name: "Always deny",
        description: "Deny all",
        effect: "deny",
        priority: 100,
        conditions: []
      };

      const abac = new AbacEngine([alwaysDenyPolicy]);
      const authz = new Authorizer({ enabled: false }, undefined, abac);
      const result = await authz.authorize(makeContext());
      assert.ok(!result.authorized);
      assert.ok(result.policyId === "always-deny");
    });

    it("returns matchedConditions from ABAC evaluation", async () => {
      const ipPolicy: AbacPolicy = {
        id: "internal-only",
        name: "Internal only",
        description: "Deny non-internal IPs",
        effect: "deny",
        priority: 10,
        conditions: [
          {
            type: "ip_range",
            ranges: ["10.0.0.0/8"]
          }
        ]
      };

      const abac = new AbacEngine([ipPolicy]);
      const authz = new Authorizer(undefined, undefined, abac);
      const result = await authz.authorize(
        makeContext({ clientIp: "10.0.0.1" }) // Internal IP — matches the policy
      );
      assert.ok(!result.authorized);
      assert.ok(result.matchedConditions !== undefined);
      assert.ok(result.matchedConditions!.length > 0);
    });
  });
});
