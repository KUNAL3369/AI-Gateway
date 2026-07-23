/**
 * Tests for SAML Provider — SAML response parsing, attribute mapping.
 */

import { describe, it, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { SamlProvider, type SamlTokenValidator, type SamlValidationResult } from "./saml-provider.js";
import { createInProcessEventBus } from "../application/ports/event-bus.js";
import type { AuthCredentials, SamlConfig } from "./types.js";
import type { EventBus } from "../application/ports/event-bus.js";
import type { SecurityEventMap } from "./events.js";

// ---------------------------------------------------------------------------
// Mock SAML Validator
// ---------------------------------------------------------------------------

const createMockValidator = (result: SamlValidationResult): SamlTokenValidator => ({
  validate: mock.fn(async () => result)
});

// ---------------------------------------------------------------------------
// Test data
// ---------------------------------------------------------------------------

const DEFAULT_CONFIG: SamlConfig = {
  entryPoint: "https://idp.example.com/sso",
  issuer: "https://idp.example.com",
  callbackUrl: "https://app.example.com/saml/callback",
  wantAssertionsSigned: true,
  wantAuthnResponseSigned: true
};

const SAML_CREDENTIALS: AuthCredentials = {
  type: "saml",
  samlResponse: "base64-encoded-saml-response"
};

const SUCCESSFUL_VALIDATION: SamlValidationResult = {
  valid: true,
  nameId: "user@example.com",
  attributes: {
    email: "user@example.com",
    firstName: "John",
    lastName: "Doe",
    role: "admin,developer"
  },
  sessionIndex: "session-123"
};

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("SamlProvider", () => {
  let provider: SamlProvider;
  let mockValidator: SamlTokenValidator;
  let eventBus: EventBus<SecurityEventMap>;

  beforeEach(() => {
    mockValidator = createMockValidator(SUCCESSFUL_VALIDATION);
    eventBus = createInProcessEventBus<SecurityEventMap>();
    provider = new SamlProvider(DEFAULT_CONFIG, eventBus, mockValidator);
  });

  it("should return failed for non-saml credentials", async () => {
    const credentials: AuthCredentials = { type: "api_key", key: "test", keyType: "api" };
    const result = await provider.authenticate(credentials);

    assert.equal(result.status, "failed");
    assert.equal(result.failureCode, "INVALID_TOKEN");
  });

  it("should authenticate with valid SAML response", async () => {
    const result = await provider.authenticate(SAML_CREDENTIALS);

    assert.equal(result.status, "authenticated");
    assert.ok(result.identity);
    assert.equal(result.identity.id, "user@example.com");
  });

  it("should extract roles from SAML attributes", async () => {
    const result = await provider.authenticate(SAML_CREDENTIALS);

    assert.equal(result.status, "authenticated");
    assert.ok(result.identity?.roles.includes("admin"));
    assert.ok(result.identity?.roles.includes("developer"));
  });

  it("should map SAML attributes to metadata", async () => {
    const result = await provider.authenticate(SAML_CREDENTIALS);

    assert.equal(result.status, "authenticated");
    assert.equal(result.identity?.metadata.email, "user@example.com");
    assert.equal(result.identity?.metadata.firstName, "John");
  });

  it("should return failure when SAML validation fails", async () => {
    const failingValidator = createMockValidator({
      valid: false,
      error: "Invalid signature"
    });

    const failingProvider = new SamlProvider(
      DEFAULT_CONFIG,
      eventBus,
      failingValidator
    );

    const result = await failingProvider.authenticate(SAML_CREDENTIALS);

    assert.equal(result.status, "failed");
    assert.equal(result.failureCode, "INVALID_TOKEN");
    assert.ok(result.failureReason?.includes("Invalid signature"));
  });

  it("should handle validator errors gracefully", async () => {
    const errorValidator: SamlTokenValidator = {
      validate: mock.fn(async () => {
        throw new Error("XML parsing failed");
      })
    };

    const errorProvider = new SamlProvider(
      DEFAULT_CONFIG,
      eventBus,
      errorValidator
    );

    const result = await errorProvider.authenticate(SAML_CREDENTIALS);

    assert.equal(result.status, "failed");
    assert.ok(result.failureReason?.includes("XML parsing failed"));
  });

  it("should use default role when no role attributes found", async () => {
    const noRoleValidator = createMockValidator({
      valid: true,
      nameId: "user@example.com",
      attributes: {
        email: "user@example.com"
      }
    });

    const noRoleProvider = new SamlProvider(
      DEFAULT_CONFIG,
      eventBus,
      noRoleValidator
    );

    const result = await noRoleProvider.authenticate(SAML_CREDENTIALS);

    assert.equal(result.status, "authenticated");
    assert.deepEqual(result.identity?.roles, ["developer"]);
  });
});
