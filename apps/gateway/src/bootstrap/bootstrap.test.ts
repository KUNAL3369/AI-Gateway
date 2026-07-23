import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { bootstrap } from "./index.js";
import type { GatewayConfig } from "@aigateway/core";

const MINIMAL_CONFIG: GatewayConfig = {
  server: { host: "127.0.0.1", port: 0 },
  providers: {},
  accounts: [],
  aliases: {},
  affinity: {}
};

const CONFIG_WITH_PROVIDERS: GatewayConfig = {
  server: { host: "127.0.0.1", port: 0 },
  providers: {
    openai: { type: "openai", enabled: true },
    anthropic: { type: "anthropic", enabled: true },
    disabled_provider: { type: "openai", enabled: false }
  },
  accounts: [],
  aliases: {},
  affinity: {}
};

describe("bootstrap", () => {
  it("returns all expected components with minimal config", async () => {
    const result = await bootstrap(MINIMAL_CONFIG);

    assert.ok(result.eventBus, "eventBus should be defined");
    assert.ok(result.runtimeState, "runtimeState should be defined");
    assert.ok(result.accountManager, "accountManager should be defined");
    assert.ok(result.circuitBreaker, "circuitBreaker should be defined");
    assert.ok(result.retryEngine, "retryEngine should be defined");
    assert.ok(result.scheduler, "scheduler should be defined");
    assert.ok(result.registry, "registry should be defined");
    assert.ok(result.orchestrator, "orchestrator should be defined");
    assert.ok(result.server, "server should be defined");
    assert.equal(typeof result.shutdown, "function", "shutdown should be a function");
  });

  it("returns shutdown function that stops the server", async () => {
    const result = await bootstrap(MINIMAL_CONFIG);
    await result.shutdown();
    // Shutdown should not throw
    assert.ok(true, "shutdown completed without error");
  });

  it("registers enabled providers only", async () => {
    const result = await bootstrap(CONFIG_WITH_PROVIDERS);

    const providers = result.registry.list();
    // Only 2 enabled providers: openai, anthropic
    assert.equal(providers.length, 2, "only enabled providers should be registered");
  });

  it("does not register providers when none are enabled", async () => {
    const config: GatewayConfig = {
      server: { host: "127.0.0.1", port: 0 },
      providers: {
        openai: { type: "openai", enabled: false },
        anthropic: { type: "anthropic", enabled: false }
      },
      accounts: [],
      aliases: {},
      affinity: {}
    };

    const result = await bootstrap(config);
    const providers = result.registry.list();
    assert.equal(providers.length, 0, "no providers should be registered");
  });

  it("loads accounts from config", async () => {
    const config: GatewayConfig = {
      server: { host: "127.0.0.1", port: 0 },
      providers: {},
      accounts: [
        {
          id: "acc-1",
          providerId: "openai",
          label: "Test Account",
          apiKeyRef: "ref://test",
          priority: 10,
          weight: 1,
          enabled: true,
          status: "ACTIVE"
        }
      ],
      aliases: {},
      affinity: {}
    };

    const result = await bootstrap(config);
    // Account manager should have loaded the account
    const accounts = result.accountManager.getAll();
    assert.equal(accounts.length, 1, "one account should be loaded");
    assert.equal(accounts[0]?.id, "acc-1");
  });
});
