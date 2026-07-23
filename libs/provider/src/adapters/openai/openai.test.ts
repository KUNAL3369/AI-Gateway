import { describe, it, mock } from "node:test";
import assert from "node:assert/strict";
import type { RequestContext } from "@aigateway/core";
import { OpenAIProvider } from "./index.js";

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

describe("OpenAIProvider", () => {
  it("has name 'openai'", () => {
    const provider = new OpenAIProvider("sk-test");
    assert.equal(provider.name(), "openai");
  });

  it("classifies 401 as AUTH_ERROR", () => {
    const provider = new OpenAIProvider("sk-test");
    const error = provider.classify(
      { code: "HTTP_401", message: "Unauthorized", httpStatus: 401 },
      createContext()
    );
    assert.equal(error.class, "AUTH_ERROR");
    assert.equal(error.retryable, false);
    assert.equal(error.accountScoped, true);
  });

  it("classifies 429 as RATE_LIMIT", () => {
    const provider = new OpenAIProvider("sk-test");
    const error = provider.classify(
      { code: "HTTP_429", message: "Rate limited", httpStatus: 429 },
      createContext()
    );
    assert.equal(error.class, "RATE_LIMIT");
    assert.equal(error.retryable, true);
  });

  it("classifies 500 as TEMPORARY_PROVIDER_ERROR", () => {
    const provider = new OpenAIProvider("sk-test");
    const error = provider.classify(
      { code: "HTTP_500", message: "Server error", httpStatus: 500 },
      createContext()
    );
    assert.equal(error.class, "TEMPORARY_PROVIDER_ERROR");
    assert.equal(error.retryable, true);
  });

  it("classifies 400 as CLIENT_ERROR", () => {
    const provider = new OpenAIProvider("sk-test");
    const error = provider.classify(
      { code: "HTTP_400", message: "Bad request", httpStatus: 400 },
      createContext()
    );
    assert.equal(error.class, "CLIENT_ERROR");
    assert.equal(error.retryable, false);
  });

  it("classifies unknown status as INTERNAL_ERROR", () => {
    const provider = new OpenAIProvider("sk-test");
    const error = provider.classify(
      { code: "HTTP_418", message: "Teapot", httpStatus: 418 },
      createContext()
    );
    assert.equal(error.class, "INTERNAL_ERROR");
  });

  it("rejects invalid model", () => {
    const provider = new OpenAIProvider("sk-test");
    const error = provider.classify(
      { code: "HTTP_404", message: "Model not found", httpStatus: 404 },
      createContext()
    );
    assert.equal(error.class, "INTERNAL_ERROR");
  });
});
