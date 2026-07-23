import { describe, it } from "node:test";
import assert from "node:assert/strict";

import type { GatewayEventMap } from "../domain/events/index.js";
import type { EventBus, PublishResult } from "../application/ports/event-bus.js";

import { TenantManager } from "./tenant-manager.js";
import { WorkspaceManager } from "./workspace-manager.js";
import type { WorkspaceReadModel } from "./workspace-manager.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function createFakeEventBus(): EventBus<GatewayEventMap> {
  const published: GatewayEventMap[keyof GatewayEventMap][] = [];

  return {
    publish: async <TName extends keyof GatewayEventMap & string>(
      event: GatewayEventMap[TName]
    ): Promise<PublishResult<GatewayEventMap[TName]>> => {
      published.push(event as GatewayEventMap[keyof GatewayEventMap]);
      return {
        event: event as GatewayEventMap[TName],
        listenerCount: 0,
        failures: []
      } as PublishResult<GatewayEventMap[TName]>;
    },
    subscribe: () => ({ unsubscribe: () => {} }),
    once: () => ({ unsubscribe: () => {} }),
    unsubscribe: () => false,
    clear: () => {}
  };
}

function collectEvents(): {
  bus: EventBus<GatewayEventMap>;
  events: GatewayEventMap[keyof GatewayEventMap][];
} {
  const events: GatewayEventMap[keyof GatewayEventMap][] = [];
  const bus: EventBus<GatewayEventMap> = {
    ...createFakeEventBus(),
    publish: async <TName extends keyof GatewayEventMap & string>(
      event: GatewayEventMap[TName]
    ) => {
      events.push(event as GatewayEventMap[keyof GatewayEventMap]);
      return {
        event: event as GatewayEventMap[TName],
        listenerCount: 0,
        failures: []
      } as PublishResult<GatewayEventMap[TName]>;
    }
  };
  return { bus, events };
}

interface TestContext {
  tenantManager: TenantManager;
  workspaceManager: WorkspaceManager;
  events: GatewayEventMap[keyof GatewayEventMap][];
}

async function createTestContext(): Promise<TestContext> {
  const { bus, events } = collectEvents();
  const tenantManager = new TenantManager({ eventBus: bus });
  const workspaceManager = new WorkspaceManager({
    eventBus: bus,
    tenantManager
  });

  // Create a default active tenant for tests
  await tenantManager.createTenant("t-1", "Acme Corp");

  return { tenantManager, workspaceManager, events };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

void describe("WorkspaceManager", () => {
  // -----------------------------------------------------------------------
  // createWorkspace
  // -----------------------------------------------------------------------

  void describe("createWorkspace", () => {
    void it("creates a workspace and returns a frozen read model", async () => {
      const { workspaceManager } = await createTestContext();

      const result = await workspaceManager.createWorkspace(
        "t-1",
        "ws-1",
        "Production",
        "ref://prod-key"
      );

      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.id, "ws-1");
        assert.equal(result.value.tenantId, "t-1");
        assert.equal(result.value.name, "Production");
        assert.equal(result.value.status, "active");
        assert.equal(result.value.apiKeyRef, "ref://prod-key");
        assert.notEqual(result.value.createdAt, undefined);
        assert.ok(Object.isFrozen(result.value));
      }
    });

    void it("returns error when tenant does not exist", async () => {
      const { workspaceManager } = await createTestContext();

      const result = await workspaceManager.createWorkspace(
        "nonexistent",
        "ws-1",
        "Production",
        "ref://key"
      );

      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.error.code, "TENANT_NOT_FOUND");
      }
    });

    void it("returns error when tenant is suspended", async () => {
      const { tenantManager, workspaceManager } = await createTestContext();
      await tenantManager.deleteTenant("t-1");

      const result = await workspaceManager.createWorkspace(
        "t-1",
        "ws-1",
        "Production",
        "ref://key"
      );

      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.error.code, "TENANT_SUSPENDED");
      }
    });

    void it("returns error when workspace id already exists", async () => {
      const { workspaceManager } = await createTestContext();

      await workspaceManager.createWorkspace(
        "t-1",
        "ws-1",
        "Production",
        "ref://key"
      );
      const result = await workspaceManager.createWorkspace(
        "t-1",
        "ws-1",
        "Duplicate",
        "ref://key2"
      );

      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.error.code, "WORKSPACE_ALREADY_EXISTS");
      }
    });

    void it("publishes WorkspaceCreated event", async () => {
      const { workspaceManager, events } = await createTestContext();

      await workspaceManager.createWorkspace(
        "t-1",
        "ws-1",
        "Production",
        "ref://key"
      );

      const createdEvent = events.find(
        (e) => e.name === "WorkspaceCreated"
      );
      assert.notEqual(createdEvent, undefined);
      if (createdEvent !== undefined) {
        const payload = createdEvent.payload as {
          workspaceId: string;
          tenantId: string;
          name: string;
        };
        assert.equal(payload.workspaceId, "ws-1");
        assert.equal(payload.tenantId, "t-1");
        assert.equal(payload.name, "Production");
      }
    });
  });

  // -----------------------------------------------------------------------
  // getWorkspace
  // -----------------------------------------------------------------------

  void describe("getWorkspace", () => {
    void it("returns the workspace for a known id", async () => {
      const { workspaceManager } = await createTestContext();
      await workspaceManager.createWorkspace(
        "t-1",
        "ws-1",
        "Production",
        "ref://key"
      );

      const result = workspaceManager.getWorkspace("ws-1");
      assert.notEqual(result, undefined);
      assert.equal(result!.id, "ws-1");
      assert.equal(result!.tenantId, "t-1");
    });

    void it("returns undefined for unknown id", async () => {
      const { workspaceManager } = await createTestContext();
      assert.equal(workspaceManager.getWorkspace("nope"), undefined);
    });
  });

  // -----------------------------------------------------------------------
  // listWorkspaces — tenant scoping
  // -----------------------------------------------------------------------

  void describe("listWorkspaces", () => {
    void it("returns only workspaces for the specified tenant", async () => {
      const { tenantManager, workspaceManager } = await createTestContext();
      await tenantManager.createTenant("t-2", "Beta Inc");

      await workspaceManager.createWorkspace(
        "t-1",
        "ws-1",
        "Acme Prod",
        "ref://key1"
      );
      await workspaceManager.createWorkspace(
        "t-1",
        "ws-2",
        "Acme Staging",
        "ref://key2"
      );
      await workspaceManager.createWorkspace(
        "t-2",
        "ws-3",
        "Beta Prod",
        "ref://key3"
      );

      const t1Workspaces = workspaceManager.listWorkspaces("t-1");
      assert.equal(t1Workspaces.length, 2);

      const t2Workspaces = workspaceManager.listWorkspaces("t-2");
      assert.equal(t2Workspaces.length, 1);
      assert.equal(t2Workspaces[0]!.id, "ws-3");
    });

    void it("returns frozen array", async () => {
      const { workspaceManager } = await createTestContext();
      await workspaceManager.createWorkspace(
        "t-1",
        "ws-1",
        "Production",
        "ref://key"
      );

      const result = workspaceManager.listWorkspaces("t-1");
      assert.ok(Object.isFrozen(result));
    });

    void it("returns empty array for tenant with no workspaces", async () => {
      const { workspaceManager } = await createTestContext();
      const result = workspaceManager.listWorkspaces("t-1");
      assert.equal(result.length, 0);
    });
  });

  // -----------------------------------------------------------------------
  // max workspace limit
  // -----------------------------------------------------------------------

  void describe("max workspace limit", () => {
    void it("enforces the max workspaces limit from TenantConfig", async () => {
      const { tenantManager, workspaceManager } = await createTestContext();
      // Default maxWorkspaces is 10

      for (let i = 0; i < 10; i++) {
        const result = await workspaceManager.createWorkspace(
          "t-1",
          `ws-${i}`,
          `Workspace ${i}`,
          `ref://key-${i}`
        );
        assert.equal(result.ok, true);
      }

      // 11th should fail
      const result = await workspaceManager.createWorkspace(
        "t-1",
        "ws-overflow",
        "Overflow",
        "ref://overflow"
      );
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.error.code, "WORKSPACE_LIMIT_REACHED");
      }
    });

    void it("respects custom maxWorkspaces config", async () => {
      const { tenantManager, workspaceManager } = await createTestContext();
      await tenantManager.createTenant("t-2", "Small Tenant", {
        maxWorkspaces: 2
      });

      await workspaceManager.createWorkspace(
        "t-2",
        "ws-1",
        "First",
        "ref://key1"
      );
      await workspaceManager.createWorkspace(
        "t-2",
        "ws-2",
        "Second",
        "ref://key2"
      );

      const result = await workspaceManager.createWorkspace(
        "t-2",
        "ws-3",
        "Third",
        "ref://key3"
      );
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.error.code, "WORKSPACE_LIMIT_REACHED");
      }
    });

    void it("allows new workspace after deletion (soft-delete frees slot)", async () => {
      const { tenantManager, workspaceManager } = await createTestContext();
      await tenantManager.createTenant("t-2", "Small Tenant", {
        maxWorkspaces: 2
      });

      await workspaceManager.createWorkspace(
        "t-2",
        "ws-1",
        "First",
        "ref://key1"
      );
      await workspaceManager.createWorkspace(
        "t-2",
        "ws-2",
        "Second",
        "ref://key2"
      );

      // Delete one
      await workspaceManager.deleteWorkspace("ws-1");

      // Create a new one — should succeed since deleted ones don't count
      const result = await workspaceManager.createWorkspace(
        "t-2",
        "ws-3",
        "Third",
        "ref://key3"
      );
      assert.equal(result.ok, true);
    });
  });

  // -----------------------------------------------------------------------
  // updateWorkspace
  // -----------------------------------------------------------------------

  void describe("updateWorkspace", () => {
    void it("updates workspace name", async () => {
      const { workspaceManager } = await createTestContext();
      await workspaceManager.createWorkspace(
        "t-1",
        "ws-1",
        "Production",
        "ref://key"
      );

      const result = await workspaceManager.updateWorkspace("ws-1", {
        name: "Production v2"
      });
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.name, "Production v2");
      }
    });

    void it("returns error for unknown workspace", async () => {
      const { workspaceManager } = await createTestContext();
      const result = await workspaceManager.updateWorkspace("nope", {
        name: "X"
      });
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.error.code, "WORKSPACE_NOT_FOUND");
      }
    });
  });

  // -----------------------------------------------------------------------
  // deleteWorkspace
  // -----------------------------------------------------------------------

  void describe("deleteWorkspace", () => {
    void it("soft-deletes a workspace", async () => {
      const { workspaceManager } = await createTestContext();
      await workspaceManager.createWorkspace(
        "t-1",
        "ws-1",
        "Production",
        "ref://key"
      );

      const result = await workspaceManager.deleteWorkspace("ws-1");
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.status, "deleted");
      }
    });

    void it("returns error for unknown workspace", async () => {
      const { workspaceManager } = await createTestContext();
      const result = await workspaceManager.deleteWorkspace("nope");
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.error.code, "WORKSPACE_NOT_FOUND");
      }
    });

    void it("publishes WorkspaceDeleted event", async () => {
      const { workspaceManager, events } = await createTestContext();
      await workspaceManager.createWorkspace(
        "t-1",
        "ws-1",
        "Production",
        "ref://key"
      );

      await workspaceManager.deleteWorkspace("ws-1");

      const deletedEvent = events.find(
        (e) => e.name === "WorkspaceDeleted"
      );
      assert.notEqual(deletedEvent, undefined);
    });
  });

  // -----------------------------------------------------------------------
  // deleteWorkspacesForTenant (cascade)
  // -----------------------------------------------------------------------

  void describe("deleteWorkspacesForTenant", () => {
    void it("deletes all workspaces for a tenant", async () => {
      const { workspaceManager } = await createTestContext();

      await workspaceManager.createWorkspace(
        "t-1",
        "ws-1",
        "First",
        "ref://key1"
      );
      await workspaceManager.createWorkspace(
        "t-1",
        "ws-2",
        "Second",
        "ref://key2"
      );

      const results = await workspaceManager.deleteWorkspacesForTenant("t-1");
      assert.equal(results.length, 2);

      // All workspaces should now be deleted
      const ws1 = workspaceManager.getWorkspace("ws-1");
      const ws2 = workspaceManager.getWorkspace("ws-2");
      assert.equal(ws1!.status, "deleted");
      assert.equal(ws2!.status, "deleted");
    });

    void it("does not delete workspaces from other tenants", async () => {
      const { tenantManager, workspaceManager } = await createTestContext();
      await tenantManager.createTenant("t-2", "Beta Inc");

      await workspaceManager.createWorkspace(
        "t-1",
        "ws-1",
        "Acme",
        "ref://key1"
      );
      await workspaceManager.createWorkspace(
        "t-2",
        "ws-2",
        "Beta",
        "ref://key2"
      );

      await workspaceManager.deleteWorkspacesForTenant("t-1");

      const ws2 = workspaceManager.getWorkspace("ws-2");
      assert.equal(ws2!.status, "active");
    });

    void it("skips already-deleted workspaces", async () => {
      const { workspaceManager } = await createTestContext();

      await workspaceManager.createWorkspace(
        "t-1",
        "ws-1",
        "First",
        "ref://key1"
      );
      await workspaceManager.createWorkspace(
        "t-1",
        "ws-2",
        "Second",
        "ref://key2"
      );

      // Delete one first
      await workspaceManager.deleteWorkspace("ws-1");

      // Cascade delete — should only delete ws-2
      const results = await workspaceManager.deleteWorkspacesForTenant("t-1");
      assert.equal(results.length, 1);
      assert.equal(results[0]!.id, "ws-2");
    });

    void it("publishes WorkspaceDeleted events for each deletion", async () => {
      const { workspaceManager, events } = await createTestContext();

      await workspaceManager.createWorkspace(
        "t-1",
        "ws-1",
        "First",
        "ref://key1"
      );
      await workspaceManager.createWorkspace(
        "t-1",
        "ws-2",
        "Second",
        "ref://key2"
      );

      await workspaceManager.deleteWorkspacesForTenant("t-1");

      const deleteEvents = events.filter(
        (e) => e.name === "WorkspaceDeleted"
      );
      assert.equal(deleteEvents.length, 2);
    });
  });

  // -----------------------------------------------------------------------
  // listAllWorkspaces
  // -----------------------------------------------------------------------

  void describe("listAllWorkspaces", () => {
    void it("returns all workspaces across tenants", async () => {
      const { tenantManager, workspaceManager } = await createTestContext();
      await tenantManager.createTenant("t-2", "Beta Inc");

      await workspaceManager.createWorkspace(
        "t-1",
        "ws-1",
        "Acme",
        "ref://key1"
      );
      await workspaceManager.createWorkspace(
        "t-2",
        "ws-2",
        "Beta",
        "ref://key2"
      );

      const result = workspaceManager.listAllWorkspaces();
      assert.equal(result.length, 2);
    });
  });
});
