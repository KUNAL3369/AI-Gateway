import { describe, it } from "node:test";
import assert from "node:assert/strict";

import { randomUUID, createHash } from "node:crypto";
import type { EventBus } from "../application/ports/event-bus.js";
import type { SecurityEventMap } from "./events.js";
import type { ApiKeyEntry, AuthCredentials, JwtConfig } from "./types.js";
import {
  ApiKeyAuthenticator,
  AuthenticationPipeline,
  JwtAuthenticator,
  OAuth2Authenticator
} from "./authenticator.js";
import { createInProcessEventBus } from "../application/ports/event-bus.js";

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function hashKey(key: string): string {
  return createHash("sha256").update(key).digest("hex");
}

function makeEventBus(): EventBus<SecurityEventMap> {
  return createInProcessEventBus<SecurityEventMap>();
}

// ---------------------------------------------------------------------------
// ApiKeyAuthenticator
// ---------------------------------------------------------------------------

describe("ApiKeyAuthenticator", () => {
  describe("authenticate", () => {
    it("returns failed for wrong credential type", async () => {
      const auth = new ApiKeyAuthenticator({ enabled: true, keys: [] });
      const result = await auth.authenticate({ type: "jwt", token: "x", payload: {} });
      assert.equal(result.status, "failed");
      assert.equal(result.failureCode, "INVALID_KEY");
    });

    it("returns failed when key is not found", async () => {
      const auth = new ApiKeyAuthenticator({ enabled: true, keys: [] });
      const result = await auth.authenticate({ type: "api_key", key: "unknown", keyType: "api" });
      assert.equal(result.status, "failed");
      assert.equal(result.failureCode, "INVALID_KEY");
    });

    it("returns failed and KEY_REVOKED when key entry is disabled", async () => {
      const key = "sk-test-123";
      const entry: ApiKeyEntry = {
        id: "key-1",
        keyHash: hashKey(key),
        keyType: "api",
        roles: ["developer"],
        enabled: false
      };
      const auth = new ApiKeyAuthenticator({ enabled: true, keys: [entry] });
      const result = await auth.authenticate({ type: "api_key", key, keyType: "api" });
      assert.equal(result.status, "failed");
      assert.equal(result.failureCode, "KEY_REVOKED");
    });

    it("returns failed and EXPIRED_KEY when key is expired", async () => {
      const key = "sk-test-expired";
      const entry: ApiKeyEntry = {
        id: "key-exp",
        keyHash: hashKey(key),
        keyType: "api",
        roles: ["developer"],
        enabled: true,
        expiresAt: new Date("2020-01-01").toISOString()
      };
      const auth = new ApiKeyAuthenticator({ enabled: true, keys: [entry] });
      const result = await auth.authenticate({ type: "api_key", key, keyType: "api" });
      assert.equal(result.status, "failed");
      assert.equal(result.failureCode, "EXPIRED_KEY");
    });

    it("authenticates successfully with valid API key", async () => {
      const key = "sk-test-valid";
      const entry: ApiKeyEntry = {
        id: "key-valid",
        keyHash: hashKey(key),
        keyType: "api",
        roles: ["developer"],
        enabled: true
      };
      const auth = new ApiKeyAuthenticator({ enabled: true, keys: [entry] });
      const result = await auth.authenticate({ type: "api_key", key, keyType: "api" });
      assert.equal(result.status, "authenticated");
      assert.ok(result.identity !== undefined);
      assert.equal(result.identity!.id, "key-valid");
      assert.equal(result.identity!.type, "api");
      assert.deepEqual(result.identity!.roles, ["developer"]);
    });

    it("includes workspaceId and projectId in identity", async () => {
      const key = "sk-ws-key";
      const entry: ApiKeyEntry = {
        id: "key-ws",
        keyHash: hashKey(key),
        keyType: "workspace",
        workspaceId: "ws-1",
        projectId: "proj-1",
        roles: ["workspace_admin"],
        enabled: true
      };
      const auth = new ApiKeyAuthenticator({ enabled: true, keys: [entry] });
      const result = await auth.authenticate({ type: "api_key", key, keyType: "workspace" });
      assert.equal(result.status, "authenticated");
      assert.equal(result.identity!.workspaceId, "ws-1");
      assert.equal(result.identity!.projectId, "proj-1");
    });

    it("publishes AuthenticationSucceeded event on success", async () => {
      const bus = makeEventBus();
      const key = "sk-event-test";
      const entry: ApiKeyEntry = {
        id: "key-event",
        keyHash: hashKey(key),
        keyType: "api",
        roles: ["developer"],
        enabled: true
      };
      const auth = new ApiKeyAuthenticator({ enabled: true, keys: [entry] }, bus);

      const events: SecurityEventMap["AuthenticationSucceeded"][] = [];
      bus.subscribe("AuthenticationSucceeded", (e) => { events.push(e); });

      await auth.authenticate({ type: "api_key", key, keyType: "api" });
      assert.equal(events.length, 1);
      assert.equal(events[0]!.payload.identityId, "key-event");
    });

    it("publishes AuthenticationFailed event on failure", async () => {
      const bus = makeEventBus();
      const auth = new ApiKeyAuthenticator({ enabled: true, keys: [] }, bus);

      const events: SecurityEventMap["AuthenticationFailed"][] = [];
      bus.subscribe("AuthenticationFailed", (e) => { events.push(e); });

      await auth.authenticate({ type: "api_key", key: "bad", keyType: "api" });
      assert.equal(events.length, 1);
      assert.equal(events[0]!.payload.failureCode, "INVALID_KEY");
    });
  });
});

// ---------------------------------------------------------------------------
// JwtAuthenticator
// ---------------------------------------------------------------------------

describe("JwtAuthenticator", () => {
  const defaultConfig: JwtConfig = { enabled: true };

  it("returns failed for wrong credential type", async () => {
    const jwt = new JwtAuthenticator(defaultConfig);
    const result = await jwt.authenticate({ type: "api_key", key: "x", keyType: "api" });
    assert.equal(result.status, "failed");
  });

  it("returns failed when jwt is disabled", async () => {
    const jwt = new JwtAuthenticator({ enabled: false });
    const result = await jwt.authenticate({
      type: "jwt", token: "x", payload: { sub: "user-1" }
    });
    assert.equal(result.status, "failed");
    assert.equal(result.failureCode, "INVALID_TOKEN");
  });

  it("returns failed when payload is null", async () => {
    const jwt = new JwtAuthenticator(defaultConfig);
    const result = await jwt.authenticate({
      type: "jwt", token: "x", payload: null as unknown as Record<string, unknown>
    });
    assert.equal(result.status, "failed");
  });

  it("returns failed when sub is missing", async () => {
    const jwt = new JwtAuthenticator(defaultConfig);
    const result = await jwt.authenticate({
      type: "jwt", token: "x", payload: {}
    });
    assert.equal(result.status, "failed");
    assert.equal(result.failureCode, "INVALID_TOKEN");
  });

  it("returns failed when token is expired", async () => {
    const jwt = new JwtAuthenticator(defaultConfig);
    const result = await jwt.authenticate({
      type: "jwt", token: "x", payload: { sub: "u1", exp: Date.now() / 1000 - 60 }
    });
    assert.equal(result.status, "failed");
    assert.equal(result.failureCode, "EXPIRED_TOKEN");
  });

  it("returns failed when issuer does not match", async () => {
    const jwt = new JwtAuthenticator({ enabled: true, issuer: "https://issuer.example.com" });
    const result = await jwt.authenticate({
      type: "jwt", token: "x", payload: { sub: "u1", iss: "https://evil.com" }
    });
    assert.equal(result.status, "failed");
    assert.equal(result.failureCode, "INVALID_TOKEN");
  });

  it("returns failed when audience does not match", async () => {
    const jwt = new JwtAuthenticator({ enabled: true, audience: "api.example.com" });
    const result = await jwt.authenticate({
      type: "jwt", token: "x", payload: { sub: "u1", aud: "other.com" }
    });
    assert.equal(result.status, "failed");
  });

  it("returns failed when token is not yet valid (nbf in future)", async () => {
    const jwt = new JwtAuthenticator({ enabled: true });
    const result = await jwt.authenticate({
      type: "jwt", token: "x", payload: { sub: "u1", nbf: Date.now() / 1000 + 3600 }
    });
    assert.equal(result.status, "failed");
    assert.equal(result.failureCode, "INVALID_TOKEN");
  });

  it("authenticates successfully with valid JWT payload", async () => {
    const jwt = new JwtAuthenticator(defaultConfig);
    const result = await jwt.authenticate({
      type: "jwt", token: "x", payload: { sub: "user-1", roles: ["admin"] }
    });
    assert.equal(result.status, "authenticated");
    assert.equal(result.identity!.id, "user-1");
    assert.deepEqual(result.identity!.roles, ["admin"]);
  });

  it("extracts metadata from payload excluding standard claims", async () => {
    const jwt = new JwtAuthenticator(defaultConfig);
    const result = await jwt.authenticate({
      type: "jwt", token: "x",
      payload: { sub: "u1", name: "Alice", org: "acme", roles: ["developer"] }
    });
    assert.equal(result.status, "authenticated");
    assert.equal(result.identity!.metadata["name"], "Alice");
    assert.equal(result.identity!.metadata["org"], "acme");
    // Standard claims are excluded
    assert.equal(result.identity!.metadata["sub"], undefined);
  });

  it("defaults roles to [developer] when not provided", async () => {
    const jwt = new JwtAuthenticator(defaultConfig);
    const result = await jwt.authenticate({
      type: "jwt", token: "x", payload: { sub: "u1" }
    });
    assert.equal(result.status, "authenticated");
    assert.deepEqual(result.identity!.roles, ["developer"]);
  });

  it("publishes events on success", async () => {
    const bus = makeEventBus();
    const jwt = new JwtAuthenticator(defaultConfig, bus);
    const events: SecurityEventMap["AuthenticationSucceeded"][] = [];
    bus.subscribe("AuthenticationSucceeded", (e) => { events.push(e); });

    await jwt.authenticate({
      type: "jwt", token: "x", payload: { sub: "user-1" }
    });
    assert.equal(events.length, 1);
    assert.equal(events[0]!.payload.identityId, "user-1");
  });

  it("publishes events on failure", async () => {
    const bus = makeEventBus();
    const jwt = new JwtAuthenticator(defaultConfig, bus);
    const events: SecurityEventMap["AuthenticationFailed"][] = [];
    bus.subscribe("AuthenticationFailed", (e) => { events.push(e); });

    await jwt.authenticate({
      type: "jwt", token: "x", payload: { sub: "u1", exp: Date.now() / 1000 - 60 }
    });
    assert.equal(events.length, 1);
    assert.equal(events[0]!.payload.failureCode, "EXPIRED_TOKEN");
  });
});

// ---------------------------------------------------------------------------
// OAuth2Authenticator
// ---------------------------------------------------------------------------

describe("OAuth2Authenticator", () => {
  it("returns failed for wrong credential type", async () => {
    const oauth = new OAuth2Authenticator();
    const result = await oauth.authenticate({ type: "api_key", key: "x", keyType: "api" });
    assert.equal(result.status, "failed");
  });

  it("returns failed as unconfigured for oauth2 type", async () => {
    const oauth = new OAuth2Authenticator();
    const result = await oauth.authenticate({
      type: "oauth2", token: "x", provider: "google", scopes: ["openid"]
    });
    assert.equal(result.status, "failed");
    assert.equal(result.failureReason, "OAuth2 authentication is not configured");
  });
});

// ---------------------------------------------------------------------------
// AuthenticationPipeline
// ---------------------------------------------------------------------------

describe("AuthenticationPipeline", () => {
  it("returns failed when no providers registered", async () => {
    const pipeline = new AuthenticationPipeline();
    const result = await pipeline.authenticate({ type: "api_key", key: "x", keyType: "api" });
    assert.equal(result.status, "failed");
  });

  it("tries providers in order and returns first success", async () => {
    const key = "sk-valid";
    const entry: ApiKeyEntry = {
      id: "key-1",
      keyHash: hashKey(key),
      keyType: "api",
      roles: ["developer"],
      enabled: true
    };
    const apiKeyAuth = new ApiKeyAuthenticator({ enabled: true, keys: [entry] });
    const jwtAuth = new JwtAuthenticator({ enabled: true });

    const pipeline = new AuthenticationPipeline([apiKeyAuth, jwtAuth]);
    const result = await pipeline.authenticate({ type: "api_key", key, keyType: "api" });
    assert.equal(result.status, "authenticated");
    assert.equal(result.identity!.id, "key-1");
  });

  it("returns failure when matching provider rejects credentials", async () => {
    const apiKeyAuth = new ApiKeyAuthenticator({ enabled: true, keys: [] });
    const pipeline = new AuthenticationPipeline([apiKeyAuth]);
    const result = await pipeline.authenticate({ type: "api_key", key: "sk-unknown", keyType: "api" });
    assert.equal(result.status, "failed");
    assert.equal(result.failureCode, "INVALID_KEY");
  });

  it("falls through to next provider when first does not match credential type", async () => {
    const apiKeyAuth = new ApiKeyAuthenticator({ enabled: true, keys: [] });
    const jwtAuth = new JwtAuthenticator({ enabled: true });

    const pipeline = new AuthenticationPipeline([apiKeyAuth, jwtAuth]);
    const result = await pipeline.authenticate({
      type: "jwt", token: "x", payload: { sub: "user-1" }
    });
    assert.equal(result.status, "authenticated");
    assert.equal(result.identity!.id, "user-1");
  });

  it("register adds a provider", async () => {
    const pipeline = new AuthenticationPipeline();
    const key = "sk-reg";
    const entry: ApiKeyEntry = {
      id: "key-reg",
      keyHash: hashKey(key),
      keyType: "api",
      roles: ["developer"],
      enabled: true
    };
    pipeline.register(new ApiKeyAuthenticator({ enabled: true, keys: [entry] }));
    const result = await pipeline.authenticate({ type: "api_key", key, keyType: "api" });
    assert.equal(result.status, "authenticated");
  });

  it("clear removes all providers", async () => {
    const key = "sk-clear";
    const entry: ApiKeyEntry = {
      id: "key-clear",
      keyHash: hashKey(key),
      keyType: "api",
      roles: ["developer"],
      enabled: true
    };
    const pipeline = new AuthenticationPipeline([
      new ApiKeyAuthenticator({ enabled: true, keys: [entry] })
    ]);
    pipeline.clear();
    const result = await pipeline.authenticate({ type: "api_key", key, keyType: "api" });
    assert.equal(result.status, "failed");
  });
});
