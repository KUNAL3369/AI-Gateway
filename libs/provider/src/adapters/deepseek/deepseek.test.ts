import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { DeepSeekProvider } from "./index.js";

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("DeepSeekProvider", () => {
  it("returns correct provider name", () => {
    const provider = new DeepSeekProvider("test-key");
    assert.equal(provider.name(), "deepseek");
  });

  it("classifies 401 as AUTH_ERROR", () => {
    const provider = new DeepSeekProvider("test-key");
    const context = {
      requestId: "test",
      timestamp: new Date().toISOString(),
      stream: false,
      attempt: 1,
      metadata: {},
      abortSignal: new AbortController().signal,
      trace: { entries: [] }
    } as never;

    const error = provider.classify(
      { httpStatus: 401, message: "Unauthorized" },
      context
    );
    assert.equal(error.code, "AUTH_ERROR");
    assert.equal(error.retryable, false);
    assert.equal(error.opensCircuit, true);
  });

  it("classifies 429 as RATE_LIMIT", () => {
    const provider = new DeepSeekProvider("test-key");
    const context = {
      requestId: "test",
      timestamp: new Date().toISOString(),
      stream: false,
      attempt: 1,
      metadata: {},
      abortSignal: new AbortController().signal,
      trace: { entries: [] }
    } as never;

    const error = provider.classify(
      { httpStatus: 429, message: "Rate limited" },
      context
    );
    assert.equal(error.code, "RATE_LIMIT");
    assert.equal(error.retryable, true);
    assert.equal(error.opensCircuit, true);
  });

  it("classifies 500 as TEMPORARY_PROVIDER_ERROR", () => {
    const provider = new DeepSeekProvider("test-key");
    const context = {
      requestId: "test",
      timestamp: new Date().toISOString(),
      stream: false,
      attempt: 1,
      metadata: {},
      abortSignal: new AbortController().signal,
      trace: { entries: [] }
    } as never;

    const error = provider.classify(
      { httpStatus: 500, message: "Server error" },
      context
    );
    assert.equal(error.code, "TEMPORARY_PROVIDER_ERROR");
    assert.equal(error.retryable, true);
    assert.equal(error.opensCircuit, true);
  });

  it("classifies 400 as CLIENT_ERROR", () => {
    const provider = new DeepSeekProvider("test-key");
    const context = {
      requestId: "test",
      timestamp: new Date().toISOString(),
      stream: false,
      attempt: 1,
      metadata: {},
      abortSignal: new AbortController().signal,
      trace: { entries: [] }
    } as never;

    const error = provider.classify(
      { httpStatus: 400, message: "Bad request" },
      context
    );
    assert.equal(error.code, "CLIENT_ERROR");
    assert.equal(error.retryable, false);
    assert.equal(error.safeForClient, true);
  });

  it("defaults to custom baseUrl when not provided", () => {
    const provider = new DeepSeekProvider("test-key");
    assert.equal(provider.name(), "deepseek");
  });

  it("accepts custom baseUrl", () => {
    const provider = new DeepSeekProvider("test-key", "https://custom.deepseek.com/v1");
    assert.equal(provider.name(), "deepseek");
  });
});
