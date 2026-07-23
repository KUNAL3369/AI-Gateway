import { describe, it } from "node:test";
import assert from "node:assert/strict";

import {
  serializeStartChunk,
  serializeContentChunk,
  serializeFinishChunk,
  createErrorChunk,
  serializeSSEChunk,
  DONE_MARKER,
  setSSEHeaders,
  isClientDisconnected,
  nextSSEId,
  getSSECreated,
  resetSSECounter,
  resetSSECreated,
  nextRequestId
} from "./streaming.js";
import type { SSEChunk } from "./streaming.js";

describe("SSE Utilities", () => {
  // -----------------------------------------------------------------------
  // serializeStartChunk (direct string builder)
  // -----------------------------------------------------------------------
  describe("serializeStartChunk", () => {
    it("produces valid SSE start chunk with given model", () => {
      resetSSECounter();
      resetSSECreated();
      const result = serializeStartChunk("gpt-4");
      assert.ok(result.startsWith("data: "), "should start with 'data: '");
      assert.ok(result.endsWith("\n\n"), "should end with double newline");

      // Parse the JSON payload
      const jsonStr = result.slice(6, -2); // strip "data: " and "\n\n"
      const parsed = JSON.parse(jsonStr) as SSEChunk;

      assert.equal(parsed.object, "chat.completion.chunk");
      assert.equal(parsed.model, "gpt-4");
      assert.ok(parsed.id.startsWith("chatcmpl-"), "id should start with chatcmpl-");
      assert.equal(typeof parsed.created, "number");
      assert.equal(parsed.choices.length, 1);
    });

    it("sets role to assistant with empty content", () => {
      resetSSECounter();
      resetSSECreated();
      const result = serializeStartChunk("claude-sonnet-5");
      const jsonStr = result.slice(6, -2);
      const parsed = JSON.parse(jsonStr) as SSEChunk;

      assert.equal(parsed.choices[0]?.delta.role, "assistant");
      assert.equal(parsed.choices[0]?.delta.content, "");
      assert.equal(parsed.choices[0]?.finish_reason, null);
    });
  });

  // -----------------------------------------------------------------------
  // serializeContentChunk
  // -----------------------------------------------------------------------
  describe("serializeContentChunk", () => {
    it("produces valid SSE content chunk with given text", () => {
      resetSSECounter();
      resetSSECreated();
      const result = serializeContentChunk("gpt-4", "Hello world");
      assert.ok(result.startsWith("data: "));
      assert.ok(result.endsWith("\n\n"));

      const jsonStr = result.slice(6, -2);
      const parsed = JSON.parse(jsonStr) as SSEChunk;
      assert.equal(parsed.model, "gpt-4");
      assert.equal(parsed.choices[0]?.delta.content, "Hello world");
      assert.equal(parsed.choices[0]?.finish_reason, null);
    });

    it("handles empty content string", () => {
      const result = serializeContentChunk("gpt-4", "");
      const jsonStr = result.slice(6, -2);
      const parsed = JSON.parse(jsonStr) as SSEChunk;
      assert.equal(parsed.choices[0]?.delta.content, "");
    });

    it("escapes special characters in content", () => {
      const result = serializeContentChunk("gpt-4", 'He said "hello" with a newline\nhere');
      const jsonStr = result.slice(6, -2);
      const parsed = JSON.parse(jsonStr) as SSEChunk;
      assert.equal(parsed.choices[0]?.delta.content, 'He said "hello" with a newline\nhere');
    });
  });

  // -----------------------------------------------------------------------
  // serializeFinishChunk
  // -----------------------------------------------------------------------
  describe("serializeFinishChunk", () => {
    it("creates a finish chunk with stop reason by default", () => {
      const result = serializeFinishChunk("gpt-4");
      const jsonStr = result.slice(6, -2);
      const parsed = JSON.parse(jsonStr) as SSEChunk;
      assert.equal(parsed.choices[0]?.finish_reason, "stop");
      assert.deepEqual(parsed.choices[0]?.delta, {});
    });

    it("uses custom finish reason when provided", () => {
      const result = serializeFinishChunk("gpt-4", "length");
      const jsonStr = result.slice(6, -2);
      const parsed = JSON.parse(jsonStr) as SSEChunk;
      assert.equal(parsed.choices[0]?.finish_reason, "length");
    });
  });

  // -----------------------------------------------------------------------
  // createErrorChunk
  // -----------------------------------------------------------------------
  describe("createErrorChunk", () => {
    it("creates an error chunk with message", () => {
      const result = createErrorChunk("Something went wrong");
      const parsed = JSON.parse(result);
      assert.equal(parsed.error.message, "Something went wrong");
      assert.equal(parsed.error.code, undefined);
    });

    it("includes code when provided", () => {
      const result = createErrorChunk("Rate limited", "RATE_LIMITED");
      const parsed = JSON.parse(result);
      assert.equal(parsed.error.message, "Rate limited");
      assert.equal(parsed.error.code, "RATE_LIMITED");
    });
  });

  // -----------------------------------------------------------------------
  // serializeSSEChunk (backward-compatible — accepts SSEChunk objects)
  // -----------------------------------------------------------------------
  describe("serializeSSEChunk", () => {
    it("serializes a content chunk object to SSE format", () => {
      const chunk: SSEChunk = {
        id: "chatcmpl-test",
        object: "chat.completion.chunk",
        created: 1234567890,
        model: "gpt-4",
        choices: [{ index: 0, delta: { content: "hello" }, finish_reason: null }]
      };
      const serialized = serializeSSEChunk(chunk);
      assert.ok(serialized.startsWith("data: "), "should start with 'data: '");
      assert.ok(serialized.endsWith("\n\n"), "should end with double newline");

      const parsed = JSON.parse(serialized.slice(6).trim());
      assert.equal(parsed.model, "gpt-4");
      assert.equal(parsed.choices[0].delta.content, "hello");
    });

    it("serializes a start chunk object correctly", () => {
      const chunk: SSEChunk = {
        id: "chatcmpl-test",
        object: "chat.completion.chunk",
        created: 1234567890,
        model: "gpt-4",
        choices: [{ index: 0, delta: { role: "assistant", content: "" }, finish_reason: null }]
      };
      const serialized = serializeSSEChunk(chunk);
      const parsed = JSON.parse(serialized.slice(6).trim());
      assert.equal(parsed.object, "chat.completion.chunk");
      assert.equal(parsed.choices[0].delta.role, "assistant");
    });

    it("uses JSON.stringify fallback for unknown shapes", () => {
      const chunk: SSEChunk = {
        id: "chatcmpl-test",
        object: "chat.completion.chunk",
        created: 1234567890,
        model: "gpt-4",
        choices: [{ index: 1, delta: { tool_calls: [] }, finish_reason: null }]
      };
      // Should fall through to JSON.stringify for non-standard chunks
      const serialized = serializeSSEChunk(chunk);
      const parsed = JSON.parse(serialized.slice(6).trim());
      assert.equal(parsed.choices[0].index, 1);
    });
  });

  // -----------------------------------------------------------------------
  // DONE_MARKER
  // -----------------------------------------------------------------------
  describe("DONE_MARKER", () => {
    it("is the correct SSE done marker", () => {
      assert.equal(DONE_MARKER, "data: [DONE]\n\n");
    });
  });

  // -----------------------------------------------------------------------
  // setSSEHeaders
  // -----------------------------------------------------------------------
  describe("setSSEHeaders", () => {
    it("sets content-type to text/event-stream", () => {
      const headers = setSSEHeaders({});
      assert.equal(headers["content-type"], "text/event-stream");
    });

    it("sets cache-control to no-cache", () => {
      const headers = setSSEHeaders({});
      assert.equal(headers["cache-control"], "no-cache");
    });

    it("sets connection to keep-alive", () => {
      const headers = setSSEHeaders({});
      assert.equal(headers.connection, "keep-alive");
    });

    it("merges with additional headers", () => {
      const headers = setSSEHeaders({ "x-custom": "value" });
      assert.equal(headers["x-custom"], "value");
      assert.equal(headers["content-type"], "text/event-stream");
    });

    it("allows overriding defaults", () => {
      const headers = setSSEHeaders({ "cache-control": "private" });
      assert.equal(headers["cache-control"], "private");
    });
  });

  // -----------------------------------------------------------------------
  // isClientDisconnected
  // -----------------------------------------------------------------------
  describe("isClientDisconnected", () => {
    it("returns true when signal is aborted", () => {
      const controller = new AbortController();
      controller.abort();
      assert.equal(isClientDisconnected(controller.signal), true);
    });

    it("returns false when signal is not aborted and no request closed", () => {
      const controller = new AbortController();
      assert.equal(isClientDisconnected(controller.signal), false);
    });

    it("returns true when requestClosed is true", () => {
      const controller = new AbortController();
      assert.equal(isClientDisconnected(controller.signal, true), true);
    });

    it("returns false when both conditions are false", () => {
      const controller = new AbortController();
      assert.equal(isClientDisconnected(controller.signal, false), false);
    });
  });

  // -----------------------------------------------------------------------
  // Atomic counter utilities
  // -----------------------------------------------------------------------
  describe("nextRequestId", () => {
    it("generates monotonically increasing IDs", () => {
      const id1 = nextRequestId();
      const id2 = nextRequestId();
      const id3 = nextRequestId();
      assert.ok(id1.startsWith("req-"), "should start with 'req-'");
      assert.ok(id2.startsWith("req-"), "should start with 'req-'");
      assert.ok(id3 > id2, "should be monotonically increasing");
    });
  });

  describe("nextSSEId", () => {
    it("generates monotonically increasing chunk IDs", () => {
      resetSSECounter();
      const id1 = nextSSEId();
      const id2 = nextSSEId();
      assert.ok(id1.startsWith("chatcmpl-"), "should start with 'chatcmpl-'");
      assert.ok(id2 > id1, "should be monotonically increasing");
    });
  });

  describe("getSSECreated", () => {
    it("returns a Unix timestamp (number)", () => {
      resetSSECreated();
      const ts = getSSECreated();
      assert.equal(typeof ts, "number");
      assert.ok(ts > 1700000000, "should be a recent Unix timestamp");
    });
  });
});
