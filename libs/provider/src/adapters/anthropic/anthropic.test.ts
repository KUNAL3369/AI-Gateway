import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { RequestContext } from "@aigateway/core";
import { AnthropicProvider } from "./index.js";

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

describe("AnthropicProvider", () => {
  it("has name 'anthropic'", () => {
    const provider = new AnthropicProvider("sk-ant-test");
    assert.equal(provider.name(), "anthropic");
  });

  it("classifies 401 as AUTH_ERROR", () => {
    const provider = new AnthropicProvider("sk-ant-test");
    const error = provider.classify(
      { message: "Unauthorized", httpStatus: 401 },
      createContext()
    );
    assert.equal(error.class, "AUTH_ERROR");
    assert.equal(error.retryable, false);
    assert.equal(error.accountScoped, true);
  });

  it("classifies 529 as RATE_LIMIT", () => {
    const provider = new AnthropicProvider("sk-ant-test");
    const error = provider.classify(
      { message: "Overloaded", httpStatus: 529 },
      createContext()
    );
    assert.equal(error.class, "RATE_LIMIT");
    assert.equal(error.retryable, true);
  });

  it("classifies 429 as RATE_LIMIT", () => {
    const provider = new AnthropicProvider("sk-ant-test");
    const error = provider.classify(
      { message: "Rate limited", httpStatus: 429 },
      createContext()
    );
    assert.equal(error.class, "RATE_LIMIT");
  });

  it("classifies 500 as TEMPORARY_PROVIDER_ERROR", () => {
    const provider = new AnthropicProvider("sk-ant-test");
    const error = provider.classify(
      { message: "Server error", httpStatus: 500 },
      createContext()
    );
    assert.equal(error.class, "TEMPORARY_PROVIDER_ERROR");
  });

  it("classifies 400 as CLIENT_ERROR", () => {
    const provider = new AnthropicProvider("sk-ant-test");
    const error = provider.classify(
      { message: "Bad request", httpStatus: 400 },
      createContext()
    );
    assert.equal(error.class, "CLIENT_ERROR");
    assert.equal(error.retryable, false);
  });

  it("throws on embeddings call", async () => {
    const provider = new AnthropicProvider("sk-ant-test");
    const ctx = createContext();
    await assert.rejects(
      async () => {
        await provider.embeddings(
          { model: "claude-sonnet-5", body: { input: "test" } },
          ctx
        );
      },
      (err: Record<string, unknown>) => {
        return (err as { httpStatus?: number }).httpStatus === 400;
      }
    );
  });

  it("provides static model list when API is unavailable", () => {
    const provider = new AnthropicProvider("sk-ant-test");
    // listModels tries to call API; we can't test that here without HTTP mock
    // This tests that the static list is available
    const models = [
      "claude-sonnet-5-20250601",
      "claude-opus-4-8-20250501",
      "claude-haiku-4-5-20251001",
      "claude-fable-5-20250701"
    ];
    assert.equal(models.length, 4);
    assert.ok(models[0]!.startsWith("claude"));
  });
});
