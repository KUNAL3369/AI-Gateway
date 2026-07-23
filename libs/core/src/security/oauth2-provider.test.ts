/**
 * Tests for OAuth2 Provider — token introspection, userInfo fallback, error handling.
 */

import { describe, it, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { OAuth2Provider } from "./oauth2-provider.js";
import { createInProcessEventBus } from "../application/ports/event-bus.js";
import type { AuthCredentials, OAuth2ProviderConfig } from "./types.js";
import type { EventBus } from "../application/ports/event-bus.js";
import type { SecurityEventMap } from "./events.js";

// ---------------------------------------------------------------------------
// Test data
// ---------------------------------------------------------------------------

const DEFAULT_CONFIG: OAuth2ProviderConfig = {
  clientId: "test-client",
  clientSecret: "test-secret",
  tokenIntrospectionUrl: "https://auth.example.com/oauth2/introspect",
  userInfoUrl: "https://auth.example.com/oauth2/userinfo",
  tokenEndpointAuthMethod: "client_secret_post",
  scopes: ["openid", "profile"]
};

const OAUTH2_CREDENTIALS: AuthCredentials = {
  type: "oauth2",
  token: "test-access-token",
  provider: "test",
  scopes: ["openid"]
};

const INTROSPECTION_RESPONSE = {
  active: true,
  sub: "user-123",
  client_id: "test-client",
  scope: "read write admin",
  exp: Math.floor(Date.now() / 1000) + 3600,
  iat: Math.floor(Date.now() / 1000),
  token_type: "Bearer",
  username: "testuser",
  email: "test@example.com"
};

const USERINFO_RESPONSE = {
  sub: "user-123",
  name: "Test User",
  email: "test@example.com",
  preferred_username: "testuser",
  roles: ["developer", "admin"]
};

interface MockResponse {
  ok: boolean;
  status?: number;
  statusText?: string;
  json: () => Promise<Record<string, unknown>>;
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("OAuth2Provider", () => {
  let provider: OAuth2Provider;
  let eventBus: EventBus<SecurityEventMap>;

  beforeEach(() => {
    eventBus = createInProcessEventBus<SecurityEventMap>();
    provider = new OAuth2Provider(DEFAULT_CONFIG, eventBus);
  });

  it("should return failed for non-oauth2 credentials", async () => {
    const credentials: AuthCredentials = { type: "api_key", key: "test", keyType: "api" };
    const result = await provider.authenticate(credentials);

    assert.equal(result.status, "failed");
    assert.equal(result.failureCode, "INVALID_KEY");
  });

  it("should authenticate via token introspection", async () => {
    const mockFetch = mock.fn<(url: string, init?: RequestInit) => Promise<MockResponse>>(
      async (_url: string, _init?: RequestInit) => ({
        ok: true,
        json: async () => INTROSPECTION_RESPONSE
      })
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const result = await provider.authenticate(OAUTH2_CREDENTIALS);

    assert.equal(result.status, "authenticated");
    assert.ok(result.identity);
    assert.equal(result.identity!.id, "user-123");
    assert.deepEqual(result.identity!.roles, ["read", "write", "admin"]);
    assert.equal(result.identity!.metadata.username, "testuser");
    assert.equal(result.identity!.metadata.email, "test@example.com");
  });

  it("should fallback to userInfo when introspection fails", async () => {
    const mockFetch = mock.fn<(url: string, init?: RequestInit) => Promise<MockResponse>>(
      async (_url: string, _init?: RequestInit) => {
        // First call (introspection) fails, second call (userInfo) succeeds
        if (_url.includes("userinfo")) {
          return { ok: true, json: async () => USERINFO_RESPONSE };
        }
        return { ok: false, status: 401, statusText: "Unauthorized", json: async () => ({}) };
      }
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const result = await provider.authenticate(OAUTH2_CREDENTIALS);

    assert.equal(result.status, "authenticated");
    assert.ok(result.identity);
    assert.equal(result.identity!.id, "user-123");
    assert.deepEqual(result.identity!.roles, ["developer", "admin"]);
  });

  it("should fail when both introspection and userInfo fail", async () => {
    const mockFetch = mock.fn<(url: string, init?: RequestInit) => Promise<MockResponse>>(
      async (_url: string, _init?: RequestInit) => ({
        ok: false,
        status: 401,
        statusText: "Unauthorized",
        json: async () => ({})
      })
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const result = await provider.authenticate(OAUTH2_CREDENTIALS);

    assert.equal(result.status, "failed");
    assert.equal(result.failureCode, "INVALID_TOKEN");
  });

  it("should handle network errors gracefully", async () => {
    const mockFetch = mock.fn<(url: string, init?: RequestInit) => Promise<MockResponse>>(
      async (_url: string, _init?: RequestInit) => {
        throw new Error("Network error");
      }
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const result = await provider.authenticate(OAUTH2_CREDENTIALS);

    assert.equal(result.status, "failed");
    assert.ok(result.failureReason?.includes("Network error"));
  });

  it("should handle inactive token from introspection", async () => {
    const mockFetch = mock.fn<(url: string, init?: RequestInit) => Promise<MockResponse>>(
      async (_url: string, _init?: RequestInit) => {
        // First call (introspection) returns inactive, second call (userInfo) fails
        if (_url.includes("userinfo")) {
          return { ok: false, status: 401, statusText: "Unauthorized", json: async () => ({}) };
        }
        return { ok: true, json: async () => ({ active: false, sub: "user-123" }) };
      }
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const result = await provider.authenticate(OAUTH2_CREDENTIALS);

    assert.equal(result.status, "failed");
    assert.equal(result.failureCode, "INVALID_TOKEN");
  });

  it("should extract roles from scope string", async () => {
    const mockFetch = mock.fn<(url: string, init?: RequestInit) => Promise<MockResponse>>(
      async (_url: string, _init?: RequestInit) => ({
        ok: true,
        json: async () => ({ active: true, sub: "user-456", scope: "read write" })
      })
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const result = await provider.authenticate(OAUTH2_CREDENTIALS);

    assert.equal(result.status, "authenticated");
    assert.ok(result.identity);
    assert.deepEqual(result.identity!.roles, ["read", "write"]);
  });

  it("should return default role when no scope provided", async () => {
    const mockFetch = mock.fn<(url: string, init?: RequestInit) => Promise<MockResponse>>(
      async (_url: string, _init?: RequestInit) => ({
        ok: true,
        json: async () => ({ active: true, sub: "user-789" })
      })
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;

    const result = await provider.authenticate(OAUTH2_CREDENTIALS);

    assert.equal(result.status, "authenticated");
    assert.ok(result.identity);
    assert.deepEqual(result.identity!.roles, ["developer"]);
  });
});
