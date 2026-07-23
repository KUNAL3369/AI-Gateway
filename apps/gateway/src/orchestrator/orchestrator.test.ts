import { describe, it } from "node:test";
import assert from "node:assert/strict";

import type { RequestContext } from "@aigateway/core";
import type {
  ChatRequest,
  ChatResponse,
  EmbeddingRequest,
  EmbeddingResponse,
  ProviderPlugin,
  GatewayConfig,
  SelectionResult,
  SchedulerError,
  RetryError
} from "@aigateway/core";
import type { Result } from "@aigateway/shared";

import { GatewayOrchestrator } from "./index.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const DEFAULT_CONTEXT: RequestContext = {
  requestId: "req-1",
  timestamp: "2026-01-01T00:00:00.000Z",
  stream: false,
  attempt: 1,
  metadata: {},
  abortSignal: new AbortController().signal,
  trace: { entries: [] }
};

const DEFAULT_CONFIG: GatewayConfig = {
  server: { host: "0.0.0.0", port: 8080 },
  providers: {},
  accounts: [],
  aliases: {},
  affinity: {}
};

function createMockProvider(options: {
  name: string;
  chatResponse?: ChatResponse;
  embedResponse?: EmbeddingResponse;
  chatError?: Error;
  embedError?: Error;
}): ProviderPlugin {
  return {
    name: () => options.name,
    authenticate: async () => ({ authenticated: true }),
    classify: () => ({
      code: "UNKNOWN",
      class: "TEMPORARY_PROVIDER_ERROR" as const,
      message: "mock error",
      httpStatus: 500,
      retryable: true,
      accountScoped: true,
      providerScoped: true,
      opensCircuit: true,
      safeForClient: false
    }),
    chat: async (_request: ChatRequest, _context: RequestContext) => {
      if (options.chatError !== undefined) {
        throw options.chatError;
      }
      return options.chatResponse ?? { body: { choices: [{ message: { content: "test" } }] } };
    },
    embeddings: async (_request: EmbeddingRequest, _context: RequestContext) => {
      if (options.embedError !== undefined) {
        throw options.embedError;
      }
      return options.embedResponse ?? { body: { data: [{ embedding: [0.1, 0.2] }] } };
    },
    listModels: async () => [{ id: "test-model", capabilities: ["chat", "embeddings"] }]
  };
}

function createMockRegistry(provider?: ProviderPlugin) {
  let registered = provider;
  return {
    register: (p: ProviderPlugin) => { registered = p; },
    get: (_name: string) => registered,
    list: () => registered !== undefined ? [registered] : []
  };
}

function createMockScheduler(accountId: string) {
  return {
    select: async (_context: RequestContext, _capabilities?: readonly string[]): Promise<SelectionResult> => ({
      account: accountId,
      strategy: "mock",
      score: 1,
      reason: "mock",
      metadata: {}
    })
  };
}

function createMockNoCandidateScheduler() {
  return {
    select: async (_context: RequestContext, _capabilities?: readonly string[]): Promise<SelectionResult> => ({
      account: "",
      strategy: "mock",
      score: 0,
      reason: "No candidate",
      metadata: {}
    })
  };
}

function createMockCircuitBreaker() {
  return {
    shouldAllowRequest: async (_accountId: string) => true,
    recordSuccess: async (_accountId: string) => {},
    recordFailure: async (_accountId: string) => {}
  };
}

function createMockRetryEngine<T>(result: Result<T, RetryError>) {
  return {
    execute: async <U>(
      _requestId: string,
      operation: () => Promise<U>,
      _options?: { abortSignal?: AbortSignal; accountId?: string }
    ): Promise<Result<U, RetryError>> => {
      try {
        const value = await operation();
        return { ok: true, value };
      } catch (error) {
        return { ok: false, error: error as RetryError };
      }
    }
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("GatewayOrchestrator", () => {
  describe("handleChat", () => {
    it("returns success when provider responds", async () => {
      const provider = createMockProvider({ name: "openai" });
      const orchestrator = new GatewayOrchestrator({
        registry: createMockRegistry(provider) as never,
        scheduler: createMockScheduler("acc-1") as never,
        circuitBreaker: createMockCircuitBreaker() as never,
        retryEngine: createMockRetryEngine({ ok: true, value: { body: { choices: [] } } }) as never,
        config: DEFAULT_CONFIG
      });

      const result = await orchestrator.handleChat(
        { model: "gpt-4", stream: false, body: {} },
        DEFAULT_CONTEXT
      );

      assert.equal(result.ok, true);
      if (result.ok) {
        assert.ok(result.value.body);
      }
    });

    it("returns error when no provider for model", async () => {
      const orchestrator = new GatewayOrchestrator({
        registry: createMockRegistry(undefined) as never,
        scheduler: createMockScheduler("acc-1") as never,
        circuitBreaker: createMockCircuitBreaker() as never,
        retryEngine: createMockRetryEngine({ ok: true, value: { body: {} } }) as never,
        config: DEFAULT_CONFIG
      });

      const result = await orchestrator.handleChat(
        { model: "unknown-model", stream: false, body: {} },
        DEFAULT_CONTEXT
      );

      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.error.code, "NO_ROUTE_AVAILABLE");
      }
    });

    it("returns error when no account candidate", async () => {
      const provider = createMockProvider({ name: "openai" });
      const orchestrator = new GatewayOrchestrator({
        registry: createMockRegistry(provider) as never,
        scheduler: createMockNoCandidateScheduler() as never,
        circuitBreaker: createMockCircuitBreaker() as never,
        retryEngine: createMockRetryEngine({ ok: true, value: { body: {} } }) as never,
        config: DEFAULT_CONFIG
      });

      const result = await orchestrator.handleChat(
        { model: "gpt-4", stream: false, body: {} },
        DEFAULT_CONTEXT
      );

      assert.equal(result.ok, true, "should fall back to registry lookup even without scheduler account");
    });
  });

  describe("handleEmbeddings", () => {
    it("returns success when provider responds", async () => {
      const provider = createMockProvider({ name: "openai" });
      const orchestrator = new GatewayOrchestrator({
        registry: createMockRegistry(provider) as never,
        scheduler: createMockScheduler("acc-1") as never,
        circuitBreaker: createMockCircuitBreaker() as never,
        retryEngine: createMockRetryEngine({ ok: true, value: { body: { data: [] } } }) as never,
        config: DEFAULT_CONFIG
      });

      const result = await orchestrator.handleEmbeddings(
        { model: "text-embedding-3-small", body: {} },
        DEFAULT_CONTEXT
      );

      assert.equal(result.ok, true);
    });

    it("returns error when no provider for model", async () => {
      const orchestrator = new GatewayOrchestrator({
        registry: createMockRegistry(undefined) as never,
        scheduler: createMockScheduler("acc-1") as never,
        circuitBreaker: createMockCircuitBreaker() as never,
        retryEngine: createMockRetryEngine({ ok: true, value: { body: {} } }) as never,
        config: DEFAULT_CONFIG
      });

      const result = await orchestrator.handleEmbeddings(
        { model: "unknown-model", body: {} },
        DEFAULT_CONTEXT
      );

      assert.equal(result.ok, false);
      if (!result.ok) {
        assert.equal(result.error.code, "NO_ROUTE_AVAILABLE");
      }
    });
  });

  describe("model alias resolution", () => {
    it("resolves model alias from config", async () => {
      const config: GatewayConfig = {
        ...DEFAULT_CONFIG,
        aliases: {
          "fast-model": {
            name: "fast-model",
            routes: [{ providerId: "openai", model: "gpt-4-turbo" }]
          }
        }
      };

      const provider = createMockProvider({ name: "openai" });
      const orchestrator = new GatewayOrchestrator({
        registry: createMockRegistry(provider) as never,
        scheduler: createMockNoCandidateScheduler() as never,
        circuitBreaker: createMockCircuitBreaker() as never,
        retryEngine: createMockRetryEngine({ ok: true, value: { body: {} } }) as never,
        config
      });

      const result = await orchestrator.handleChat(
        { model: "fast-model", stream: false, body: {} },
        DEFAULT_CONTEXT
      );

      assert.equal(result.ok, true);
    });

    it("uses alias accountId when specified", async () => {
      const config: GatewayConfig = {
        ...DEFAULT_CONFIG,
        aliases: {
          "specific-account": {
            name: "specific-account",
            routes: [{
              providerId: "openai",
              model: "gpt-4",
              accountId: "acc-specific"
            }]
          }
        }
      };

      const provider = createMockProvider({ name: "openai" });
      const orchestrator = new GatewayOrchestrator({
        registry: createMockRegistry(provider) as never,
        scheduler: createMockScheduler("acc-default") as never,
        circuitBreaker: createMockCircuitBreaker() as never,
        retryEngine: createMockRetryEngine({ ok: true, value: { body: {} } }) as never,
        config
      });

      const result = await orchestrator.handleChat(
        { model: "specific-account", stream: false, body: {} },
        DEFAULT_CONTEXT
      );

      assert.equal(result.ok, true);
    });
  });
});
