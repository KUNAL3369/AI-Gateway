import { describe, it, before, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import Fastify from "fastify";
import type { FastifyInstance } from "fastify";
import type { GatewayConfig } from "@aigateway/core";

import {
  registerRequestIdPlugin,
  registerRequestLogging,
  createAuthConfig,
  registerAuthHooks,
  createRateLimitConfig,
  registerRateLimitHooks
} from "./plugins.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const DEFAULT_CONFIG: GatewayConfig = {
  server: { host: "127.0.0.1", port: 0 },
  providers: {},
  accounts: [],
  aliases: {},
  affinity: {}
};

async function createTestApp(): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });
  return app;
}

describe("Plugins", () => {
  afterEach(() => {
    mock.restoreAll();
    delete process.env.AIGATEWAY_API_KEY;
    delete process.env.AIGATEWAY_RATE_LIMIT;
  });

  // -----------------------------------------------------------------------
  // Request ID plugin
  // -----------------------------------------------------------------------
  describe("registerRequestIdPlugin", () => {
    it("adds x-request-id header to responses without one", async () => {
      const app = await createTestApp();
      registerRequestIdPlugin(app);
      app.get("/test", async () => ({ ok: true }));

      const response = await app.inject({ method: "GET", url: "/test" });
      assert.ok(response.headers["x-request-id"], "x-request-id should be set");
      assert.ok(
        (response.headers["x-request-id"] as string).startsWith("req-"),
        "should start with req-"
      );
    });

    it("preserves client-provided x-request-id", async () => {
      const app = await createTestApp();
      registerRequestIdPlugin(app);
      app.get("/test", async () => ({ ok: true }));

      const response = await app.inject({
        method: "GET",
        url: "/test",
        headers: { "x-request-id": "client-id-123" }
      });
      assert.equal(response.headers["x-request-id"], "client-id-123");
    });

    it("sets a unique request ID for each request", async () => {
      const app = await createTestApp();
      registerRequestIdPlugin(app);
      app.get("/test", async () => ({ ok: true }));

      const r1 = await app.inject({ method: "GET", url: "/test" });
      const r2 = await app.inject({ method: "GET", url: "/test" });
      assert.notEqual(r1.headers["x-request-id"], r2.headers["x-request-id"]);
    });
  });

  // -----------------------------------------------------------------------
  // Request logging plugin
  // -----------------------------------------------------------------------
  describe("registerRequestLogging", () => {
    it("logs request completion without throwing", async () => {
      const app = await createTestApp();
      registerRequestLogging(app);
      app.get("/test", async () => ({ ok: true }));

      await app.inject({ method: "GET", url: "/test" });
      assert.ok(true, "logging completed without error");
    });
  });

  // -----------------------------------------------------------------------
  // Auth config
  // -----------------------------------------------------------------------
  describe("createAuthConfig", () => {
    it("returns requireAuth false when no API key is set", () => {
      const config = createAuthConfig(DEFAULT_CONFIG);
      assert.equal(config.requireAuth, false);
      assert.deepEqual(config.apiKeys, []);
    });

    it("returns requireAuth true when API key is set", () => {
      process.env.AIGATEWAY_API_KEY = "sk-test-key-123";
      const config = createAuthConfig(DEFAULT_CONFIG);
      assert.equal(config.requireAuth, true);
      assert.deepEqual(config.apiKeys, ["sk-test-key-123"]);
    });

    it("uses authorization header by default", () => {
      const config = createAuthConfig(DEFAULT_CONFIG);
      assert.equal(config.headerName, "authorization");
    });
  });

  // -----------------------------------------------------------------------
  // Auth hooks
  // -----------------------------------------------------------------------
  describe("registerAuthHooks", () => {
    it("passes through when auth is disabled", async () => {
      const app = await createTestApp();
      registerAuthHooks(app, {
        apiKeys: [],
        requireAuth: false,
        headerName: "authorization"
      });
      app.get("/test", async () => ({ ok: true }));

      const response = await app.inject({ method: "GET", url: "/test" });
      assert.equal(response.statusCode, 200);
    });

    it("returns 401 when no auth header is provided", async () => {
      const app = await createTestApp();
      registerAuthHooks(app, {
        apiKeys: ["valid-key"],
        requireAuth: true,
        headerName: "authorization"
      });
      app.get("/test", async () => ({ ok: true }));

      const response = await app.inject({ method: "GET", url: "/test" });
      assert.equal(response.statusCode, 401);
    });

    it("returns 401 when invalid Bearer token is provided", async () => {
      const app = await createTestApp();
      registerAuthHooks(app, {
        apiKeys: ["valid-key"],
        requireAuth: true,
        headerName: "authorization"
      });
      app.get("/test", async () => ({ ok: true }));

      const response = await app.inject({
        method: "GET",
        url: "/test",
        headers: { authorization: "Bearer invalid-key" }
      });
      assert.equal(response.statusCode, 401);
    });

    it("allows access with valid Bearer token", async () => {
      const app = await createTestApp();
      registerAuthHooks(app, {
        apiKeys: ["valid-key"],
        requireAuth: true,
        headerName: "authorization"
      });
      app.get("/test", async () => ({ ok: true }));

      const response = await app.inject({
        method: "GET",
        url: "/test",
        headers: { authorization: "Bearer valid-key" }
      });
      assert.equal(response.statusCode, 200);
    });

    it("handles API key without Bearer prefix", async () => {
      const app = await createTestApp();
      registerAuthHooks(app, {
        apiKeys: ["valid-key"],
        requireAuth: true,
        headerName: "authorization"
      });
      app.get("/test", async () => ({ ok: true }));

      const response = await app.inject({
        method: "GET",
        url: "/test",
        headers: { authorization: "valid-key" }
      });
      assert.equal(response.statusCode, 200);
    });

    it("returns proper error body on auth failure", async () => {
      const app = await createTestApp();
      registerAuthHooks(app, {
        apiKeys: ["valid-key"],
        requireAuth: true,
        headerName: "authorization"
      });
      app.get("/test", async () => ({ ok: true }));

      const response = await app.inject({ method: "GET", url: "/test" });
      const body = JSON.parse(response.payload);
      assert.equal(body.error.code, "AUTH_REQUIRED");
      assert.equal(body.error.type, "authentication_error");
    });
  });

  // -----------------------------------------------------------------------
  // Rate limit config
  // -----------------------------------------------------------------------
  describe("createRateLimitConfig", () => {
    it("returns disabled config when env var is not set", () => {
      const config = createRateLimitConfig();
      assert.equal(config.enabled, false);
      assert.equal(config.maxRequests, 100);
      assert.equal(config.windowMs, 60_000);
    });

    it("returns enabled config when env var is set", () => {
      process.env.AIGATEWAY_RATE_LIMIT = "50";
      const config = createRateLimitConfig();
      assert.equal(config.enabled, true);
      assert.equal(config.maxRequests, 50);
    });

    it("falls back to 100 when env var is NaN", () => {
      process.env.AIGATEWAY_RATE_LIMIT = "not-a-number";
      const config = createRateLimitConfig();
      assert.equal(config.maxRequests, 100);
    });
  });

  // -----------------------------------------------------------------------
  // Rate limit hooks
  // -----------------------------------------------------------------------
  describe("registerRateLimitHooks", () => {
    it("passes through when disabled", async () => {
      const app = await createTestApp();
      registerRateLimitHooks(app, {
        maxRequests: 100,
        windowMs: 60_000,
        enabled: false
      });
      app.get("/test", async () => ({ ok: true }));

      const response = await app.inject({ method: "GET", url: "/test" });
      assert.equal(response.statusCode, 200);
    });

    it("sets rate-limit headers on responses", async () => {
      const app = await createTestApp();
      registerRequestIdPlugin(app);
      registerAuthHooks(app, {
        apiKeys: ["test-key"],
        requireAuth: true,
        headerName: "authorization"
      });
      registerRateLimitHooks(app, {
        maxRequests: 100,
        windowMs: 60_000,
        enabled: true
      });
      app.get("/test", async () => ({ ok: true }));

      const response = await app.inject({
        method: "GET",
        url: "/test",
        headers: { authorization: "Bearer test-key" }
      });
      assert.equal(response.statusCode, 200);
      assert.ok(response.headers["x-ratelimit-limit"], "rate-limit header should be set");
      assert.ok(response.headers["x-ratelimit-remaining"], "remaining header should be set");
      assert.ok(response.headers["x-ratelimit-reset"], "reset header should be set");
    });

    it("returns 429 when rate limit is exceeded", async () => {
      const app = await createTestApp();
      registerRequestIdPlugin(app);
      registerAuthHooks(app, {
        apiKeys: ["test-key"],
        requireAuth: true,
        headerName: "authorization"
      });
      registerRateLimitHooks(app, {
        maxRequests: 2,
        windowMs: 60_000,
        enabled: true
      });
      app.get("/test", async () => ({ ok: true }));

      const headers = { authorization: "Bearer test-key" };

      // First two requests should succeed
      const r1 = await app.inject({ method: "GET", url: "/test", headers });
      assert.equal(r1.statusCode, 200);

      const r2 = await app.inject({ method: "GET", url: "/test", headers });
      assert.equal(r2.statusCode, 200);

      // Third request should be rate-limited
      const r3 = await app.inject({ method: "GET", url: "/test", headers });
      assert.equal(r3.statusCode, 429);
      const body = JSON.parse(r3.payload);
      assert.equal(body.error.code, "RATE_LIMIT_EXCEEDED");
    });
  });
});
