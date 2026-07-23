import { describe, it } from "node:test";
import assert from "node:assert/strict";

import type { GatewayEventMap } from "../domain/events/index.js";
import type {
  AccountRuntimeState,
  AccountRuntimeStateInput,
  RuntimeState,
  RuntimeStateSnapshot
} from "../state/index.js";
import type { EventBus, PublishResult } from "../application/ports/event-bus.js";
import type { GatewayConfig, ProviderAccount } from "../domain/index.js";
import type { AccountStatus } from "../domain/account/index.js";

import { AccountManager } from "./account-manager.js";
import type { AccountManagerOptions } from "./account-manager.js";
import type { AccountReadModel } from "./read-models.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const DEFAULT_ACCOUNTS: readonly ProviderAccount[] = [
  {
    id: "acc-1",
    providerId: "openai",
    label: "OpenAI Prod",
    apiKeyRef: "ref://openai-prod",
    priority: 10,
    weight: 1,
    enabled: true,
    status: "ACTIVE"
  },
  {
    id: "acc-2",
    providerId: "openai",
    label: "OpenAI Staging",
    apiKeyRef: "ref://openai-staging",
    priority: 5,
    weight: 1,
    enabled: true,
    status: "ACTIVE"
  },
  {
    id: "acc-3",
    providerId: "anthropic",
    label: "Anthropic Prod",
    apiKeyRef: "ref://anthropic-prod",
    priority: 10,
    weight: 1,
    enabled: true,
    status: "ACTIVE"
  },
  {
    id: "acc-4",
    providerId: "anthropic",
    label: "Anthropic Disabled",
    apiKeyRef: "ref://anthropic-disabled",
    priority: 1,
    weight: 1,
    enabled: false,
    status: "DISABLED"
  }
];

const DEFAULT_CONFIG: GatewayConfig = {
  server: { host: "0.0.0.0", port: 8080 },
  providers: {},
  accounts: DEFAULT_ACCOUNTS,
  aliases: {},
  affinity: {}
};

function createMockRuntimeState(
  overrides: Partial<RuntimeState> = {}
): RuntimeState {
  const runtimeAccounts = new Map<string, AccountRuntimeState>();

  return {
    getSnapshot: overrides.getSnapshot ?? (() => {
      return {
        configuration: DEFAULT_CONFIG,
        accounts: Object.fromEntries(runtimeAccounts),
        health: {},
        circuits: {},
        metrics: { counters: {} },
        activeRequests: {}
      } as unknown as RuntimeStateSnapshot;
    }),
    getConfiguration: overrides.getConfiguration ?? (() => ({ ...DEFAULT_CONFIG })),
    listAccountStates:
      overrides.listAccountStates ??
      (() => [...runtimeAccounts.values()]),
    getAccountState:
      overrides.getAccountState ??
      ((accountId: string) => runtimeAccounts.get(accountId)),
    setAccountState:
      overrides.setAccountState ??
      (async (accountId: string, state: AccountRuntimeStateInput) => {
        const existing = runtimeAccounts.get(accountId);
        runtimeAccounts.set(accountId, {
          accountId,
          providerId: existing?.providerId ?? state.account?.providerId ?? state.providerId ?? "",
          status: state.status,
          enabled: state.enabled ?? existing?.enabled ?? true,
          successCount: state.successCount ?? existing?.successCount ?? 0,
          failureCount: state.failureCount ?? existing?.failureCount ?? 0,
          ...("lastUsedAt" in state
            ? (state.lastUsedAt !== undefined ? { lastUsedAt: state.lastUsedAt } : {})
            : (existing?.lastUsedAt !== undefined ? { lastUsedAt: existing.lastUsedAt } : {})),
          ...("cooldownUntil" in state
            ? (state.cooldownUntil !== undefined ? { cooldownUntil: state.cooldownUntil } : {})
            : (existing?.cooldownUntil !== undefined ? { cooldownUntil: existing.cooldownUntil } : {}))
        });
      }),
    removeAccountState:
      overrides.removeAccountState ??
      (async (accountId: string) => runtimeAccounts.delete(accountId)),
    setConfiguration: overrides.setConfiguration ?? (async () => {}),
    listHealthStates: overrides.listHealthStates ?? (() => []),
    getHealthState: overrides.getHealthState ?? (() => undefined),
    setHealthState: overrides.setHealthState ?? (async () => {}),
    removeHealthState: overrides.removeHealthState ?? (async () => false),
    listCircuitBreakerStates: overrides.listCircuitBreakerStates ?? (() => []),
    getCircuitBreakerState: overrides.getCircuitBreakerState ?? (() => undefined),
    setCircuitBreakerState: overrides.setCircuitBreakerState ?? (async () => {}),
    removeCircuitBreakerState:
      overrides.removeCircuitBreakerState ?? (async () => false),
    getMetricsState:
      overrides.getMetricsState ??
      (() => ({ counters: {} })),
    incrementMetric: overrides.incrementMetric ?? (async () => {}),
    setMetric: overrides.setMetric ?? (async () => {}),
    listActiveRequests: overrides.listActiveRequests ?? (() => []),
    getActiveRequest: overrides.getActiveRequest ?? (() => undefined),
    startRequest: overrides.startRequest ?? (async () => {}),
    completeRequest: overrides.completeRequest ?? (async () => true),
    clear: overrides.clear ?? (async () => {})
  };
}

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

function assertReadModel(
  actual: AccountReadModel,
  expected: Partial<AccountReadModel> & { id: string }
): void {
  assert.equal(actual.id, expected.id);
  if (expected.providerId !== undefined) {
    assert.equal(actual.providerId, expected.providerId);
  }
  if (expected.label !== undefined) assert.equal(actual.label, expected.label);
  if (expected.enabled !== undefined) assert.equal(actual.enabled, expected.enabled);
  if (expected.status !== undefined) assert.equal(actual.status, expected.status);
  if (expected.priority !== undefined) assert.equal(actual.priority, expected.priority);
  if (expected.weight !== undefined) assert.equal(actual.weight, expected.weight);
  if (expected.successCount !== undefined) {
    assert.equal(actual.successCount, expected.successCount);
  }
  if (expected.failureCount !== undefined) {
    assert.equal(actual.failureCount, expected.failureCount);
  }
}

// Remove the mock call at the top level and make helper functions
function buildManager(runtimeState: RuntimeState, eventBus: EventBus<GatewayEventMap>): AccountManager {
  const manager = new AccountManager({ runtimeState, eventBus });
  manager.loadAccounts();
  return manager;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

void describe("AccountManager", () => {
  // -----------------------------------------------------------------------
  // loadAccounts
  // -----------------------------------------------------------------------

  void describe("loadAccounts", () => {
    void it("loads accounts from RuntimeState configuration", () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = new AccountManager({ runtimeState, eventBus });
      assert.equal(manager.getAll().length, 0);

      manager.loadAccounts();

      const all = manager.getAll();
      assert.equal(all.length, 4);
    });

    void it("clears previous accounts and reloads", () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = new AccountManager({ runtimeState, eventBus });
      manager.loadAccounts();
      assert.equal(manager.getAll().length, 4);

      // Create a new config with fewer accounts
      const slimConfig: GatewayConfig = {
        ...DEFAULT_CONFIG,
        accounts: [DEFAULT_ACCOUNTS[0]!]
      };
      runtimeState.getConfiguration = () => slimConfig;

      // Reload
      manager.loadAccounts();
      assert.equal(manager.getAll().length, 1);
    });

    void it("handles undefined configuration gracefully", () => {
      const runtimeState = createMockRuntimeState();
      runtimeState.getConfiguration = () => undefined;
      const eventBus = createFakeEventBus();
      const manager = new AccountManager({ runtimeState, eventBus });
      manager.loadAccounts();
      assert.equal(manager.getAll().length, 0);
    });

    void it("returns immutable arrays from getAll", () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const all = manager.getAll();
      assert.throws(() => {
        (all as AccountReadModel[]).push({} as AccountReadModel);
      }, /Cannot add property/);
    });
  });

  // -----------------------------------------------------------------------
  // validateUniqueness
  // -----------------------------------------------------------------------

  void describe("validateUniqueness", () => {
    void it("reports valid when all accounts are unique", () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const report = manager.validateUniqueness();
      assert.equal(report.valid, true);
      assert.equal(report.duplicates.length, 0);
    });

    void it("detects duplicate accounts", () => {
      const runtimeState = createMockRuntimeState();
      const config: GatewayConfig = {
        ...DEFAULT_CONFIG,
        accounts: [
          ...DEFAULT_ACCOUNTS,
          {
            id: "acc-1", // same id as first
            providerId: "openai",
            label: "Duplicate",
            apiKeyRef: "ref://dup",
            priority: 1,
            weight: 1,
            enabled: true,
            status: "ACTIVE"
          }
        ]
      };
      runtimeState.getConfiguration = () => config;
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const report = manager.validateUniqueness();
      assert.equal(report.valid, false);
      assert.equal(report.duplicates.length, 1);
      assert.equal(report.duplicates[0]!.accountId, "acc-1");
    });
  });

  // -----------------------------------------------------------------------
  // Queries
  // -----------------------------------------------------------------------

  void describe("getById", () => {
    void it("returns the account read model for a known id", () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const result = manager.getById("acc-1");
      assert.notEqual(result, undefined);
      assertReadModel(result!, { id: "acc-1", providerId: "openai", status: "ACTIVE" });
    });

    void it("returns undefined for an unknown id", () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      assert.equal(manager.getById("nope"), undefined);
    });
  });

  void describe("getByProvider", () => {
    void it("returns all accounts for the given provider", () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const results = manager.getByProvider("openai");
      assert.equal(results.length, 2);
      assert.equal(results[0]!.providerId, "openai");
      assert.equal(results[1]!.providerId, "openai");
    });

    void it("returns empty array for unknown provider", () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      assert.equal(manager.getByProvider("unknown").length, 0);
    });
  });

  void describe("getByStatus", () => {
    void it("returns accounts matching the given status", () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const active = manager.getByStatus("ACTIVE");
      assert.equal(active.length, 3);
      active.forEach((a) => assert.equal(a.status, "ACTIVE"));

      const disabled = manager.getByStatus("DISABLED");
      assert.equal(disabled.length, 1);
      assert.equal(disabled[0]!.id, "acc-4");
    });

    void it("returns empty array when no account matches", () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      assert.equal(manager.getByStatus("COOLDOWN").length, 0);
    });
  });

  void describe("getEnabled", () => {
    void it("returns only enabled accounts", () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const enabled = manager.getEnabled();
      assert.equal(enabled.length, 3);
      enabled.forEach((a) => assert.equal(a.enabled, true));
    });
  });

  void describe("getAll", () => {
    void it("returns all loaded accounts", () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const all = manager.getAll();
      assert.equal(all.length, 4);
    });
  });

  void describe("getPriority", () => {
    void it("returns the priority of an account", () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      assert.equal(manager.getPriority("acc-1"), 10);
      assert.equal(manager.getPriority("acc-2"), 5);
    });

    void it("returns undefined for unknown account", () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      assert.equal(manager.getPriority("nope"), undefined);
    });
  });

  void describe("getStatus", () => {
    void it("returns the current status of an account", () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      assert.equal(manager.getStatus("acc-1"), "ACTIVE");
      assert.equal(manager.getStatus("acc-4"), "DISABLED");
    });

    void it("returns undefined for unknown account", () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      assert.equal(manager.getStatus("nope"), undefined);
    });
  });

  // -----------------------------------------------------------------------
  // Mutations: enable / disable
  // -----------------------------------------------------------------------

  void describe("enable", () => {
    void it("enables a disabled account and returns Ok", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      // Pre-condition: acc-4 is disabled
      const before = manager.getById("acc-4");
      assert.equal(before!.enabled, false);
      assert.equal(before!.status, "DISABLED");

      const result = await manager.enable("acc-4");
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.enabled, true);
        assert.equal(result.value.status, "ACTIVE");
      }
    });

    void it("returns error when enabling an already-enabled account", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const result = await manager.enable("acc-1");
      assert.equal(result.ok, false);
    });

    void it("returns error for unknown account", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const result = await manager.enable("nope");
      assert.equal(result.ok, false);
    });

    void it("publishes AccountEnabled event", async () => {
      const runtimeState = createMockRuntimeState();
      const published: unknown[] = [];
      const eventBus: EventBus<GatewayEventMap> = {
        ...createFakeEventBus(),
        publish: async <TName extends keyof GatewayEventMap & string>(
          event: GatewayEventMap[TName]
        ) => {
          published.push(event);
          return {
            event: event as GatewayEventMap[TName],
            listenerCount: 0,
            failures: []
          } as PublishResult<GatewayEventMap[TName]>;
        }
      };
      const manager = buildManager(runtimeState, eventBus);

      await manager.enable("acc-4");

      const enabledEvent = published.find(
        (e) => (e as { name: string }).name === "AccountEnabled"
      );
      assert.notEqual(enabledEvent, undefined);
    });
  });

  void describe("disable", () => {
    void it("disables an enabled account and returns Ok", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const result = await manager.disable("acc-1");
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.enabled, false);
        assert.equal(result.value.status, "DISABLED");
      }
    });

    void it("returns error when disabling an already-disabled account", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const result = await manager.disable("acc-4");
      assert.equal(result.ok, false);
    });

    void it("returns error for unknown account", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const result = await manager.disable("nope");
      assert.equal(result.ok, false);
    });

    void it("publishes AccountDisabled event", async () => {
      const runtimeState = createMockRuntimeState();
      const published: unknown[] = [];
      const eventBus: EventBus<GatewayEventMap> = {
        ...createFakeEventBus(),
        publish: async <TName extends keyof GatewayEventMap & string>(
          event: GatewayEventMap[TName]
        ) => {
          published.push(event);
          return {
            event: event as GatewayEventMap[TName],
            listenerCount: 0,
            failures: []
          } as PublishResult<GatewayEventMap[TName]>;
        }
      };
      const manager = buildManager(runtimeState, eventBus);

      await manager.disable("acc-1");

      const disabledEvent = published.find(
        (e) => (e as { name: string }).name === "AccountDisabled"
      );
      assert.notEqual(disabledEvent, undefined);
    });
  });

  // -----------------------------------------------------------------------
  // Mutations: setStatus
  // -----------------------------------------------------------------------

  void describe("setStatus", () => {
    void it("updates the status of an account", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const result = await manager.setStatus("acc-1", "RATE_LIMITED");
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.status, "RATE_LIMITED");
      }
    });

    void it("returns the existing read model when status is unchanged", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const result = await manager.setStatus("acc-1", "ACTIVE");
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.status, "ACTIVE");
      }
    });

    void it("returns error for unknown account", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const result = await manager.setStatus("nope", "RATE_LIMITED");
      assert.equal(result.ok, false);
    });

    void it("publishes AccountStatusChanged event", async () => {
      const runtimeState = createMockRuntimeState();
      const published: unknown[] = [];
      const eventBus: EventBus<GatewayEventMap> = {
        ...createFakeEventBus(),
        publish: async <TName extends keyof GatewayEventMap & string>(
          event: GatewayEventMap[TName]
        ) => {
          published.push(event);
          return {
            event: event as GatewayEventMap[TName],
            listenerCount: 0,
            failures: []
          } as PublishResult<GatewayEventMap[TName]>;
        }
      };
      const manager = buildManager(runtimeState, eventBus);

      await manager.setStatus("acc-1", "RATE_LIMITED");

      const statusEvent = published.find(
        (e) => (e as { name: string }).name === "AccountStatusChanged"
      ) as { payload: { previousStatus: string; currentStatus: string } } | undefined;
      assert.notEqual(statusEvent, undefined);
      assert.equal(statusEvent!.payload.previousStatus, "ACTIVE");
      assert.equal(statusEvent!.payload.currentStatus, "RATE_LIMITED");
    });
  });

  // -----------------------------------------------------------------------
  // Mutations: cooldown
  // -----------------------------------------------------------------------

  void describe("startCooldown", () => {
    void it("sets status to COOLDOWN and sets cooldownUntil", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const result = await manager.startCooldown("acc-1", "Rate limited", 60_000);
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.status, "COOLDOWN");
        assert.notEqual(result.value.cooldownUntil, undefined);
      }
    });

    void it("returns error for unknown account", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const result = await manager.startCooldown("nope", "reason", 1000);
      assert.equal(result.ok, false);
    });

    void it("publishes AccountCooldownStarted event", async () => {
      const runtimeState = createMockRuntimeState();
      const published: unknown[] = [];
      const eventBus: EventBus<GatewayEventMap> = {
        ...createFakeEventBus(),
        publish: async <TName extends keyof GatewayEventMap & string>(
          event: GatewayEventMap[TName]
        ) => {
          published.push(event);
          return {
            event: event as GatewayEventMap[TName],
            listenerCount: 0,
            failures: []
          } as PublishResult<GatewayEventMap[TName]>;
        }
      };
      const manager = buildManager(runtimeState, eventBus);

      await manager.startCooldown("acc-1", "Rate limited", 60_000);

      const cooldownEvent = published.find(
        (e) => (e as { name: string }).name === "AccountCooldownStarted"
      );
      assert.notEqual(cooldownEvent, undefined);
    });
  });

  void describe("endCooldown", () => {
    void it("clears cooldown and sets status to ACTIVE", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      // First start a cooldown
      await manager.startCooldown("acc-1", "Rate limited", 60_000);

      // Then end it
      const result = await manager.endCooldown("acc-1", "Cooldown expired");
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.status, "ACTIVE");
        assert.equal(result.value.cooldownUntil, undefined);
      }
    });

    void it("returns error for unknown account", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const result = await manager.endCooldown("nope", "reason");
      assert.equal(result.ok, false);
    });
  });

  // -----------------------------------------------------------------------
  // Mutations: usage counters
  // -----------------------------------------------------------------------

  void describe("recordSuccess", () => {
    void it("increments the success counter", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const result = await manager.recordSuccess("acc-1");
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.successCount, 1);
        assert.equal(result.value.failureCount, 0);
      }
    });

    void it("increments the success counter cumulatively", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      await manager.recordSuccess("acc-1");
      await manager.recordSuccess("acc-1");
      const result = await manager.recordSuccess("acc-1");
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.successCount, 3);
      }
    });

    void it("updates the last used timestamp", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const result = await manager.recordSuccess("acc-1");
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.notEqual(result.value.lastUsedAt, undefined);
      }
    });

    void it("returns error for unknown account", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const result = await manager.recordSuccess("nope");
      assert.equal(result.ok, false);
    });
  });

  void describe("recordFailure", () => {
    void it("increments the failure counter", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const result = await manager.recordFailure("acc-1");
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.failureCount, 1);
        assert.equal(result.value.successCount, 0);
      }
    });

    void it("increments the failure counter cumulatively", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      await manager.recordFailure("acc-1");
      await manager.recordFailure("acc-1");
      const result = await manager.recordFailure("acc-1");
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.failureCount, 3);
      }
    });

    void it("does NOT affect success counter", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      await manager.recordFailure("acc-1");
      await manager.recordSuccess("acc-1");
      const result = await manager.recordFailure("acc-1");
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.failureCount, 2);
        assert.equal(result.value.successCount, 1);
      }
    });
  });

  void describe("updateLastUsed", () => {
    void it("updates the last used timestamp", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const before = manager.getById("acc-1");
      const beforeTs = before!.lastUsedAt;

      const result = await manager.updateLastUsed("acc-1");
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.notEqual(result.value.lastUsedAt, undefined);
        // Timestamp should be different from before
        if (beforeTs !== undefined) {
          assert.notEqual(result.value.lastUsedAt, beforeTs);
        }
      }
    });

    void it("returns error for unknown account", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const result = await manager.updateLastUsed("nope");
      assert.equal(result.ok, false);
    });
  });

  // -----------------------------------------------------------------------
  // State preservation — counters are not lost across mutations
  // -----------------------------------------------------------------------

  void describe("state preservation across mutations", () => {
    void it("preserves success/failure counters when enabling an account", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      // Record some usage on a disabled account
      // First disable, then record
      await manager.disable("acc-1");
      let result = await manager.recordSuccess("acc-1");
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.successCount, 1);
      }

      // Enable — should preserve counters
      result = await manager.enable("acc-1");
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.successCount, 1);
        assert.equal(result.value.enabled, true);
      }
    });

    void it("preserves success/failure counters when disabling an account", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      // Record some usage
      await manager.recordSuccess("acc-1");
      await manager.recordSuccess("acc-1");

      // Disable — should preserve counters
      const result = await manager.disable("acc-1");
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.successCount, 2);
        assert.equal(result.value.enabled, false);
      }
    });

    void it("preserves counters when changing status", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      await manager.recordSuccess("acc-1");
      await manager.recordFailure("acc-1");

      const result = await manager.setStatus("acc-1", "RATE_LIMITED");
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.successCount, 1);
        assert.equal(result.value.failureCount, 1);
        assert.equal(result.value.status, "RATE_LIMITED");
      }
    });

    void it("preserves counters across cooldown cycles", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      await manager.recordSuccess("acc-1");
      await manager.recordFailure("acc-1");

      // Start cooldown — counters preserved
      let result = await manager.startCooldown("acc-1", "Rate limit", 10_000);
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.successCount, 1);
        assert.equal(result.value.failureCount, 1);
      }

      // End cooldown — counters still preserved
      result = await manager.endCooldown("acc-1", "Cooldown done");
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.successCount, 1);
        assert.equal(result.value.failureCount, 1);
        assert.equal(result.value.status, "ACTIVE");
      }
    });

    void it("preserves lastUsedAt across status changes", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      await manager.recordSuccess("acc-1");
      const afterRecord = manager.getById("acc-1")!;
      const ts = afterRecord.lastUsedAt;

      // Change status — lastUsedAt should be preserved
      const result = await manager.setStatus("acc-1", "DEGRADED");
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.lastUsedAt, ts);
      }
    });
  });

  // -----------------------------------------------------------------------
  // Edge cases
  // -----------------------------------------------------------------------

  void describe("edge cases", () => {
    void it("handles account with no runtime state", () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      // acc-1 has no runtime state yet
      const result = manager.getById("acc-1");
      assert.notEqual(result, undefined);
      assert.equal(result!.status, "ACTIVE");
      assert.equal(result!.enabled, true);
      assert.equal(result!.successCount, 0);
      assert.equal(result!.failureCount, 0);
    });

    void it("returns frozen read models from getById", () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const model = manager.getById("acc-1");
      assert.notEqual(model, undefined);
      assert.ok(Object.isFrozen(model!));
    });

    void it("returns frozen read models from getByProvider", () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const results = manager.getByProvider("openai");
      assert.ok(results.length > 0);
      assert.ok(Object.isFrozen(results));
      assert.ok(Object.isFrozen(results[0]!));
    });

    void it("supports status: DEGRADED", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const result = await manager.setStatus("acc-1", "DEGRADED");
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.status, "DEGRADED");
      }
    });

    void it("supports status: CIRCUIT_OPEN", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const result = await manager.setStatus("acc-1", "CIRCUIT_OPEN");
      assert.equal(result.ok, true);
      if (result.ok) {
        assert.equal(result.value.status, "CIRCUIT_OPEN");
      }
    });

    void it("supports all account statuses", async () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const statuses: AccountStatus[] = [
        "ACTIVE",
        "DEGRADED",
        "RATE_LIMITED",
        "QUOTA_EXHAUSTED",
        "CIRCUIT_OPEN",
        "COOLDOWN",
        "DISABLED",
        "INVALID_CREDENTIALS",
        "UNKNOWN"
      ];

      for (const status of statuses) {
        const manager = buildManager(createMockRuntimeState(), createFakeEventBus());
        const result = await manager.setStatus("acc-1", status);
        assert.equal(result.ok, true, `Failed for status ${status}`);
        if (result.ok) {
          assert.equal(result.value.status, status);
        }
      }
    });

    void it("returns immutable arrays from collect-based methods", () => {
      const runtimeState = createMockRuntimeState();
      const eventBus = createFakeEventBus();
      const manager = buildManager(runtimeState, eventBus);

      const byProvider = manager.getByProvider("openai");
      assert.throws(() => {
        (byProvider as AccountReadModel[]).push({} as AccountReadModel);
      }, /Cannot add property/);

      const byStatus = manager.getByStatus("ACTIVE");
      assert.throws(() => {
        (byStatus as AccountReadModel[]).push({} as AccountReadModel);
      }, /Cannot add property/);
    });
  });

  // -----------------------------------------------------------------------
  // Event emission — integration with EventBus
  // -----------------------------------------------------------------------

  void describe("event emission", () => {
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

    void it("emits AccountEnabled when enabling an account", async () => {
      const runtimeState = createMockRuntimeState();
      const { bus, events } = collectEvents();
      const manager = buildManager(runtimeState, bus);

      await manager.enable("acc-4");
      const names = events.map((e) => e.name);
      assert.ok(names.includes("AccountEnabled"));
    });

    void it("emits AccountDisabled when disabling an account", async () => {
      const runtimeState = createMockRuntimeState();
      const { bus, events } = collectEvents();
      const manager = buildManager(runtimeState, bus);

      await manager.disable("acc-1");
      const names = events.map((e) => e.name);
      assert.ok(names.includes("AccountDisabled"));
    });

    void it("emits AccountStatusChanged on status transition", async () => {
      const runtimeState = createMockRuntimeState();
      const { bus, events } = collectEvents();
      const manager = buildManager(runtimeState, bus);

      await manager.setStatus("acc-1", "RATE_LIMITED");
      const statusEvents = events.filter(
        (e) => e.name === "AccountStatusChanged"
      );
      assert.equal(statusEvents.length, 1);
    });

    void it("emits AccountCooldownStarted on startCooldown", async () => {
      const runtimeState = createMockRuntimeState();
      const { bus, events } = collectEvents();
      const manager = buildManager(runtimeState, bus);

      await manager.startCooldown("acc-1", "Rate limit", 10_000);
      const names = events.map((e) => e.name);
      assert.ok(names.includes("AccountCooldownStarted"));
    });

    void it("emits AccountCooldownEnded on endCooldown", async () => {
      const runtimeState = createMockRuntimeState();
      const { bus, events } = collectEvents();
      const manager = buildManager(runtimeState, bus);

      await manager.startCooldown("acc-1", "Rate limit", 10_000);
      await manager.endCooldown("acc-1", "Expired");
      const names = events.map((e) => e.name);
      assert.ok(names.includes("AccountCooldownEnded"));
    });

    void it("emits AccountStatusChanged when enabling a DISABLED account even with no prior runtime state", async () => {
      const runtimeState = createMockRuntimeState();
      const { bus, events } = collectEvents();
      const manager = buildManager(runtimeState, bus);

      // acc-4 is disabled in config but has no runtime state
      await manager.enable("acc-4");
      const statusEvents = events.filter(
        (e) => e.name === "AccountStatusChanged"
      );
      // The effective status before enabling was DISABLED (from config),
      // so we should emit the transition
      assert.equal(statusEvents.length, 1);
      const payload = statusEvents[0]!.payload as {
        previousStatus: string;
        currentStatus: string;
      };
      assert.equal(payload.previousStatus, "DISABLED");
      assert.equal(payload.currentStatus, "ACTIVE");
    });

    void it("does NOT emit AccountStatusChanged when status is unchanged", async () => {
      const runtimeState = createMockRuntimeState();
      const { bus, events } = collectEvents();
      const manager = buildManager(runtimeState, bus);

      await manager.setStatus("acc-1", "ACTIVE");
      const statusEvents = events.filter(
        (e) => e.name === "AccountStatusChanged"
      );
      assert.equal(statusEvents.length, 0);
    });
  });
});
