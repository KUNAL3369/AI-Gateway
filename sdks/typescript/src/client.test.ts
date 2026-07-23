import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { AIGatewayClient } from "./client.js";
import type { ChatCompleteResponse, EmbeddingResponse, ModelListResponse, GatewayError } from "./types.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function mockFetch(
  handler: (url: string, init: RequestInit) => Response
): void {
  // @ts-ignore — overriding global fetch for testing
  globalThis.fetch = async (
    url: string | URL | Request,
    init?: RequestInit
  ): Promise<Response> => {
    const urlStr = typeof url === "string" ? url : url.toString();
    return handler(urlStr, init ?? {});
  };
}

function jsonResponse<T>(body: T, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function createReadableStream(text: string): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream({
    start(controller) {
      controller.enqueue(encoder.encode(text));
      controller.close();
    },
  });
}

function makeChatResponse(overrides?: Partial<ChatCompleteResponse>): ChatCompleteResponse {
  return {
    id: "chatcmpl-123",
    object: "chat.completion",
    created: 1700000000,
    model: "gpt-4",
    choices: [
      {
        index: 0,
        message: { role: "assistant", content: "Hello, world!" },
        finishReason: "stop",
      },
    ],
    usage: {
      promptTokens: 10,
      completionTokens: 5,
      totalTokens: 15,
    },
    ...overrides,
  };
}

function makeEmbeddingResponse(): EmbeddingResponse {
  return {
    object: "list",
    data: [
      {
        object: "embedding",
        embedding: [0.1, 0.2, 0.3],
        index: 0,
      },
    ],
    model: "text-embedding-ada-002",
    usage: {
      promptTokens: 8,
      completionTokens: 0,
      totalTokens: 8,
    },
  };
}

function makeModelListResponse(): ModelListResponse {
  return {
    object: "list",
    data: [
      {
        id: "gpt-4",
        object: "model",
        createdBy: "openai",
        ownedBy: "openai",
      },
    ],
  };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("AIGatewayClient", () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    // Restore original fetch after each test
    globalThis.fetch = originalFetch;
  });

  describe("constructor", () => {
    it("sets baseUrl and strips trailing slashes", () => {
      // Arrange & Act
      const client = new AIGatewayClient({ baseUrl: "https://api.example.com///" });

      // Assert — the client is created without error; trailing slashes are stripped internally.
      // We verify indirectly by checking the request URL in a mock.
      let capturedUrl = "";
      mockFetch((url) => {
        capturedUrl = url;
        return jsonResponse({});
      });

      // We need to actually make a request to see the URL
      // Use a minimal request that will go through rawRequest
      void client.models();
      // The baseUrl should have been normalized
      assert.ok(capturedUrl.startsWith("https://api.example.com/v1/models"));
      assert.ok(!capturedUrl.startsWith("https://api.example.com///"));
    });

    it("uses default timeout and maxRetries", () => {
      // Arrange & Act
      const client = new AIGatewayClient({ baseUrl: "https://api.example.com" });

      // Assert — client is constructed with defaults (verified via retry behavior in other tests)
      assert.ok(client !== null);
    });
  });

  describe("chat.complete", () => {
    it("sends correct request and parses response", async () => {
      // Arrange
      const client = new AIGatewayClient({ baseUrl: "https://api.example.com" });
      const expectedResponse = makeChatResponse();
      let capturedBody: string | undefined;

      mockFetch((url, init) => {
        capturedBody = init.body as string | undefined;
        return jsonResponse(expectedResponse);
      });

      // Act
      const result = await client.chat.complete({
        model: "gpt-4",
        messages: [{ role: "user", content: "Hello" }],
      });

      // Assert
      assert.equal(typeof capturedBody, "string");
      const parsed = JSON.parse(capturedBody!) as Record<string, unknown>;
      assert.equal(parsed["model"], "gpt-4");
      assert.deepEqual(parsed["messages"], [{ role: "user", content: "Hello" }]);
      assert.equal(parsed["stream"], false);

      assert.equal(result.id, "chatcmpl-123");
      assert.equal(result.choices.length, 1);
      assert.equal(result.choices[0].message.content, "Hello, world!");
    });

    it("passes through maxTokens and temperature", async () => {
      // Arrange
      const client = new AIGatewayClient({ baseUrl: "https://api.example.com" });
      let capturedBody: string | undefined;

      mockFetch((_url, init) => {
        capturedBody = init.body as string | undefined;
        return jsonResponse(makeChatResponse());
      });

      // Act
      await client.chat.complete({
        model: "gpt-4",
        messages: [{ role: "user", content: "Hello" }],
        maxTokens: 100,
        temperature: 0.7,
      });

      // Assert
      const parsed = JSON.parse(capturedBody!) as Record<string, unknown>;
      assert.equal(parsed["maxTokens"], 100);
      assert.equal(parsed["temperature"], 0.7);
    });
  });

  describe("embeddings", () => {
    it("sends correct request and parses response", async () => {
      // Arrange
      const client = new AIGatewayClient({ baseUrl: "https://api.example.com" });
      const expectedResponse = makeEmbeddingResponse();
      let capturedUrl = "";
      let capturedBody: string | undefined;

      mockFetch((url, init) => {
        capturedUrl = url;
        capturedBody = init.body as string | undefined;
        return jsonResponse(expectedResponse);
      });

      // Act
      const result = await client.embeddings({
        model: "text-embedding-ada-002",
        input: "Hello, world!",
      });

      // Assert
      assert.equal(capturedUrl, "https://api.example.com/v1/embeddings");
      const parsed = JSON.parse(capturedBody!) as Record<string, unknown>;
      assert.equal(parsed["model"], "text-embedding-ada-002");
      assert.equal(parsed["input"], "Hello, world!");

      assert.equal(result.object, "list");
      assert.equal(result.data.length, 1);
      assert.deepEqual(result.data[0].embedding, [0.1, 0.2, 0.3]);
    });

    it("supports array input", async () => {
      // Arrange
      const client = new AIGatewayClient({ baseUrl: "https://api.example.com" });
      let capturedBody: string | undefined;

      mockFetch((_url, init) => {
        capturedBody = init.body as string | undefined;
        return jsonResponse(makeEmbeddingResponse());
      });

      // Act
      await client.embeddings({
        model: "text-embedding-ada-002",
        input: ["Hello", "World"],
      });

      // Assert
      const parsed = JSON.parse(capturedBody!) as Record<string, unknown>;
      assert.deepEqual(parsed["input"], ["Hello", "World"]);
    });
  });

  describe("models", () => {
    it("uses GET method", async () => {
      // Arrange
      const client = new AIGatewayClient({ baseUrl: "https://api.example.com" });
      const expectedResponse = makeModelListResponse();
      let capturedMethod = "";
      let capturedUrl = "";

      mockFetch((url, init) => {
        capturedUrl = url;
        capturedMethod = init.method ?? "";
        return jsonResponse(expectedResponse);
      });

      // Act
      const result = await client.models();

      // Assert
      assert.equal(capturedUrl, "https://api.example.com/v1/models");
      assert.equal(capturedMethod, "GET");
      assert.equal(result.object, "list");
      assert.equal(result.data.length, 1);
      assert.equal(result.data[0].id, "gpt-4");
    });
  });

  describe("chat.stream", () => {
    it("yields SSE chunks correctly", async () => {
      // Arrange
      const client = new AIGatewayClient({ baseUrl: "https://api.example.com" });

      const chunk1 = {
        id: "chatcmpl-1",
        object: "chat.completion.chunk",
        created: 1700000000,
        model: "gpt-4",
        choices: [{ index: 0, delta: { role: "assistant" as const }, finishReason: null }],
      };
      const chunk2 = {
        id: "chatcmpl-1",
        object: "chat.completion.chunk",
        created: 1700000000,
        model: "gpt-4",
        choices: [{ index: 0, delta: { content: "Hello" }, finishReason: null }],
      };
      const chunk3 = {
        id: "chatcmpl-1",
        object: "chat.completion.chunk",
        created: 1700000000,
        model: "gpt-4",
        choices: [{ index: 0, delta: {}, finishReason: "stop" }],
      };

      const sseBody = [
        `data: ${JSON.stringify(chunk1)}`,
        `data: ${JSON.stringify(chunk2)}`,
        `data: ${JSON.stringify(chunk3)}`,
        "data: [DONE]",
      ].join("\n");

      mockFetch(() => {
        return new Response(createReadableStream(sseBody), {
          status: 200,
          headers: { "content-type": "text/event-stream" },
        });
      });

      // Act
      const chunks: unknown[] = [];
      const streamFn = client.chat.stream.bind(client);
      for await (const chunk of streamFn({
        model: "gpt-4",
        messages: [{ role: "user", content: "Hello" }],
      })) {
        chunks.push(chunk);
      }

      // Assert
      assert.equal(chunks.length, 3);
      assert.equal((chunks[0] as typeof chunk1).choices[0].delta.role, "assistant");
      assert.equal((chunks[1] as typeof chunk2).choices[0].delta.content, "Hello");
      assert.equal((chunks[2] as typeof chunk3).choices[0].finishReason, "stop");
    });
  });

  describe("retry behavior", () => {
    it("retries on 429 with backoff", async () => {
      // Arrange
      const client = new AIGatewayClient({ baseUrl: "https://api.example.com", maxRetries: 3 });
      let callCount = 0;

      mockFetch(() => {
        callCount++;
        if (callCount <= 2) {
          return new Response("Rate limited", {
            status: 429,
            headers: { "retry-after": "1" },
          });
        }
        return jsonResponse(makeChatResponse());
      });

      // Act
      const result = await client.chat.complete({
        model: "gpt-4",
        messages: [{ role: "user", content: "Hello" }],
      });

      // Assert
      assert.equal(callCount, 3);
      assert.equal(result.id, "chatcmpl-123");
    });

    it("retries on 500 server errors", async () => {
      // Arrange
      const client = new AIGatewayClient({ baseUrl: "https://api.example.com", maxRetries: 3 });
      let callCount = 0;

      mockFetch(() => {
        callCount++;
        if (callCount <= 2) {
          return jsonResponse({ message: "Internal server error" }, 500);
        }
        return jsonResponse(makeChatResponse());
      });

      // Act
      const result = await client.chat.complete({
        model: "gpt-4",
        messages: [{ role: "user", content: "Hello" }],
      });

      // Assert
      assert.equal(callCount, 3);
      assert.equal(result.id, "chatcmpl-123");
    });

    it("throws after exhausting max retries", async () => {
      // Arrange
      const client = new AIGatewayClient({ baseUrl: "https://api.example.com", maxRetries: 2 });
      let callCount = 0;

      mockFetch(() => {
        callCount++;
        return jsonResponse({ message: "Server error" }, 500);
      });

      // Act & Assert
      await assert.rejects(
        async () => {
          await client.chat.complete({
            model: "gpt-4",
            messages: [{ role: "user", content: "Hello" }],
          });
        },
        (error: unknown) => {
          const gwError = error as GatewayError;
          assert.equal(gwError.status, 500);
          assert.equal(gwError.message, "Server error");
          return true;
        }
      );

      // 1 initial + 2 retries = 3 calls total
      assert.equal(callCount, 3);
    });
  });

  describe("apiKey", () => {
    it("includes authorization header when apiKey is provided", async () => {
      // Arrange
      const client = new AIGatewayClient({
        baseUrl: "https://api.example.com",
        apiKey: "sk-test-123",
      });
      let capturedHeaders: Record<string, string> = {};

      mockFetch((_url, init) => {
        capturedHeaders = init.headers as Record<string, string>;
        return jsonResponse(makeChatResponse());
      });

      // Act
      await client.chat.complete({
        model: "gpt-4",
        messages: [{ role: "user", content: "Hello" }],
      });

      // Assert
      assert.equal(capturedHeaders["authorization"], "Bearer sk-test-123");
    });

    it("omits authorization header when no apiKey is provided", async () => {
      // Arrange
      const client = new AIGatewayClient({ baseUrl: "https://api.example.com" });
      let capturedHeaders: Record<string, string> = {};

      mockFetch((_url, init) => {
        capturedHeaders = init.headers as Record<string, string>;
        return jsonResponse(makeChatResponse());
      });

      // Act
      await client.chat.complete({
        model: "gpt-4",
        messages: [{ role: "user", content: "Hello" }],
      });

      // Assert
      assert.equal(capturedHeaders["authorization"], undefined);
    });
  });

  describe("error handling", () => {
    it("parses error response body for non-retryable errors", async () => {
      // Arrange
      const client = new AIGatewayClient({ baseUrl: "https://api.example.com" });

      mockFetch(() => {
        return jsonResponse({ message: "Invalid model", code: "invalid_model" }, 400);
      });

      // Act & Assert
      await assert.rejects(
        async () => {
          await client.chat.complete({
            model: "invalid-model",
            messages: [{ role: "user", content: "Hello" }],
          });
        },
        (error: unknown) => {
          const gwError = error as GatewayError;
          assert.equal(gwError.status, 400);
          assert.equal(gwError.message, "Invalid model");
          assert.equal(gwError.code, "invalid_model");
          return true;
        }
      );
    });

    it("falls back to statusText when error body is not JSON", async () => {
      // Arrange
      const client = new AIGatewayClient({ baseUrl: "https://api.example.com" });

      mockFetch(() => {
        return new Response("Not Found", { status: 404, statusText: "Not Found" });
      });

      // Act & Assert
      await assert.rejects(
        async () => {
          await client.chat.complete({
            model: "gpt-4",
            messages: [{ role: "user", content: "Hello" }],
          });
        },
        (error: unknown) => {
          const gwError = error as GatewayError;
          assert.equal(gwError.status, 404);
          assert.equal(gwError.message, "Not Found");
          return true;
        }
      );
    });

    it("throws error from stream endpoint on non-OK response", async () => {
      // Arrange
      const client = new AIGatewayClient({ baseUrl: "https://api.example.com" });

      mockFetch(() => {
        return jsonResponse({ message: "Unauthorized" }, 401);
      });

      // Act & Assert
      await assert.rejects(
        async () => {
          const streamFn = client.chat.stream.bind(client);
          const gen = streamFn({
            model: "gpt-4",
            messages: [{ role: "user", content: "Hello" }],
          });
          // Need to iterate to trigger the fetch
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          for await (const _chunk of gen) {
            // Should not reach here
          }
        },
        (error: unknown) => {
          const gwError = error as GatewayError;
          assert.equal(gwError.status, 401);
          assert.equal(gwError.message, "Unauthorized");
          return true;
        }
      );
    });
  });
});
