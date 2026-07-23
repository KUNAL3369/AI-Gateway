import { describe, it } from "node:test";
import assert from "node:assert/strict";
import type { GatewayConfig } from "@aigateway/core";
import { buildOpenAPISpec } from "./openapi.js";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const MINIMAL_CONFIG: GatewayConfig = {
  server: { host: "127.0.0.1", port: 8080 },
  providers: {},
  accounts: [],
  aliases: {},
  affinity: {}
};

const FULL_CONFIG: GatewayConfig = {
  server: { host: "0.0.0.0", port: 3000 },
  providers: {
    openai: {
      type: "openai",
      enabled: true,
      baseUrl: "https://api.openai.com/v1"
    },
    anthropic: {
      type: "anthropic",
      enabled: true,
      baseUrl: "https://api.anthropic.com"
    },
    disabledProvider: {
      type: "disabled",
      enabled: false,
      baseUrl: "https://example.com"
    }
  },
  accounts: [],
  aliases: {
    "gpt-4": {
      name: "gpt-4",
      routes: [{ providerId: "openai", model: "gpt-4-turbo" }]
    }
  },
  affinity: {}
};

describe("OpenAPI Spec", () => {
  describe("buildOpenAPISpec", () => {
    it("returns a valid OpenAPI 3.1 specification", () => {
      const spec = buildOpenAPISpec(MINIMAL_CONFIG);
      assert.equal(spec.openapi, "3.1.0");
      assert.equal(spec.info.title, "AIGateway API");
      assert.equal(typeof spec.info.description, "string");
    });

    it("sets the server URL from config", () => {
      const spec = buildOpenAPISpec(MINIMAL_CONFIG);
      assert.equal(spec.servers.length, 1);
      assert.ok(spec.servers[0]?.url.includes("127.0.0.1:8080"));
      assert.equal(spec.servers[0]?.description, "AIGateway instance");
    });

    it("lists enabled providers in description", () => {
      const spec = buildOpenAPISpec(FULL_CONFIG);
      assert.ok(spec.info.description.includes("openai"));
      assert.ok(spec.info.description.includes("anthropic"));
      assert.ok(!spec.info.description.includes("disabledProvider"));
    });

    it("includes all expected paths", () => {
      const spec = buildOpenAPISpec(MINIMAL_CONFIG);
      const paths = Object.keys(spec.paths);
      assert.ok(paths.includes("/v1/chat/completions"));
      assert.ok(paths.includes("/v1/embeddings"));
      assert.ok(paths.includes("/v1/responses"));
      assert.ok(paths.includes("/v1/models"));
      assert.ok(paths.includes("/health"));
      assert.ok(paths.includes("/ready"));
      assert.ok(paths.includes("/version"));
      assert.ok(paths.includes("/openapi.json"));
    });

    it("has all required schemas in components", () => {
      const spec = buildOpenAPISpec(MINIMAL_CONFIG);
      const schemas = Object.keys(spec.components.schemas);
      assert.ok(schemas.includes("ChatCompletionRequest"));
      assert.ok(schemas.includes("ChatCompletionResponse"));
      assert.ok(schemas.includes("EmbeddingRequest"));
      assert.ok(schemas.includes("EmbeddingResponse"));
      assert.ok(schemas.includes("ResponsesRequest"));
      assert.ok(schemas.includes("ResponsesResponse"));
      assert.ok(schemas.includes("ModelList"));
      assert.ok(schemas.includes("VersionInfo"));
    });

    it("includes security scheme for bearer auth", () => {
      const spec = buildOpenAPISpec(MINIMAL_CONFIG);
      assert.ok(spec.components.securitySchemes?.bearerAuth !== undefined);
      const scheme = spec.components.securitySchemes.bearerAuth as Record<string, unknown>;
      assert.equal(scheme.type, "http");
      assert.equal(scheme.scheme, "bearer");
    });

    it("requires bearer auth globally", () => {
      const spec = buildOpenAPISpec(MINIMAL_CONFIG);
      assert.ok(Array.isArray(spec.security));
      assert.ok(spec.security.length > 0);
      assert.ok(spec.security[0]?.bearerAuth !== undefined);
    });

    it("marks chat completions as streaming-capable", () => {
      const spec = buildOpenAPISpec(MINIMAL_CONFIG);
      const chatPath = spec.paths["/v1/chat/completions"];
      const post = chatPath?.post as Record<string, unknown>;
      assert.equal(post["x-streaming"], true);
    });

    it("defines HTTP error responses for chat", () => {
      const spec = buildOpenAPISpec(MINIMAL_CONFIG);
      const chatPath = spec.paths["/v1/chat/completions"];
      const post = chatPath?.post as Record<string, unknown>;
      const responses = post.responses as Record<string, unknown>;
      assert.ok(responses["401"] !== undefined, "401 response should exist");
      assert.ok(responses["429"] !== undefined, "429 response should exist");
      assert.ok(responses["502"] !== undefined, "502 response should exist");
    });

    it("defines readiness check with 503 response", () => {
      const spec = buildOpenAPISpec(MINIMAL_CONFIG);
      const readyPath = spec.paths["/ready"];
      const get = readyPath?.get as Record<string, unknown>;
      const responses = get.responses as Record<string, unknown>;
      assert.ok(responses["503"] !== undefined);
    });
  });
});
