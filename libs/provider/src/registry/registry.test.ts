import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import type { ProviderPlugin } from "@aigateway/core";
import { DefaultProviderRegistry } from "./index.js";

function createMockProvider(name: string): ProviderPlugin {
  return {
    name: mock.fn(() => name),
    authenticate: mock.fn(),
    listModels: mock.fn(),
    chat: mock.fn(),
    embeddings: mock.fn(),
    classify: mock.fn()
  } as unknown as ProviderPlugin;
}

describe("DefaultProviderRegistry", () => {
  it("registers a provider plugin", () => {
    const registry = new DefaultProviderRegistry();
    const plugin = createMockProvider("openai");
    registry.register(plugin);
    assert.equal(registry.get("openai"), plugin);
  });

  it("returns undefined for unknown provider", () => {
    const registry = new DefaultProviderRegistry();
    assert.equal(registry.get("nonexistent"), undefined);
  });

  it("lists all registered providers", () => {
    const registry = new DefaultProviderRegistry();
    const p1 = createMockProvider("openai");
    const p2 = createMockProvider("anthropic");
    registry.register(p1);
    registry.register(p2);
    const list = registry.list();
    assert.equal(list.length, 2);
    assert.ok(list.includes(p1));
    assert.ok(list.includes(p2));
  });

  it("overwrites an existing provider on re-register", () => {
    const registry = new DefaultProviderRegistry();
    const oldP = createMockProvider("openai");
    const newP = createMockProvider("openai");
    registry.register(oldP);
    registry.register(newP);
    assert.equal(registry.get("openai"), newP);
    assert.equal(registry.list().length, 1);
  });

  it("returns empty list when no providers registered", () => {
    const registry = new DefaultProviderRegistry();
    assert.deepEqual(registry.list(), []);
  });
});
