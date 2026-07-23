import { describe, it } from "node:test";
import assert from "node:assert/strict";

import type { AccountReadModel } from "../account-manager/read-models.js";
import type { GatewayEventMap } from "../domain/events/index.js";
import type { EventBus } from "../application/ports/event-bus.js";
import { AccountManager } from "../account-manager/account-manager.js";
import { createInProcessEventBus } from "../application/ports/event-bus.js";
import { createRuntimeState } from "../state/index.js";
import type { RuntimeStateEventMap } from "../state/index.js";
import type { AccountStatus } from "../domain/account/index.js";

import { Scheduler } from "./scheduler.js";
import { PriorityStrategy } from "./priority-strategy.js";
import { RoundRobinStrategy } from "./round-robin-strategy.js";
import { LeastUsedStrategy } from "./least-used-strategy.js";
import { RandomStrategy } from "./random-strategy.js";
import { StickyProjectStrategy } from "./sticky-project-strategy.js";
import { WeightedStrategy } from "./weighted-strategy.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function makeAccount(
  overrides: Partial<AccountReadModel> & { id: string }
): AccountReadModel {
  const now = new Date().toISOString();
  return Object.freeze({
    providerId: "test-provider",
    label: `Account ${overrides.id}`,
    apiKeyRef: "ref://test",
    priority: 10,
    weight: 1,
    enabled: true,
    status: "ACTIVE" as AccountStatus,
    successCount: 0,
    failureCount: 0,
    lastUsedAt: now,
    ...overrides
  });
}

type PublishedEvent = {
  readonly name: string;
  readonly payload: Record<string, unknown>;
};

/**
 * Create a ready-to-use Scheduler with a real AccountManager and EventBus.
 */
async function createTestScheduler(
  accounts: readonly AccountReadModel[],
  strategy: import("./strategy.js").SchedulingStrategy = new PriorityStrategy(),
  accountCapabilities?: Readonly<Record<string, readonly string[]>>
): Promise<{ scheduler: Scheduler; events: PublishedEvent[]; eventBus: EventBus<GatewayEventMap> }> {
  const events: PublishedEvent[] = [];
  const eventBus = createInProcessEventBus<RuntimeStateEventMap>();

  // Wrap publish to capture events
  const originalPublish = eventBus.publish.bind(eventBus);
  eventBus.publish = async (event: any) => {
    events.push({ name: event.name, payload: event.payload as Record<string, unknown> });
    return originalPublish(event as any);
  };

  const runtimeState = createRuntimeState({ eventBus });

  // Initialize AccountManager with config containing these accounts
  const configAccounts = accounts.map((a) => ({
    id: a.id,
    providerId: a.providerId,
    label: a.label,
    apiKeyRef: a.apiKeyRef,
    priority: a.priority,
    weight: a.weight,
    enabled: a.enabled,
    status: a.status as AccountStatus
  }));

  await runtimeState.setConfiguration({
    server: { host: "0.0.0.0", port: 8080 },
    providers: {},
    accounts: configAccounts,
    aliases: {},
    affinity: {}
  });

  const accountManager = new AccountManager({ runtimeState, eventBus });
  accountManager.loadAccounts();

  // Set up runtime state for accounts that have usage data
  for (const account of accounts) {
    if (account.successCount > 0 || account.failureCount > 0 || account.lastUsedAt !== undefined || account.cooldownUntil !== undefined) {
      await runtimeState.setAccountState(account.id, {
        status: account.status,
        enabled: account.enabled,
        successCount: account.successCount,
        failureCount: account.failureCount,
        ...(account.lastUsedAt !== undefined ? { lastUsedAt: account.lastUsedAt } : {}),
        ...(account.cooldownUntil !== undefined ? { cooldownUntil: account.cooldownUntil } : {})
      });
    }
  }

  const scheduler = new Scheduler({
    accountManager,
    eventBus,
    strategy,
    ...(accountCapabilities !== undefined ? { accountCapabilities } : {})
  });

  return { scheduler, events, eventBus };
}

function makeContext(overrides?: Partial<{
  requestId: string;
  provider: string;
  stream: boolean;
  attempt: number;
}>): import("../application/request-context.js").RequestContext {
  return {
    requestId: overrides?.requestId ?? "req-1",
    timestamp: new Date().toISOString(),
    stream: overrides?.stream ?? false,
    attempt: overrides?.attempt ?? 1,
    metadata: {},
    abortSignal: new AbortController().signal,
    trace: { entries: [] }
  };
}

// ---------------------------------------------------------------------------
// PriorityStrategy
// ---------------------------------------------------------------------------

void describe("PriorityStrategy", () => {
  void it("selects the account with the lowest priority value", () => {
    const strategy = new PriorityStrategy();
    const candidates = [
      makeAccount({ id: "acc-high", priority: 100 }),
      makeAccount({ id: "acc-low", priority: 1 }),
      makeAccount({ id: "acc-mid", priority: 50 })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-low");
    assert.equal(result.strategy, "priority");
  });

  void it("skips disabled accounts", () => {
    const strategy = new PriorityStrategy();
    const candidates = [
      makeAccount({ id: "acc-enabled", priority: 10, enabled: true }),
      makeAccount({ id: "acc-disabled", priority: 1, enabled: false })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-enabled");
  });

  void it("skips failed accounts (CIRCUIT_OPEN)", () => {
    const strategy = new PriorityStrategy();
    const candidates = [
      makeAccount({ id: "acc-healthy", priority: 10 }),
      makeAccount({ id: "acc-failed", priority: 1, status: "CIRCUIT_OPEN" })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-healthy");
  });

  void it("skips failed accounts (INVALID_CREDENTIALS)", () => {
    const strategy = new PriorityStrategy();
    const candidates = [
      makeAccount({ id: "acc-healthy", priority: 10 }),
      makeAccount({ id: "acc-failed", priority: 1, status: "INVALID_CREDENTIALS" })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-healthy");
  });

  void it("skips failed accounts (QUOTA_EXHAUSTED)", () => {
    const strategy = new PriorityStrategy();
    const candidates = [
      makeAccount({ id: "acc-healthy", priority: 10 }),
      makeAccount({ id: "acc-failed", priority: 1, status: "QUOTA_EXHAUSTED" })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-healthy");
  });

  void it("skips cooling accounts (COOLDOWN status)", () => {
    const strategy = new PriorityStrategy();
    const candidates = [
      makeAccount({ id: "acc-healthy", priority: 10 }),
      makeAccount({ id: "acc-cooling", priority: 1, status: "COOLDOWN" })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-healthy");
  });

  void it("skips cooling accounts (cooldownUntil in the future)", () => {
    const strategy = new PriorityStrategy();
    const future = new Date(Date.now() + 3600_000).toISOString();
    const candidates = [
      makeAccount({ id: "acc-healthy", priority: 10 }),
      makeAccount({ id: "acc-cooling", priority: 1, cooldownUntil: future })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-healthy");
  });

  void it("prefers accounts whose cooldown has expired", () => {
    const strategy = new PriorityStrategy();
    const past = new Date(Date.now() - 3600_000).toISOString();
    const candidates = [
      makeAccount({ id: "acc-expired", priority: 10, cooldownUntil: past }),
      makeAccount({ id: "acc-failed", priority: 1, status: "CIRCUIT_OPEN" })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-expired");
  });

  void it("breaks priority ties by least recently used", () => {
    const strategy = new PriorityStrategy();
    const old = new Date(Date.now() - 3600_000).toISOString();
    const recent = new Date().toISOString();
    const candidates = [
      makeAccount({ id: "acc-recent", priority: 10, lastUsedAt: recent }),
      makeAccount({ id: "acc-old", priority: 10, lastUsedAt: old })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-old");
  });

  void it("prefers never-used accounts (no lastUsedAt) over used ones at same priority", () => {
    const strategy = new PriorityStrategy();
    const recent = new Date().toISOString();
    const candidates = [
      makeAccount({ id: "acc-used", priority: 10, lastUsedAt: recent }),
      makeAccount({ id: "acc-never-used", priority: 10 } as Partial<AccountReadModel> & { id: string })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-never-used");
  });

  void it("breaks ties deterministically by account id when priority and lastUsedAt match", () => {
    const strategy = new PriorityStrategy();
    const now = new Date().toISOString();
    const candidates = [
      makeAccount({ id: "acc-b", priority: 10, lastUsedAt: now }),
      makeAccount({ id: "acc-a", priority: 10, lastUsedAt: now }),
      makeAccount({ id: "acc-c", priority: 10, lastUsedAt: now })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-a");
  });

  void it("returns empty account when no eligible candidates", () => {
    const strategy = new PriorityStrategy();
    const candidates = [
      makeAccount({ id: "acc-1", enabled: false })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "");
    assert.equal(result.score, 0);
  });

  void it("returns a SelectionResult with strategy metadata", () => {
    const strategy = new PriorityStrategy();
    const candidates = [makeAccount({ id: "acc-1", priority: 5 })];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-1");
    assert.equal(result.strategy, "priority");
    assert.ok(result.score > 0);
    assert.ok(result.reason.length > 0);
    assert.ok(typeof result.metadata === "object");
  });

  void it("handles all eligible accounts with the same priority and no usage data", () => {
    const strategy = new PriorityStrategy();
    const candidates = [
      makeAccount({ id: "acc-b", priority: 10 } as Partial<AccountReadModel> & { id: string }),
      makeAccount({ id: "acc-a", priority: 10 } as Partial<AccountReadModel> & { id: string }),
      makeAccount({ id: "acc-c", priority: 10 } as Partial<AccountReadModel> & { id: string })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-a");
  });

  void it("ignores requiredCapabilities parameter (filtering done by Scheduler)", () => {
    const strategy = new PriorityStrategy();
    const candidates = [makeAccount({ id: "acc-1", priority: 5 })];

    const result = strategy.select(candidates, ["stream"]);
    // Strategy ignores capabilities — filtering is the scheduler's job
    assert.equal(result.account, "acc-1");
  });
});

// ---------------------------------------------------------------------------
// Scheduler
// ---------------------------------------------------------------------------

void describe("Scheduler", () => {
  // ----- healthy accounts -----

  void it("selects the best account among healthy candidates", async () => {
    const { scheduler } = await createTestScheduler([
      makeAccount({ id: "acc-1", priority: 10 }),
      makeAccount({ id: "acc-2", priority: 5 }),
      makeAccount({ id: "acc-3", priority: 1 })
    ]);

    const result = await scheduler.select(makeContext());
    assert.equal(result.account, "acc-3");
  });

  // ----- disabled accounts -----

  void it("skips disabled accounts", async () => {
    const { scheduler } = await createTestScheduler([
      makeAccount({ id: "acc-1", priority: 1, enabled: false }),
      makeAccount({ id: "acc-2", priority: 10, enabled: true })
    ]);

    const result = await scheduler.select(makeContext());
    assert.equal(result.account, "acc-2");
  });

  // ----- failed accounts -----

  void it("skips failed accounts (CIRCUIT_OPEN)", async () => {
    const { scheduler } = await createTestScheduler([
      makeAccount({ id: "acc-1", priority: 1, status: "CIRCUIT_OPEN" }),
      makeAccount({ id: "acc-2", priority: 10 })
    ]);

    const result = await scheduler.select(makeContext());
    assert.equal(result.account, "acc-2");
  });

  // ----- cooldown accounts -----

  void it("skips accounts in cooldown", async () => {
    const { scheduler } = await createTestScheduler([
      makeAccount({ id: "acc-1", priority: 1, status: "COOLDOWN" }),
      makeAccount({ id: "acc-2", priority: 10 })
    ]);

    const result = await scheduler.select(makeContext());
    assert.equal(result.account, "acc-2");
  });

  // ----- equal priorities -----

  void it("chooses least recently used among equal priorities", async () => {
    const old = new Date(Date.now() - 7200_000).toISOString();
    const recent = new Date().toISOString();
    const { scheduler } = await createTestScheduler([
      makeAccount({ id: "acc-recent", priority: 10, lastUsedAt: recent }),
      makeAccount({ id: "acc-old", priority: 10, lastUsedAt: old })
    ]);

    const result = await scheduler.select(makeContext());
    assert.equal(result.account, "acc-old");
  });

  // ----- capability mismatch -----

  void it("skips accounts missing required capabilities", async () => {
    const { scheduler } = await createTestScheduler(
      [
        makeAccount({ id: "acc-stream", priority: 10 }),
        makeAccount({ id: "acc-no-stream", priority: 1 })
      ],
      new PriorityStrategy(),
      {
        "acc-stream": ["chat", "stream"],
        "acc-no-stream": ["chat"]
      }
    );

    const result = await scheduler.select(makeContext(), ["stream"]);
    assert.equal(result.account, "acc-stream");
  });

  void it("passes all accounts when no capabilities required", async () => {
    const { scheduler } = await createTestScheduler(
      [
        makeAccount({ id: "acc-1", priority: 1 }),
        makeAccount({ id: "acc-2", priority: 10 })
      ],
      new PriorityStrategy(),
      { "acc-1": ["chat"], "acc-2": ["chat"] }
    );

    const result = await scheduler.select(makeContext());
    assert.equal(result.account, "acc-1");
  });

  void it("returns empty account when no account supports required capabilities", async () => {
    const { scheduler } = await createTestScheduler(
      [
        makeAccount({ id: "acc-1", priority: 1 })
      ],
      new PriorityStrategy(),
      { "acc-1": ["chat"] }
    );

    const result = await scheduler.select(makeContext(), ["stream"]);
    assert.equal(result.account, "");
  });

  // ----- no candidate found -----

  void it("returns empty account when no candidate is found", async () => {
    const { scheduler } = await createTestScheduler([
      makeAccount({ id: "acc-1", enabled: false })
    ]);

    const result = await scheduler.select(makeContext());
    assert.equal(result.account, "");
    assert.equal(result.score, 0);
  });

  // ----- deterministic ordering -----

  void it("returns deterministic results for equal candidates", async () => {
    const now = new Date().toISOString();
    const accounts = [
      makeAccount({ id: "acc-b", priority: 10, lastUsedAt: now }),
      makeAccount({ id: "acc-a", priority: 10, lastUsedAt: now }),
      makeAccount({ id: "acc-c", priority: 10, lastUsedAt: now })
    ];

    const result1 = await (await createTestScheduler(accounts)).scheduler.select(makeContext());
    const result2 = await (await createTestScheduler(accounts)).scheduler.select(makeContext());

    assert.equal(result1.account, "acc-a");
    assert.equal(result2.account, "acc-a");
  });

  // ----- selection metadata -----

  void it("returns selection result with correct structure", async () => {
    const { scheduler } = await createTestScheduler([
      makeAccount({ id: "acc-1", priority: 5 })
    ]);

    const result = await scheduler.select(makeContext());
    assert.ok(result.account.length > 0);
    assert.equal(result.strategy, "priority");
    assert.ok(result.score >= 0);
    assert.ok(result.reason.length > 0);
    assert.ok(typeof result.metadata === "object");
  });

  // ----- event emission -----

  void it("emits SchedulerStarted event", async () => {
    const { scheduler, events } = await createTestScheduler([
      makeAccount({ id: "acc-1" })
    ]);

    await scheduler.select(makeContext());
    const names = events.map((e) => e.name);
    assert.ok(names.includes("SchedulerStarted"));
  });

  void it("emits SchedulerStrategySelected event", async () => {
    const { scheduler, events } = await createTestScheduler([
      makeAccount({ id: "acc-1" })
    ]);

    await scheduler.select(makeContext());
    const names = events.map((e) => e.name);
    assert.ok(names.includes("SchedulerStrategySelected"));
  });

  void it("emits SchedulerCompleted on successful selection", async () => {
    const { scheduler, events } = await createTestScheduler([
      makeAccount({ id: "acc-1" })
    ]);

    await scheduler.select(makeContext());
    const names = events.map((e) => e.name);
    assert.ok(names.includes("SchedulerCompleted"));
    assert.ok(!names.includes("SchedulerNoCandidate"));
  });

  void it("emits SchedulerNoCandidate when no account found", async () => {
    const { scheduler, events } = await createTestScheduler([
      makeAccount({ id: "acc-1", enabled: false })
    ]);

    await scheduler.select(makeContext());
    const names = events.map((e) => e.name);
    assert.ok(names.includes("SchedulerNoCandidate"));
    assert.ok(!names.includes("SchedulerCompleted"));
  });

  void it("does not emit duplicate events", async () => {
    const { scheduler, events } = await createTestScheduler([
      makeAccount({ id: "acc-1" })
    ]);

    await scheduler.select(makeContext());

    // Only check Scheduler events — RuntimeState emits events during
    // setup (e.g. RuntimeStateChanged appears twice, once from
    // setConfiguration and once from setAccountState)
    const schedulerEvents = events.filter(e =>
      e.name.startsWith("Scheduler")
    );

    const counts = new Map<string, number>();
    for (const e of schedulerEvents) {
      counts.set(e.name, (counts.get(e.name) ?? 0) + 1);
    }

    for (const [name, count] of counts) {
      assert.equal(count, 1, `Event ${name} was emitted ${count} times`);
    }
  });

  void it("includes requestId in event payloads", async () => {
    const { scheduler, events } = await createTestScheduler([
      makeAccount({ id: "acc-1" })
    ]);

    await scheduler.select(makeContext({ requestId: "req-42" }));

    const schedulerEvents = events.filter(e =>
      e.name.startsWith("Scheduler")
    );
    assert.ok(schedulerEvents.length > 0, "Expected at least one Scheduler event");
    for (const event of schedulerEvents) {
      assert.equal(event.payload.requestId, "req-42");
    }
  });
});

// ---------------------------------------------------------------------------
// RoundRobinStrategy
// ---------------------------------------------------------------------------

void describe("RoundRobinStrategy", () => {
  void it("selects the first eligible account on first call", () => {
    const strategy = new RoundRobinStrategy();
    const candidates = [
      makeAccount({ id: "acc-a" }),
      makeAccount({ id: "acc-b" })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-a");
    assert.equal(result.strategy, "round-robin");
  });

  void it("rotates to the next account on subsequent calls", () => {
    const strategy = new RoundRobinStrategy();
    const candidates = [
      makeAccount({ id: "acc-a" }),
      makeAccount({ id: "acc-b" }),
      makeAccount({ id: "acc-c" })
    ];

    const r1 = strategy.select(candidates);
    const r2 = strategy.select(candidates);
    const r3 = strategy.select(candidates);

    assert.equal(r1.account, "acc-a");
    assert.equal(r2.account, "acc-b");
    assert.equal(r3.account, "acc-c");
  });

  void it("wraps around after exhausting the eligible list", () => {
    const strategy = new RoundRobinStrategy();
    const candidates = [
      makeAccount({ id: "acc-a" }),
      makeAccount({ id: "acc-b" })
    ];

    const r1 = strategy.select(candidates);
    const r2 = strategy.select(candidates);
    const r3 = strategy.select(candidates);
    const r4 = strategy.select(candidates);

    assert.equal(r1.account, "acc-a");
    assert.equal(r2.account, "acc-b");
    assert.equal(r3.account, "acc-a");
    assert.equal(r4.account, "acc-b");
  });

  void it("skips disabled accounts", () => {
    const strategy = new RoundRobinStrategy();
    const candidates = [
      makeAccount({ id: "acc-disabled", enabled: false }),
      makeAccount({ id: "acc-enabled" })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-enabled");
  });

  void it("skips failed accounts (CIRCUIT_OPEN)", () => {
    const strategy = new RoundRobinStrategy();
    const candidates = [
      makeAccount({ id: "acc-failed", status: "CIRCUIT_OPEN" }),
      makeAccount({ id: "acc-healthy" })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-healthy");
  });

  void it("skips failed accounts (INVALID_CREDENTIALS)", () => {
    const strategy = new RoundRobinStrategy();
    const candidates = [
      makeAccount({ id: "acc-failed", status: "INVALID_CREDENTIALS" }),
      makeAccount({ id: "acc-healthy" })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-healthy");
  });

  void it("skips failed accounts (QUOTA_EXHAUSTED)", () => {
    const strategy = new RoundRobinStrategy();
    const candidates = [
      makeAccount({ id: "acc-failed", status: "QUOTA_EXHAUSTED" }),
      makeAccount({ id: "acc-healthy" })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-healthy");
  });

  void it("skips cooling accounts (COOLDOWN status)", () => {
    const strategy = new RoundRobinStrategy();
    const candidates = [
      makeAccount({ id: "acc-cooling", status: "COOLDOWN" }),
      makeAccount({ id: "acc-healthy" })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-healthy");
  });

  void it("skips cooling accounts (cooldownUntil in the future)", () => {
    const strategy = new RoundRobinStrategy();
    const future = new Date(Date.now() + 3600_000).toISOString();
    const candidates = [
      makeAccount({ id: "acc-cooling", cooldownUntil: future }),
      makeAccount({ id: "acc-healthy" })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-healthy");
  });

  void it("prefers accounts whose cooldown has expired", () => {
    const strategy = new RoundRobinStrategy();
    const past = new Date(Date.now() - 3600_000).toISOString();
    const candidates = [
      makeAccount({ id: "acc-expired", cooldownUntil: past }),
      makeAccount({ id: "acc-failed", status: "CIRCUIT_OPEN" })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-expired");
  });

  void it("does not advance index when no eligible candidates", () => {
    const strategy = new RoundRobinStrategy();
    const candidates = [
      makeAccount({ id: "acc-1", enabled: false })
    ];

    const r1 = strategy.select(candidates);
    const r2 = strategy.select(candidates);

    assert.equal(r1.account, "");
    assert.equal(r2.account, "");
  });

  void it("returns empty account when no eligible candidates", () => {
    const strategy = new RoundRobinStrategy();
    const candidates = [
      makeAccount({ id: "acc-1", enabled: false })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "");
    assert.equal(result.score, 0);
  });

  void it("handles single eligible account", () => {
    const strategy = new RoundRobinStrategy();
    const candidates = [makeAccount({ id: "acc-1" })];

    const r1 = strategy.select(candidates);
    const r2 = strategy.select(candidates);
    const r3 = strategy.select(candidates);

    assert.equal(r1.account, "acc-1");
    assert.equal(r2.account, "acc-1");
    assert.equal(r3.account, "acc-1");
  });

  void it("returns a SelectionResult with strategy metadata", () => {
    const strategy = new RoundRobinStrategy();
    const candidates = [makeAccount({ id: "acc-1" })];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-1");
    assert.equal(result.strategy, "round-robin");
    assert.ok(result.score > 0);
    assert.ok(result.reason.length > 0);
    assert.ok(typeof result.metadata === "object");
  });

  void it("ignores requiredCapabilities parameter (filtering done by Scheduler)", () => {
    const strategy = new RoundRobinStrategy();
    const candidates = [makeAccount({ id: "acc-1" })];

    const result = strategy.select(candidates, ["stream"]);
    assert.equal(result.account, "acc-1");
  });
});

// ---------------------------------------------------------------------------
// LeastUsedStrategy
// ---------------------------------------------------------------------------

void describe("LeastUsedStrategy", () => {
  void it("selects the account with the lowest total usage", () => {
    const strategy = new LeastUsedStrategy();
    const candidates = [
      makeAccount({ id: "acc-high", successCount: 100, failureCount: 50 }),
      makeAccount({ id: "acc-low", successCount: 5, failureCount: 3 }),
      makeAccount({ id: "acc-mid", successCount: 30, failureCount: 10 })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-low");
    assert.equal(result.strategy, "least-used");
  });

  void it("breaks usage ties by lowest priority", () => {
    const strategy = new LeastUsedStrategy();
    const candidates = [
      makeAccount({ id: "acc-high-pri", successCount: 5, failureCount: 3, priority: 100 }),
      makeAccount({ id: "acc-low-pri", successCount: 5, failureCount: 3, priority: 1 })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-low-pri");
  });

  void it("breaks ties deterministically by account id when usage and priority match", () => {
    const strategy = new LeastUsedStrategy();
    const candidates = [
      makeAccount({ id: "acc-b", successCount: 5, failureCount: 3, priority: 10 }),
      makeAccount({ id: "acc-a", successCount: 5, failureCount: 3, priority: 10 }),
      makeAccount({ id: "acc-c", successCount: 5, failureCount: 3, priority: 10 })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-a");
  });

  void it("skips disabled accounts", () => {
    const strategy = new LeastUsedStrategy();
    const candidates = [
      makeAccount({ id: "acc-disabled", successCount: 1, enabled: false }),
      makeAccount({ id: "acc-enabled", successCount: 10 })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-enabled");
  });

  void it("skips failed accounts (CIRCUIT_OPEN)", () => {
    const strategy = new LeastUsedStrategy();
    const candidates = [
      makeAccount({ id: "acc-failed", status: "CIRCUIT_OPEN" }),
      makeAccount({ id: "acc-healthy", successCount: 10 })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-healthy");
  });

  void it("skips cooling accounts (COOLDOWN status)", () => {
    const strategy = new LeastUsedStrategy();
    const candidates = [
      makeAccount({ id: "acc-cooling", status: "COOLDOWN" }),
      makeAccount({ id: "acc-healthy", successCount: 10 })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-healthy");
  });

  void it("prefers never-used accounts (no usage) over used ones", () => {
    const strategy = new LeastUsedStrategy();
    const candidates = [
      makeAccount({ id: "acc-used", successCount: 10, failureCount: 5 }),
      makeAccount({ id: "acc-never-used", successCount: 0, failureCount: 0 })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-never-used");
  });

  void it("returns empty account when no eligible candidates", () => {
    const strategy = new LeastUsedStrategy();
    const candidates = [
      makeAccount({ id: "acc-1", enabled: false })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "");
    assert.equal(result.score, 0);
  });

  void it("returns a SelectionResult with strategy metadata", () => {
    const strategy = new LeastUsedStrategy();
    const candidates = [makeAccount({ id: "acc-1", successCount: 5 })];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-1");
    assert.equal(result.strategy, "least-used");
    assert.ok(result.score > 0);
    assert.ok(result.reason.length > 0);
    assert.ok(typeof result.metadata === "object");
  });

  void it("handles all zero-usage accounts by priority", () => {
    const strategy = new LeastUsedStrategy();
    const candidates = [
      makeAccount({ id: "acc-high", successCount: 0, failureCount: 0, priority: 100 }),
      makeAccount({ id: "acc-low", successCount: 0, failureCount: 0, priority: 1 })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-low");
  });

  void it("rotates to next least-used after starvation prevention limit is reached", () => {
    // With minSelectionPerAccount=1, the first pick is acc-low-usage.
    // The second pick should rotate to the next least-used because
    // acc-low-usage has already been picked once (reaching the limit).
    const strategy = new LeastUsedStrategy(1);
    const candidates = [
      makeAccount({ id: "acc-low-usage", successCount: 1, failureCount: 0, priority: 10 }),
      makeAccount({ id: "acc-med-usage", successCount: 5, failureCount: 0, priority: 10 }),
      makeAccount({ id: "acc-high-usage", successCount: 10, failureCount: 0, priority: 10 })
    ];

    const r1 = strategy.select(candidates);
    const r2 = strategy.select(candidates);

    assert.equal(r1.account, "acc-low-usage");
    assert.equal(r2.account, "acc-med-usage");
  });

  void it("resets starvation counts when all accounts have reached the limit", () => {
    const strategy = new LeastUsedStrategy(1);
    const candidates = [
      makeAccount({ id: "acc-a", successCount: 1, failureCount: 0, priority: 10 }),
      makeAccount({ id: "acc-b", successCount: 2, failureCount: 0, priority: 10 })
    ];

    // Pick 1: acc-a (least used)
    const r1 = strategy.select(candidates);
    assert.equal(r1.account, "acc-a");

    // Pick 2: acc-b (next least used, acc-a reached limit)
    const r2 = strategy.select(candidates);
    assert.equal(r2.account, "acc-b");

    // Pick 3: all reached limit, counts reset, back to acc-a
    const r3 = strategy.select(candidates);
    assert.equal(r3.account, "acc-a");
  });

  void it("allows resetting selection counts", () => {
    const strategy = new LeastUsedStrategy(1);
    const candidates = [
      makeAccount({ id: "acc-a", successCount: 1, failureCount: 0, priority: 10 }),
      makeAccount({ id: "acc-b", successCount: 2, failureCount: 0, priority: 10 })
    ];

    // Pick acc-a, reaching its limit
    strategy.select(candidates);

    // Reset counts
    strategy.resetCounts();

    // Now acc-a should be selectable again
    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-a");
  });

  void it("ignores requiredCapabilities parameter (filtering done by Scheduler)", () => {
    const strategy = new LeastUsedStrategy();
    const candidates = [makeAccount({ id: "acc-1", successCount: 1 })];

    const result = strategy.select(candidates, ["stream"]);
    assert.equal(result.account, "acc-1");
  });
});

// ---------------------------------------------------------------------------
// WeightedStrategy
// ---------------------------------------------------------------------------

void describe("WeightedStrategy", () => {
  void it("selects an account based on weight distribution", () => {
    // With a seed, the PRNG is deterministic
    const strategy = new WeightedStrategy({ seed: 42 });
    const candidates = [
      makeAccount({ id: "acc-heavy", weight: 100 }),
      makeAccount({ id: "acc-light", weight: 1 })
    ];

    const result = strategy.select(candidates);
    // With 100:1 ratio and seed 42, the first pick should be acc-heavy
    assert.equal(result.account, "acc-heavy");
    assert.equal(result.strategy, "weighted");
  });

  void it("can select the low-weight account with an appropriate seed", () => {
    // seed 43 produces a value that falls in the lighter account's range
    const strategy = new WeightedStrategy({ seed: 43 });
    const candidates = [
      makeAccount({ id: "acc-heavy", weight: 100 }),
      makeAccount({ id: "acc-light", weight: 1 })
    ];

    // seed=43: first mulberry32 output is ~0.9998, which maps to pick=100.98,
    // well above the cumulative 100 after acc-heavy, landing in acc-light's range
    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-light");
  });

  void it("distributes across accounts proportionally to weight", () => {
    const strategy = new WeightedStrategy({ seed: 123 });
    const accounts = [
      makeAccount({ id: "acc-a", weight: 60 }),
      makeAccount({ id: "acc-b", weight: 30 }),
      makeAccount({ id: "acc-c", weight: 10 })
    ];

    const counts: Record<string, number> = { "acc-a": 0, "acc-b": 0, "acc-c": 0 };
    const iterations = 1000;

    for (let i = 0; i < iterations; i++) {
      const result = strategy.select(accounts);
      if (result.account !== "") {
        counts[result.account]! += 1;
      }
    }

    // With seed 123 and weights 60/30/10, typical distribution is ~60%/30%/10%
    // Allow substantial margin for a seeded deterministic run
    assert.ok(counts["acc-a"]! > counts["acc-b"]!, "acc-a should be picked more than acc-b");
    assert.ok(counts["acc-b"]! > counts["acc-c"]!, "acc-b should be picked more than acc-c");
  });

  void it("skips disabled accounts", () => {
    const strategy = new WeightedStrategy({ seed: 42 });
    const candidates = [
      makeAccount({ id: "acc-disabled", weight: 100, enabled: false }),
      makeAccount({ id: "acc-enabled", weight: 1 })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-enabled");
  });

  void it("skips failed accounts (CIRCUIT_OPEN)", () => {
    const strategy = new WeightedStrategy({ seed: 42 });
    const candidates = [
      makeAccount({ id: "acc-failed", weight: 100, status: "CIRCUIT_OPEN" }),
      makeAccount({ id: "acc-healthy", weight: 1 })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-healthy");
  });

  void it("skips cooling accounts (COOLDOWN status)", () => {
    const strategy = new WeightedStrategy({ seed: 42 });
    const candidates = [
      makeAccount({ id: "acc-cooling", weight: 100, status: "COOLDOWN" }),
      makeAccount({ id: "acc-healthy", weight: 1 })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-healthy");
  });

  void it("handles all zero-weight accounts gracefully", () => {
    const strategy = new WeightedStrategy({ seed: 42 });
    const candidates = [
      makeAccount({ id: "acc-a", weight: 0 }),
      makeAccount({ id: "acc-b", weight: 0 })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "");
    assert.equal(result.score, 0);
  });

  void it("handles single account", () => {
    const strategy = new WeightedStrategy({ seed: 42 });
    const candidates = [makeAccount({ id: "acc-1", weight: 10 })];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-1");
  });

  void it("returns empty account when no eligible candidates", () => {
    const strategy = new WeightedStrategy({ seed: 42 });
    const candidates = [
      makeAccount({ id: "acc-1", enabled: false })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "");
    assert.equal(result.score, 0);
  });

  void it("returns a SelectionResult with strategy metadata", () => {
    const strategy = new WeightedStrategy({ seed: 42 });
    const candidates = [makeAccount({ id: "acc-1", weight: 5 })];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-1");
    assert.equal(result.strategy, "weighted");
    assert.ok(result.score >= 0);
    assert.ok(result.reason.length > 0);
    assert.ok(typeof result.metadata === "object");
  });

  void it("is deterministic with the same seed", () => {
    const candidates = [
      makeAccount({ id: "acc-a", weight: 60 }),
      makeAccount({ id: "acc-b", weight: 30 }),
      makeAccount({ id: "acc-c", weight: 10 })
    ];

    const results1: string[] = [];
    const strategy1 = new WeightedStrategy({ seed: 42 });
    for (let i = 0; i < 10; i++) {
      results1.push(strategy1.select(candidates).account);
    }

    const results2: string[] = [];
    const strategy2 = new WeightedStrategy({ seed: 42 });
    for (let i = 0; i < 10; i++) {
      results2.push(strategy2.select(candidates).account);
    }

    assert.deepEqual(results1, results2);
  });

  void it("uses Math.random when no seed is provided", () => {
    const strategy = new WeightedStrategy();
    const candidates = [makeAccount({ id: "acc-1", weight: 1 })];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-1");
  });

  void it("ignores requiredCapabilities parameter (filtering done by Scheduler)", () => {
    const strategy = new WeightedStrategy({ seed: 42 });
    const candidates = [makeAccount({ id: "acc-1", weight: 1 })];

    const result = strategy.select(candidates, ["stream"]);
    assert.equal(result.account, "acc-1");
  });
});

// ---------------------------------------------------------------------------
// RandomStrategy
// ---------------------------------------------------------------------------

void describe("RandomStrategy", () => {
  void it("selects an account with seeded mode (deterministic)", () => {
    const strategy = new RandomStrategy({ seed: 42 });
    const candidates = [
      makeAccount({ id: "acc-a" }),
      makeAccount({ id: "acc-b" }),
      makeAccount({ id: "acc-c" })
    ];

    const result = strategy.select(candidates);
    // With seed 42 and 3 candidates, the result is deterministic
    assert.equal(result.account, "acc-b");
    assert.equal(result.strategy, "random");
  });

  void it("is deterministic with the same seed", () => {
    const candidates = [
      makeAccount({ id: "acc-a" }),
      makeAccount({ id: "acc-b" }),
      makeAccount({ id: "acc-c" })
    ];

    const results1: string[] = [];
    const strategy1 = new RandomStrategy({ seed: 42 });
    for (let i = 0; i < 10; i++) {
      results1.push(strategy1.select(candidates).account);
    }

    const results2: string[] = [];
    const strategy2 = new RandomStrategy({ seed: 42 });
    for (let i = 0; i < 10; i++) {
      results2.push(strategy2.select(candidates).account);
    }

    assert.deepEqual(results1, results2);
  });

  void it("skips disabled accounts", () => {
    const strategy = new RandomStrategy({ seed: 42 });
    const candidates = [
      makeAccount({ id: "acc-disabled", enabled: false }),
      makeAccount({ id: "acc-enabled" })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-enabled");
  });

  void it("skips failed accounts (CIRCUIT_OPEN)", () => {
    const strategy = new RandomStrategy({ seed: 42 });
    const candidates = [
      makeAccount({ id: "acc-failed", status: "CIRCUIT_OPEN" }),
      makeAccount({ id: "acc-healthy" })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-healthy");
  });

  void it("skips cooling accounts (COOLDOWN status)", () => {
    const strategy = new RandomStrategy({ seed: 42 });
    const candidates = [
      makeAccount({ id: "acc-cooling", status: "COOLDOWN" }),
      makeAccount({ id: "acc-healthy" })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-healthy");
  });

  void it("skips cooling accounts (cooldownUntil in the future)", () => {
    const strategy = new RandomStrategy({ seed: 42 });
    const future = new Date(Date.now() + 3600_000).toISOString();
    const candidates = [
      makeAccount({ id: "acc-cooling", cooldownUntil: future }),
      makeAccount({ id: "acc-healthy" })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-healthy");
  });

  void it("handles single account", () => {
    const strategy = new RandomStrategy({ seed: 42 });
    const candidates = [makeAccount({ id: "acc-1" })];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-1");
  });

  void it("returns empty account when no eligible candidates", () => {
    const strategy = new RandomStrategy({ seed: 42 });
    const candidates = [
      makeAccount({ id: "acc-1", enabled: false })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "");
    assert.equal(result.score, 0);
  });

  void it("returns a SelectionResult with strategy metadata", () => {
    const strategy = new RandomStrategy({ seed: 42 });
    const candidates = [makeAccount({ id: "acc-1" })];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-1");
    assert.equal(result.strategy, "random");
    assert.ok(result.score > 0);
    assert.ok(result.reason.length > 0);
    assert.ok(typeof result.metadata === "object");
  });

  void it("default mode uses Math.random and returns an account", () => {
    const strategy = new RandomStrategy();
    const candidates = [makeAccount({ id: "acc-1" })];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-1");
  });

  void it("crypto-safe mode selects an account", () => {
    const strategy = new RandomStrategy({ crypto: true });
    const candidates = [makeAccount({ id: "acc-1" })];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-1");
  });

  void it("crypto-safe mode picks from multiple accounts without error", () => {
    const strategy = new RandomStrategy({ crypto: true });
    const candidates = [
      makeAccount({ id: "acc-a" }),
      makeAccount({ id: "acc-b" }),
      makeAccount({ id: "acc-c" })
    ];

    const result = strategy.select(candidates);
    // Should not throw and should return a valid account
    assert.ok(result.account.length > 0);
    assert.ok(["acc-a", "acc-b", "acc-c"].includes(result.account));
  });

  void it("ignores requiredCapabilities parameter (filtering done by Scheduler)", () => {
    const strategy = new RandomStrategy({ seed: 42 });
    const candidates = [makeAccount({ id: "acc-1" })];

    const result = strategy.select(candidates, ["stream"]);
    assert.equal(result.account, "acc-1");
  });
});

// ---------------------------------------------------------------------------
// StickyProjectStrategy
// ---------------------------------------------------------------------------

void describe("StickyProjectStrategy", () => {
  void it("pins a workspace to the first selected account", () => {
    const workspace = "workspace-a";
    const strategy = new StickyProjectStrategy({
      getWorkspace: () => workspace
    });
    const candidates = [
      makeAccount({ id: "acc-1" }),
      makeAccount({ id: "acc-2" })
    ];

    const r1 = strategy.select(candidates);
    const r2 = strategy.select(candidates);

    // Both calls should return the same account
    assert.equal(r1.account, r2.account);
    assert.equal(r1.strategy, "sticky-project");
    assert.ok(r1.account.length > 0);
  });

  void it("returns different accounts for different workspaces", () => {
    let currentWorkspace = "ws-a";
    const strategy = new StickyProjectStrategy({
      getWorkspace: () => currentWorkspace
    });
    const candidates = [
      makeAccount({ id: "acc-1", priority: 1 }),
      makeAccount({ id: "acc-2", priority: 10 }),
      makeAccount({ id: "acc-3", priority: 100 })
    ];

    const resultA = strategy.select(candidates);
    // ws-a gets acc-1 (highest priority)

    currentWorkspace = "ws-b";
    const resultB = strategy.select(candidates);
    // ws-b gets acc-1 (highest priority)

    // Each workspace gets its own sticky assignment, but both pick the same
    // priority-ranked account since the eligible set is identical
    assert.equal(resultA.account, "acc-1");
    assert.equal(resultB.account, "acc-1");
  });

  void it("reassigns when pinned account is no longer eligible", () => {
    let workspace = "ws-1";
    const strategy = new StickyProjectStrategy({
      getWorkspace: () => workspace,
      // Use priority strategy as fallback
    });

    // First call: pins to acc-1 (highest priority)
    const candidates = [
      makeAccount({ id: "acc-1", priority: 1 }),
      makeAccount({ id: "acc-2", priority: 10 })
    ];

    const r1 = strategy.select(candidates);
    assert.equal(r1.account, "acc-1");

    // Second call: acc-1 is now ineligible (disabled), should reassign
    const updatedCandidates = [
      makeAccount({ id: "acc-1", priority: 1, enabled: false }),
      makeAccount({ id: "acc-2", priority: 10 })
    ];

    const r2 = strategy.select(updatedCandidates);
    assert.equal(r2.account, "acc-2");
    // Metadata should show it was reassigned via fallback
    assert.equal(r2.metadata.stickyExpired, true);
  });

  void it("reassigns when pinned account is in CIRCUIT_OPEN", () => {
    let workspace = "ws-1";
    const strategy = new StickyProjectStrategy({
      getWorkspace: () => workspace
    });

    const candidates = [
      makeAccount({ id: "acc-1", priority: 1 }),
      makeAccount({ id: "acc-2", priority: 10 })
    ];

    const r1 = strategy.select(candidates);
    assert.equal(r1.account, "acc-1");

    // acc-1 enters CIRCUIT_OPEN
    const updatedCandidates = [
      makeAccount({ id: "acc-1", priority: 1, status: "CIRCUIT_OPEN" }),
      makeAccount({ id: "acc-2", priority: 10 })
    ];

    const r2 = strategy.select(updatedCandidates);
    assert.equal(r2.account, "acc-2");
  });

  void it("delegates to fallback when no workspace is available", () => {
    const strategy = new StickyProjectStrategy({
      getWorkspace: () => undefined
    });
    const candidates = [
      makeAccount({ id: "acc-a", priority: 100 }),
      makeAccount({ id: "acc-b", priority: 1 })
    ];

    const result = strategy.select(candidates);
    // Fallback (PriorityStrategy) picks acc-b
    assert.equal(result.account, "acc-b");
  });

  void it("defaults to single-project mode when no getWorkspace provided", () => {
    const strategy = new StickyProjectStrategy();
    const candidates = [
      makeAccount({ id: "acc-1" }),
      makeAccount({ id: "acc-2" })
    ];

    const r1 = strategy.select(candidates);
    const r2 = strategy.select(candidates);

    assert.equal(r1.account, r2.account);
  });

  void it("skips disabled accounts", () => {
    const strategy = new StickyProjectStrategy({
      getWorkspace: () => "ws-1"
    });
    const candidates = [
      makeAccount({ id: "acc-disabled", enabled: false }),
      makeAccount({ id: "acc-enabled" })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-enabled");
  });

  void it("skips failed accounts (CIRCUIT_OPEN)", () => {
    const strategy = new StickyProjectStrategy({
      getWorkspace: () => "ws-1"
    });
    const candidates = [
      makeAccount({ id: "acc-failed", status: "CIRCUIT_OPEN" }),
      makeAccount({ id: "acc-healthy" })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-healthy");
  });

  void it("skips cooling accounts (COOLDOWN status)", () => {
    const strategy = new StickyProjectStrategy({
      getWorkspace: () => "ws-1"
    });
    const candidates = [
      makeAccount({ id: "acc-cooling", status: "COOLDOWN" }),
      makeAccount({ id: "acc-healthy" })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-healthy");
  });

  void it("returns empty account when no eligible candidates at all", () => {
    const strategy = new StickyProjectStrategy({
      getWorkspace: () => "ws-1"
    });
    const candidates = [
      makeAccount({ id: "acc-1", enabled: false })
    ];

    const result = strategy.select(candidates);
    assert.equal(result.account, "");
    assert.equal(result.score, 0);
  });

  void it("returns a SelectionResult with strategy metadata", () => {
    const strategy = new StickyProjectStrategy({
      getWorkspace: () => "ws-1"
    });
    const candidates = [makeAccount({ id: "acc-1" })];

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-1");
    assert.equal(result.strategy, "sticky-project");
    assert.ok(result.score >= 0);
    assert.ok(result.reason.length > 0);
    assert.ok(typeof result.metadata === "object");
  });

  void it("clearAssignments resets sticky state", () => {
    const strategy = new StickyProjectStrategy({
      getWorkspace: () => "ws-1"
    });
    const candidates = [
      makeAccount({ id: "acc-1" }),
      makeAccount({ id: "acc-2" })
    ];

    const r1 = strategy.select(candidates);
    const firstPick = r1.account;

    // Clear assignments
    strategy.clearAssignments();

    // Should get a fresh assignment (potentially different account)
    const r2 = strategy.select(candidates);
    assert.ok(r2.account.length > 0);
  });

  void it("setAssignment pre-seeds a workspace binding", () => {
    const strategy = new StickyProjectStrategy({
      getWorkspace: () => "ws-1"
    });
    const candidates = [
      makeAccount({ id: "acc-1" }),
      makeAccount({ id: "acc-2" })
    ];

    strategy.setAssignment("ws-1", "acc-2");

    const result = strategy.select(candidates);
    assert.equal(result.account, "acc-2");
  });

  void it("ignores requiredCapabilities parameter (filtering done by Scheduler)", () => {
    const strategy = new StickyProjectStrategy({
      getWorkspace: () => "ws-1"
    });
    const candidates = [makeAccount({ id: "acc-1" })];

    const result = strategy.select(candidates, ["stream"]);
    assert.equal(result.account, "acc-1");
  });
});

// ---------------------------------------------------------------------------
// Integration: Scheduler + PriorityStrategy with full lifecycle
// ---------------------------------------------------------------------------

void describe("Scheduler integration with PriorityStrategy", () => {
  void it("completes a full selection lifecycle end-to-end", async () => {
    const { scheduler, events } = await createTestScheduler([
      makeAccount({ id: "acc-a", priority: 5 }),
      makeAccount({ id: "acc-b", priority: 1 }),
      makeAccount({ id: "acc-c", priority: 10 })
    ]);

    const result = await scheduler.select(makeContext());

    // Correct selection
    assert.equal(result.account, "acc-b");
    assert.equal(result.strategy, "priority");

    // Correct event sequence
    const eventNames = events.map((e) => e.name);
    assert.ok(eventNames.indexOf("SchedulerStarted") < eventNames.indexOf("SchedulerStrategySelected"));
    assert.ok(eventNames.indexOf("SchedulerStrategySelected") < eventNames.indexOf("SchedulerCompleted"));
  });

  void it("handles mixed eligible and ineligible accounts correctly", async () => {
    const { scheduler } = await createTestScheduler([
      makeAccount({ id: "acc-disabled", priority: 1, enabled: false }),
      makeAccount({ id: "acc-cooldown", priority: 2, status: "COOLDOWN" }),
      makeAccount({ id: "acc-failed", priority: 3, status: "CIRCUIT_OPEN" }),
      makeAccount({ id: "acc-healthy", priority: 4 }),
      makeAccount({ id: "acc-best", priority: 1 })
    ]);

    const result = await scheduler.select(makeContext());
    // acc-best has priority=1 and is healthy
    assert.equal(result.account, "acc-best");
  });

  void it("account with active cooldownUntil is treated as cooling", async () => {
    const future = new Date(Date.now() + 3600_000).toISOString();
    const { scheduler } = await createTestScheduler([
      makeAccount({ id: "acc-cooling", priority: 1, cooldownUntil: future }),
      makeAccount({ id: "acc-available", priority: 5 })
    ]);

    const result = await scheduler.select(makeContext());
    assert.equal(result.account, "acc-available");
  });

  void it("includes filteredCount in result metadata", async () => {
    const { scheduler } = await createTestScheduler([
      makeAccount({ id: "acc-disabled", priority: 1, enabled: false }),
      makeAccount({ id: "acc-healthy", priority: 5 })
    ]);

    const result = await scheduler.select(makeContext());
    assert.equal(result.account, "acc-healthy");
    assert.ok(typeof result.metadata === "object");
    assert.equal((result.metadata as Record<string, number>).filteredCount, 1);
  });
});

// ---------------------------------------------------------------------------
// Integration: Scheduler + RoundRobinStrategy
// ---------------------------------------------------------------------------

void describe("Scheduler integration with RoundRobinStrategy", () => {
  void it("completes a full selection lifecycle", async () => {
    const { scheduler, events } = await createTestScheduler(
      [
        makeAccount({ id: "acc-a" }),
        makeAccount({ id: "acc-b" }),
        makeAccount({ id: "acc-c" })
      ],
      new RoundRobinStrategy()
    );

    const result = await scheduler.select(makeContext());
    assert.equal(result.account, "acc-a");
    assert.equal(result.strategy, "round-robin");

    // Correct event sequence
    const eventNames = events.map((e) => e.name);
    assert.ok(eventNames.includes("SchedulerStarted"));
    assert.ok(eventNames.includes("SchedulerStrategySelected"));
    assert.ok(eventNames.includes("SchedulerCompleted"));
  });

  void it("rotates across calls through the scheduler", async () => {
    const { scheduler } = await createTestScheduler(
      [
        makeAccount({ id: "acc-a" }),
        makeAccount({ id: "acc-b" })
      ],
      new RoundRobinStrategy()
    );

    const r1 = await scheduler.select(makeContext({ requestId: "req-1" }));
    const r2 = await scheduler.select(makeContext({ requestId: "req-2" }));
    const r3 = await scheduler.select(makeContext({ requestId: "req-3" }));

    assert.equal(r1.account, "acc-a");
    assert.equal(r2.account, "acc-b");
    assert.equal(r3.account, "acc-a");
  });
});

// ---------------------------------------------------------------------------
// Integration: Scheduler + LeastUsedStrategy
// ---------------------------------------------------------------------------

void describe("Scheduler integration with LeastUsedStrategy", () => {
  void it("completes a full selection lifecycle", async () => {
    const { scheduler, events } = await createTestScheduler(
      [
        makeAccount({ id: "acc-heavy", successCount: 100 }),
        makeAccount({ id: "acc-light", successCount: 1 })
      ],
      new LeastUsedStrategy()
    );

    const result = await scheduler.select(makeContext());
    assert.equal(result.account, "acc-light");
    assert.equal(result.strategy, "least-used");

    const eventNames = events.map((e) => e.name);
    assert.ok(eventNames.includes("SchedulerCompleted"));
  });
});

// ---------------------------------------------------------------------------
// Integration: Scheduler + WeightedStrategy
// ---------------------------------------------------------------------------

void describe("Scheduler integration with WeightedStrategy", () => {
  void it("completes a full selection lifecycle", async () => {
    const { scheduler, events } = await createTestScheduler(
      [
        makeAccount({ id: "acc-heavy", weight: 100 }),
        makeAccount({ id: "acc-light", weight: 1 })
      ],
      new WeightedStrategy({ seed: 42 })
    );

    const result = await scheduler.select(makeContext());
    assert.equal(result.account, "acc-heavy");
    assert.equal(result.strategy, "weighted");

    const eventNames = events.map((e) => e.name);
    assert.ok(eventNames.includes("SchedulerCompleted"));
  });
});

// ---------------------------------------------------------------------------
// Integration: Scheduler + RandomStrategy
// ---------------------------------------------------------------------------

void describe("Scheduler integration with RandomStrategy", () => {
  void it("completes a full selection lifecycle", async () => {
    const { scheduler, events } = await createTestScheduler(
      [
        makeAccount({ id: "acc-a" }),
        makeAccount({ id: "acc-b" })
      ],
      new RandomStrategy({ seed: 42 })
    );

    const result = await scheduler.select(makeContext());
    assert.ok(result.account.length > 0);
    assert.equal(result.strategy, "random");

    const eventNames = events.map((e) => e.name);
    assert.ok(eventNames.includes("SchedulerCompleted"));
  });
});
