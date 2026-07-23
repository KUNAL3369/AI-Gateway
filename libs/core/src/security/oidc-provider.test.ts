/**
 * Tests for OIDC Provider — discovery document fetch, JWKS validation, claim mapping.
 */

import { describe, it, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { OidcProvider } from "./oidc-provider.js";
import { createInProcessEventBus } from "../application/ports/event-bus.js";
import type { AuthCredentials } from "./types.js";
import type { EventBus } from "../application/ports/event-bus.js";
import type { SecurityEventMap } from "./events.js";

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

interface MockResponse {
  ok: boolean;
  status?: number;
  statusText?: string;
  json: () => Promise<Record<string, unknown>>;
}

// ---------------------------------------------------------------------------
// Test data
// ---------------------------------------------------------------------------

const DEFAULT_CONFIG = {
  issuer: "https://idp.example.com",
  clientId: "test-client",
  clientSecret: "test-secret",
  discoveryUrl: "https://idp.example.com/.well-known/openid-configuration",
  scopes: ["openid", "profile", "email"]
};

const OIDC_CREDENTIALS: AuthCredentials = {
  type: "oidc",
  idToken: "header.payload.signature"
};

const DISCOVERY_DOCUMENT = {
  issuer: "https://idp.example.com",
  authorization_endpoint: "https://idp.example.com/authorize",
  token_endpoint: "https://idp.example.com/token",
  userinfo_endpoint: "https://idp.example.com/userinfo",
  jwks_uri: "https://idp.example.com/.well-known/jwks.json"
};

const JWKS = {
  keys: [
    {
      kty: "RSA",
      kid: "key-1",
      n: "0vx7agoebGcQSuuPiLJXZptN9nndrQmbXEps2aiAFbWhM78LhWx4cbbfAAtVT86zwu1RK7aPFFxuhDR1L6tSoc_BJECPebWKRXjBZCiFV4n3oknjhMstn64tZ_2W-5JsGY4Hc5n9yBXArwl93lqt7_RN5w6Cf0h4QyQ5v-65YGjQR0_FDW2QvzqY368QQMicAtaSqzs8KJZgnYb9c7d0zgdAZHzu6qMQvRL5hajrn1n91CbOpbISD08qNLyrdkt-bFTWhAI4vMQFh6WeZu0fM4lFd2NcRwr3XPksINHaQ-G_xBniIqbw0Ls1jF44-csFCur-kEgU8awapJzKnqDKgw",
      e: "AQAB",
      alg: "RS256",
      use: "sig"
    }
  ]
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("OidcProvider", () => {
  let eventBus: EventBus<SecurityEventMap>;

  beforeEach(() => {
    eventBus = createInProcessEventBus<SecurityEventMap>();
  });

  it("should return failed for non-oidc credentials", async () => {
    const mockFetch = mock.fn<(url: string, init?: RequestInit) => Promise<MockResponse>>(
      async (_url: string, _init?: RequestInit) => ({ ok: false, status: 404, json: async () => ({}) })
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;
    const provider = new OidcProvider(DEFAULT_CONFIG, eventBus);
    const credentials: AuthCredentials = { type: "api_key", key: "test", keyType: "api" };
    const result = await provider.authenticate(credentials);

    assert.equal(result.status, "failed");
    assert.equal(result.failureCode, "INVALID_TOKEN");
  });

  it("should fetch discovery document", async () => {
    const mockFetch = mock.fn<(url: string, init?: RequestInit) => Promise<MockResponse>>(
      async (_url: string, _init?: RequestInit) => {
        if (_url.includes(".well-known")) {
          return { ok: true, json: async () => DISCOVERY_DOCUMENT };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      }
    );
    // JWKS response
    mockFetch.mock.mockImplementationOnce(async (_url: string, _init?: RequestInit) => ({
      ok: true,
      json: async () => JWKS
    }));

    globalThis.fetch = mockFetch as unknown as typeof fetch;
    const provider = new OidcProvider(DEFAULT_CONFIG, eventBus);
    await provider.authenticate(OIDC_CREDENTIALS);

    assert.ok(mockFetch.mock.callCount() > 0);
  });

  it("should handle discovery document fetch failure", async () => {
    const mockFetch = mock.fn<(url: string, init?: RequestInit) => Promise<MockResponse>>(
      async (_url: string, _init?: RequestInit) => ({
        ok: false,
        status: 500,
        statusText: "Internal Server Error",
        json: async () => ({})
      })
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;
    const provider = new OidcProvider(DEFAULT_CONFIG, eventBus);
    const result = await provider.authenticate(OIDC_CREDENTIALS);

    assert.equal(result.status, "failed");
    assert.ok(result.failureReason?.includes("Failed to fetch"));
  });

  it("should handle network errors gracefully", async () => {
    const mockFetch = mock.fn<(url: string, init?: RequestInit) => Promise<MockResponse>>(
      async (_url: string, _init?: RequestInit) => {
        throw new Error("Network error");
      }
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;
    const provider = new OidcProvider(DEFAULT_CONFIG, eventBus);
    const result = await provider.authenticate(OIDC_CREDENTIALS);

    assert.equal(result.status, "failed");
    assert.ok(result.failureReason?.includes("Network error"));
  });

  it("should validate ID token format", async () => {
    const mockFetch = mock.fn<(url: string, init?: RequestInit) => Promise<MockResponse>>(
      async (_url: string, _init?: RequestInit) => {
        if (_url.includes(".well-known")) {
          return { ok: true, json: async () => DISCOVERY_DOCUMENT };
        }
        if (_url.includes("jwks")) {
          return { ok: true, json: async () => JWKS };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      }
    );
    globalThis.fetch = mockFetch as unknown as typeof fetch;
    const provider = new OidcProvider(DEFAULT_CONFIG, eventBus);

    const invalidCredentials: AuthCredentials = {
      type: "oidc",
      idToken: "invalid-token"
    };

    const result = await provider.authenticate(invalidCredentials);

    assert.equal(result.status, "failed");
    assert.ok(result.failureReason?.includes("Invalid ID token format"));
  });
});
