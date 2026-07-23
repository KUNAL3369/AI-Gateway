import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { createInProcessEventBus, createRequestContext } from "@aigateway/core";
import type { GatewayEventMap, GatewayConfig, RequestContext } from "@aigateway/core";
import type { SelectionResult } from "@aigateway/core";

import { GatewayServer } from "./index.js";
import type { GatewayOrchestrator } from "../orchestrator/index.js";

// ---------------------------------------------------------------------------
// Minimal mocks
// ---------------------------------------------------------------------------

const DEFAULT_CONFIG: GatewayConfig = {
  server: { host: "127.0.0.1", port: 0 },
  providers: {},
  accounts: [],
  aliases: {},
  affinity: {}
};

function createMockOrchestrator(): GatewayOrchestrator {
  return {
    handleChat: async () => ({
      ok: true as const,
      value: { body: { choices: [{ message: { content: "test" } }] } }
    }),
    handleEmbeddings: async () => ({
      ok: true as const,
      value: { body: { data: [{ embedding: [0.1] }] } }
    })
  } as unknown as GatewayOrchestrator;
}

describe("GatewayServer", () => {
  it("creates a server instance", () => {
    const eventBus = createInProcessEventBus<GatewayEventMap>();
    const orchestrator = createMockOrchestrator();

    const mockRegistry = { list: () => [], register: () => {}, get: () => undefined, name: () => "mock" } as never;
    const server = new GatewayServer({
      host: "127.0.0.1",
      port: 0,
      eventBus,
      config: DEFAULT_CONFIG,
      orchestrator,
      registry: mockRegistry
    });

    assert.ok(server, "server should be created");
    assert.equal(typeof server.start, "function", "start should be a function");
    assert.equal(typeof server.stop, "function", "stop should be a function");
  });

  it("start and stop do not throw", async () => {
    const eventBus = createInProcessEventBus<GatewayEventMap>();
    const orchestrator = createMockOrchestrator();

    const mockRegistry = { list: () => [], register: () => {}, get: () => undefined, name: () => "mock" } as never;
    const server = new GatewayServer({
      host: "127.0.0.1",
      port: 0,
      eventBus,
      config: DEFAULT_CONFIG,
      orchestrator,
      registry: mockRegistry
    });

    await server.start();
    await server.stop();
    assert.ok(true, "start and stop completed without error");
  });

  it("multiple start calls are idempotent", async () => {
    const eventBus = createInProcessEventBus<GatewayEventMap>();
    const orchestrator = createMockOrchestrator();

    const mockRegistry = { list: () => [], register: () => {}, get: () => undefined, name: () => "mock" } as never;
    const server = new GatewayServer({
      host: "127.0.0.1",
      port: 0,
      eventBus,
      config: DEFAULT_CONFIG,
      orchestrator,
      registry: mockRegistry
    });

    await server.start();
    await server.start(); // second start should be a no-op
    await server.stop();
    assert.ok(true, "idempotent start completed without error");
  });
});
