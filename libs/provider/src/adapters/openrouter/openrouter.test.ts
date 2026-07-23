import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { RequestContext } from "@aigateway/core";
import { OpenRouterProvider } from "./index.js";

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

describe("OpenRouterProvider", () => {
  it("has name 'openrouter'", () => {
    const provider = new OpenRouterProvider("sk-or-test");
    assert.equal(provider.name(), "openrouter");
  });

  it("accepts custom site info", () => {
    const provider = new OpenRouterProvider("sk-or-test", {
      siteUrl: "https://example.com",
      siteName: "Example App"
    });
    assert.equal(provider.name(), "openrouter");
  });

  it("classifies 401 as AUTH_ERROR", () => {
    const provider = new OpenRouterProvider("sk-or-test");
    const error = provider.classify(
      { message: "Unauthorized", httpStatus: 401 },
      createContext()
    );
    assert.equal(error.class, "AUTH_ERROR");
    assert.equal(error.retryable, false);
  });

  it("classifies 402 as QUOTA_EXHAUSTED", () => {
    const provider = new OpenRouterProvider("sk-or-test");
    const error = provider.classify(
      { message: "Insufficient credits", httpStatus: 402 },
      createContext()
    );
    assert.equal(error.class, "QUOTA_EXHAUSTED");
    assert.equal(error.retryable, true);
  });

  it("classifies 429 as RATE_LIMIT", () => {
    const provider = new OpenRouterProvider("sk-or-test");
    const error = provider.classify(
      { message: "Rate limited", httpStatus: 429 },
      createContext()
    );
    assert.equal(error.class, "RATE_LIMIT");
  });

  it("classifies 500 as TEMPORARY_PROVIDER_ERROR", () => {
    const provider = new OpenRouterProvider("sk-or-test");
    const error = provider.classify(
      { message: "Server error", httpStatus: 500 },
      createContext()
    );
    assert.equal(error.class, "TEMPORARY_PROVIDER_ERROR");
  });

  it("classifies 400 as CLIENT_ERROR", () => {
    const provider = new OpenRouterProvider("sk-or-test");
    const error = provider.classify(
      { message: "Bad request", httpStatus: 400 },
      createContext()
    );
    assert.equal(error.class, "CLIENT_ERROR");
    assert.equal(error.retryable, false);
  });

  it("throws on embeddings call", async () => {
    const provider = new OpenRouterProvider("sk-or-test");
    const ctx = createContext();
    await assert.rejects(
      async () => {
        await provider.embeddings(
          { model: "gpt-4", body: { input: "test" } },
          ctx
        );
      },
      (err: Record<string, unknown>) => {
        return (err as { httpStatus?: number }).httpStatus === 400;
      }
    );
  });
});
