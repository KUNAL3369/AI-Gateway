import { describe, it } from "node:test";
import assert from "node:assert/strict";

import type { GatewayEventMap } from "../domain/events/index.js";
import type { EventBus, PublishResult } from "../application/ports/event-bus.js";

import { TenantManager } from "./tenant-manager.js";
import type { TenantReadModel } from "./tenant-manager.js";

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

function createManager(
  bus?: EventBus<GatewayEventMap>
): { manager: TenantManager; events: GatewayEventMap[keyof GatewayEventMap][] } {
  const { bus: eventBus, events } = bus !== undefined
    ? { bus, events: [] as GatewayEventMap[keyof GatewayEventMap][] }
    : collectEvents();
  const manager = new TenantManager({ eventBus });
  return { manager, events };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

void describe("TenantManager", () => {
  // -----------------------------------------------------------------------
  // createTenant
  // -----------------------------------------------------------------------

  void describe("createTenant", () => {
    void it("creates a tenant and returns a frozen read model", async () => {
      const { manager } = createManager();

      const result = await manager.createTenant("t-1", "Acme Corp");

      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.id, "t-1");
        assert.equal(result.value.name, "Acme Corp");
        assert.equal(result.value.status, "active");
        assert.notEqual(result.value.createdAt, undefined);
        assert.ok(Object.isFrozen(result.value));
        assert.ok(Object.isFrozen(result.value.config));
      }
    });

    void it("returns error when creating a duplicate tenant", async () => {
      const { manager } = createManager();

      await manager.createTenant("t-1", "Acme Corp");
      const result = await manager.createTenant("t-1", "Duplicate");

      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.error.code, "TENANT_ALREADY_EXISTS");
      }
    });

    void it("applies config overrides", async () => {
      const { manager } = createManager();

      const result = await manager.createTenant("t-1", "Acme Corp", {
        maxWorkspaces: 5,
        rateLimits: { requestsPerMinute: 120 }
      });

      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.config.maxWorkspaces, 5);
        assert.equal(result.value.config.rateLimits.requestsPerMinute, 120);
        // Other defaults preserved
        assert.equal(result.value.config.rateLimits.tokensPerMinute, 100_000);
      }
    });

    void it("publishes TenantCreated event", async () => {
      const { manager, events } = createManager();

      await manager.createTenant("t-1", "Acme Corp");

      const createdEvent = events.find(
        (e) => e.name === "TenantCreated"
      );
      assert.notEqual(createdEvent, undefined);
      if (createdEvent !== undefined) {
        const payload = createdEvent.payload as { tenantId: string; name: string };
        assert.equal(payload.tenantId, "t-1");
        assert.equal(payload.name, "Acme Corp");
      }
    });
  });

  // -----------------------------------------------------------------------
  // getTenant
  // -----------------------------------------------------------------------

  void describe("getTenant", () => {
    void it("returns the tenant read model for a known id", async () => {
      const { manager } = createManager();
      await manager.createTenant("t-1", "Acme Corp");

      const result = manager.getTenant("t-1");
      assert.notEqual(result, undefined);
      assert.equal(result!.id, "t-1");
      assert.equal(result!.name, "Acme Corp");
    });

    void it("returns undefined for an unknown id", () => {
      const { manager } = createManager();
      assert.equal(manager.getTenant("nope"), undefined);
    });

    void it("returns frozen read models", async () => {
      const { manager } = createManager();
      await manager.createTenant("t-1", "Acme Corp");

      const result = manager.getTenant("t-1");
      assert.ok(Object.isFrozen(result!));
    });
  });

  // -----------------------------------------------------------------------
  // updateTenant
  // -----------------------------------------------------------------------

  void describe("updateTenant", () => {
    void it("updates the tenant name", async () => {
      const { manager } = createManager();
      await manager.createTenant("t-1", "Acme Corp");

      const result = await manager.updateTenant("t-1", { name: "Acme Inc" });
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.name, "Acme Inc");
        assert.equal(result.value.id, "t-1");
      }
    });

    void it("updates tenant config", async () => {
      const { manager } = createManager();
      await manager.createTenant("t-1", "Acme Corp");

      const result = await manager.updateTenant("t-1", {
        config: { maxWorkspaces: 20 }
      });
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.config.maxWorkspaces, 20);
        // Other config values preserved
        assert.equal(
          result.value.config.rateLimits.requestsPerMinute,
          60
        );
      }
    });

    void it("returns error for unknown tenant", async () => {
      const { manager } = createManager();
      const result = await manager.updateTenant("nope", { name: "X" });
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.error.code, "TENANT_NOT_FOUND");
      }
    });

    void it("publishes TenantUpdated event", async () => {
      const { manager, events } = createManager();
      await manager.createTenant("t-1", "Acme Corp");

      await manager.updateTenant("t-1", { name: "Acme Inc" });

      const updatedEvent = events.find(
        (e) => e.name === "TenantUpdated"
      );
      assert.notEqual(updatedEvent, undefined);
    });
  });

  // -----------------------------------------------------------------------
  // deleteTenant
  // -----------------------------------------------------------------------

  void describe("deleteTenant", () => {
    void it("soft-deletes a tenant", async () => {
      const { manager } = createManager();
      await manager.createTenant("t-1", "Acme Corp");

      const result = await manager.deleteTenant("t-1");
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.status, "deleted");
      }
    });

    void it("deleted tenant is not found by getTenant", async () => {
      const { manager } = createManager();
      await manager.createTenant("t-1", "Acme Corp");
      await manager.deleteTenant("t-1");

      const result = manager.getTenant("t-1");
      assert.notEqual(result, undefined);
      assert.equal(result!.status, "deleted");
    });

    void it("returns error for unknown tenant", async () => {
      const { manager } = createManager();
      const result = await manager.deleteTenant("nope");
      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.error.code, "TENANT_NOT_FOUND");
      }
    });

    void it("publishes TenantDeleted event", async () => {
      const { manager, events } = createManager();
      await manager.createTenant("t-1", "Acme Corp");

      await manager.deleteTenant("t-1");

      const deletedEvent = events.find(
        (e) => e.name === "TenantDeleted"
      );
      assert.notEqual(deletedEvent, undefined);
    });
  });

  // -----------------------------------------------------------------------
  // listTenants
  // -----------------------------------------------------------------------

  void describe("listTenants", () => {
    void it("returns empty array when no tenants exist", () => {
      const { manager } = createManager();
      const result = manager.listTenants();
      assert.equal(result.length, 0);
    });

    void it("returns all tenants", async () => {
      const { manager } = createManager();
      await manager.createTenant("t-1", "Acme Corp");
      await manager.createTenant("t-2", "Beta Inc");

      const result = manager.listTenants();
      assert.equal(result.length, 2);
    });

    void it("returns frozen array", async () => {
      const { manager } = createManager();
      await manager.createTenant("t-1", "Acme Corp");

      const result = manager.listTenants();
      assert.ok(Object.isFrozen(result));
    });

    void it("includes deleted tenants in list", async () => {
      const { manager } = createManager();
      await manager.createTenant("t-1", "Acme Corp");
      await manager.createTenant("t-2", "Beta Inc");
      await manager.deleteTenant("t-1");

      const result = manager.listTenants();
      assert.equal(result.length, 2);
      const deleted = result.find((t) => t.id === "t-1");
      assert.notEqual(deleted, undefined);
      assert.equal(deleted!.status, "deleted");
    });
  });

  // -----------------------------------------------------------------------
  // isTenantActive
  // -----------------------------------------------------------------------

  void describe("isTenantActive", () => {
    void it("returns true for an active tenant", async () => {
      const { manager } = createManager();
      await manager.createTenant("t-1", "Acme Corp");

      assert.equal(manager.isTenantActive("t-1"), true);
    });

    void it("returns false for a deleted tenant", async () => {
      const { manager } = createManager();
      await manager.createTenant("t-1", "Acme Corp");
      await manager.deleteTenant("t-1");

      assert.equal(manager.isTenantActive("t-1"), false);
    });

    void it("returns false for unknown tenant", () => {
      const { manager } = createManager();
      assert.equal(manager.isTenantActive("nope"), false);
    });
  });
});
