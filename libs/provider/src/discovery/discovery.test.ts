import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { ProviderModel, RequestContext, ProviderPlugin } from "@aigateway/core";
import { DefaultProviderRegistry } from "../registry/index.js";
import { ConfigDrivenProviderDiscovery } from "./index.js";

function createContext(): RequestContext {
  return {
    requestId: "test-1",
    timestamp: "2025-01-01T00:00:00.000Z",
    stream: false,
    attempt: 1,
    metadata: {},
    abortSignal: new AbortController().signal,
    trace: { entries: [] }
  } as RequestContext;
}

const MOCK_MODELS: readonly ProviderModel[] = [
  { id: "gpt-4", capabilities: ["chat", "streaming"] },
  { id: "text-embedding-3-small", capabilities: ["embeddings"] }
];

function createMockProvider(name: string) {
  let listModelsCalled = false;
  return {
    name: () => name,
    authenticate: () => Promise.resolve({ authenticated: true }),
    listModels: () => {
      listModelsCalled = true;
      return Promise.resolve(MOCK_MODELS);
    },
    chat: () => Promise.resolve({ body: {} }),
    embeddings: () => Promise.resolve({ body: {} }),
    classify: () => ({
      code: "INTERNAL_ERROR",
      class: "INTERNAL_ERROR" as const,
      message: "test",
      httpStatus: 500,
      retryable: true,
      accountScoped: false,
      providerScoped: false,
      opensCircuit: false,
      safeForClient: false
    }),
    wasListModelsCalled: () => listModelsCalled
  };
}

describe("ConfigDrivenProviderDiscovery", () => {
  it("discovers models from registered provider", async () => {
    const registry = new DefaultProviderRegistry();
    const discovery = new ConfigDrivenProviderDiscovery(registry);
    const plugin = createMockProvider("openai");
    registry.register(plugin as ProviderPlugin);

    const models = await discovery.discover("openai", createContext());
    assert.equal(models.length, 2);
    assert.equal(models[0]!.id, "gpt-4");
    assert.equal(models[1]!.id, "text-embedding-3-small");
  });

  it("returns empty array when provider is not registered", async () => {
    const registry = new DefaultProviderRegistry();
    const discovery = new ConfigDrivenProviderDiscovery(registry);
    const models = await discovery.discover("nonexistent", createContext());
    assert.deepEqual(models, []);
  });

  it("delegates to plugin.listModels with the context", async () => {
    const registry = new DefaultProviderRegistry();
    const discovery = new ConfigDrivenProviderDiscovery(registry);
    const plugin = createMockProvider("openai");
    registry.register(plugin as ProviderPlugin);

    await discovery.discover("openai", createContext());
    assert.ok(plugin.wasListModelsCalled());
  });
});
