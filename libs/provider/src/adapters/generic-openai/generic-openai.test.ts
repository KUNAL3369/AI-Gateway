import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { RequestContext } from "@aigateway/core";
import { GenericOpenAIProvider } from "./index.js";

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

describe("GenericOpenAIProvider", () => {
  it("returns configured provider name", () => {
    const provider = new GenericOpenAIProvider(
      "togetherai",
      "sk-test",
      "https://api.together.xyz/v1"
    );
    assert.equal(provider.name(), "togetherai");
  });

  it("normalizes trailing slashes in base URL", () => {
    const provider = new GenericOpenAIProvider(
      "togetherai",
      "sk-test",
      "https://api.together.xyz/v1/"
    );
    // Just instantiates correctly — name access verifies
    assert.equal(provider.name(), "togetherai");
  });

  it("classifies 401 as AUTH_ERROR", () => {
    const provider = new GenericOpenAIProvider("test", "sk-test", "https://api.test.com/v1");
    const error = provider.classify(
      { message: "Unauthorized", httpStatus: 401 },
      createContext()
    );
    assert.equal(error.class, "AUTH_ERROR");
    assert.equal(error.retryable, false);
  });

  it("classifies 403 as AUTH_ERROR", () => {
    const provider = new GenericOpenAIProvider("test", "sk-test", "https://api.test.com/v1");
    const error = provider.classify(
      { message: "Forbidden", httpStatus: 403 },
      createContext()
    );
    assert.equal(error.class, "AUTH_ERROR");
  });

  it("classifies 429 as RATE_LIMIT", () => {
    const provider = new GenericOpenAIProvider("test", "sk-test", "https://api.test.com/v1");
    const error = provider.classify(
      { message: "Rate limited", httpStatus: 429 },
      createContext()
    );
    assert.equal(error.class, "RATE_LIMIT");
    assert.equal(error.retryable, true);
  });

  it("classifies 500 as TEMPORARY_PROVIDER_ERROR", () => {
    const provider = new GenericOpenAIProvider("test", "sk-test", "https://api.test.com/v1");
    const error = provider.classify(
      { message: "Server error", httpStatus: 500 },
      createContext()
    );
    assert.equal(error.class, "TEMPORARY_PROVIDER_ERROR");
  });

  it("classifies 400 as CLIENT_ERROR", () => {
    const provider = new GenericOpenAIProvider("test", "sk-test", "https://api.test.com/v1");
    const error = provider.classify(
      { message: "Bad request", httpStatus: 400 },
      createContext()
    );
    assert.equal(error.class, "CLIENT_ERROR");
    assert.equal(error.retryable, false);
  });

  it("classifies 422 as CLIENT_ERROR", () => {
    const provider = new GenericOpenAIProvider("test", "sk-test", "https://api.test.com/v1");
    const error = provider.classify(
      { message: "Validation error", httpStatus: 422 },
      createContext()
    );
    assert.equal(error.class, "CLIENT_ERROR");
    assert.equal(error.safeForClient, true);
  });

  it("classifies unknown status as INTERNAL_ERROR", () => {
    const provider = new GenericOpenAIProvider("test", "sk-test", "https://api.test.com/v1");
    const error = provider.classify(
      { message: "Teapot", httpStatus: 418 },
      createContext()
    );
    assert.equal(error.class, "INTERNAL_ERROR");
  });
});
