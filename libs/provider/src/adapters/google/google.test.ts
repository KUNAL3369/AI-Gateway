import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { RequestContext } from "@aigateway/core";
import { GoogleProvider } from "./index.js";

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

describe("GoogleProvider", () => {
  it("has name 'google'", () => {
    const provider = new GoogleProvider("AIza-test");
    assert.equal(provider.name(), "google");
  });

  it("classifies 401 as AUTH_ERROR", () => {
    const provider = new GoogleProvider("AIza-test");
    const error = provider.classify(
      { message: "Unauthorized", httpStatus: 401 },
      createContext()
    );
    assert.equal(error.class, "AUTH_ERROR");
    assert.equal(error.retryable, false);
  });

  it("classifies 403 as AUTH_ERROR", () => {
    const provider = new GoogleProvider("AIza-test");
    const error = provider.classify(
      { message: "Forbidden", httpStatus: 403 },
      createContext()
    );
    assert.equal(error.class, "AUTH_ERROR");
    assert.equal(error.accountScoped, true);
  });

  it("classifies 429 as RATE_LIMIT", () => {
    const provider = new GoogleProvider("AIza-test");
    const error = provider.classify(
      { message: "Rate limited", httpStatus: 429 },
      createContext()
    );
    assert.equal(error.class, "RATE_LIMIT");
    assert.equal(error.retryable, true);
  });

  it("classifies 500 as TEMPORARY_PROVIDER_ERROR", () => {
    const provider = new GoogleProvider("AIza-test");
    const error = provider.classify(
      { message: "Server error", httpStatus: 500 },
      createContext()
    );
    assert.equal(error.class, "TEMPORARY_PROVIDER_ERROR");
  });

  it("classifies 400 as CLIENT_ERROR", () => {
    const provider = new GoogleProvider("AIza-test");
    const error = provider.classify(
      { message: "Bad request", httpStatus: 400 },
      createContext()
    );
    assert.equal(error.class, "CLIENT_ERROR");
    assert.equal(error.retryable, false);
    assert.equal(error.safeForClient, true);
  });
});
