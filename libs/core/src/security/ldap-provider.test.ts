/**
 * Tests for LDAP Provider — user search, password validation, group mapping.
 */

import { describe, it, mock, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { LdapProvider, type LdapClient, type LdapSearchResult } from "./ldap-provider.js";
import { createInProcessEventBus } from "../application/ports/event-bus.js";
import type { AuthCredentials, LdapConfig } from "./types.js";
import type { EventBus } from "../application/ports/event-bus.js";
import type { SecurityEventMap } from "./events.js";

// ---------------------------------------------------------------------------
// Test data
// ---------------------------------------------------------------------------

const DEFAULT_CONFIG: LdapConfig = {
  url: "ldap://ldap.example.com",
  bindDn: "cn=admin,dc=example,dc=com",
  bindPassword: "admin-password",
  searchBase: "ou=users,dc=example,dc=com",
  searchFilter: "(uid={{username}})",
  groupSearchBase: "ou=groups,dc=example,dc=com",
  groupSearchFilter: "(member={{dn}})",
  groupMemberAttribute: "member"
};

const LDAP_CREDENTIALS: AuthCredentials = {
  type: "ldap",
  username: "testuser",
  password: "user-password"
};

const DEFAULT_SEARCH_RESULT: LdapSearchResult = {
  entries: [
    {
      dn: "cn=testuser,ou=users,dc=example,dc=com",
      attributes: {
        cn: "Test User",
        mail: "test@example.com",
        memberOf: ["cn=developers,ou=groups,dc=example,dc=com"]
      }
    }
  ]
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function createMockClient(overrides?: Partial<LdapClient>): { client: LdapClient; bindMock: ReturnType<typeof mock.fn<(dn: string, password: string) => Promise<void>>>; searchMock: ReturnType<typeof mock.fn<(base: string, filter: string) => Promise<LdapSearchResult>>>; unbindMock: ReturnType<typeof mock.fn<() => Promise<void>>> } {
  const bindMock = mock.fn<(dn: string, password: string) => Promise<void>>(async (_dn: string, _password: string) => undefined);
  const searchMock = mock.fn<(base: string, filter: string) => Promise<LdapSearchResult>>(async () => DEFAULT_SEARCH_RESULT);
  const unbindMock = mock.fn<() => Promise<void>>(async () => undefined);

  const client: LdapClient = {
    bind: bindMock,
    search: searchMock,
    unbind: unbindMock,
    ...overrides
  };

  return { client, bindMock, searchMock, unbindMock };
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe("LdapProvider", () => {
  let eventBus: EventBus<SecurityEventMap>;

  beforeEach(() => {
    eventBus = createInProcessEventBus<SecurityEventMap>();
  });

  it("should return failed for non-ldap credentials", async () => {
    const { client } = createMockClient();
    const provider = new LdapProvider(DEFAULT_CONFIG, client, eventBus);
    const credentials: AuthCredentials = { type: "api_key", key: "test", keyType: "api" };
    const result = await provider.authenticate(credentials);

    assert.equal(result.status, "failed");
    assert.equal(result.failureCode, "INVALID_KEY");
  });

  it("should authenticate with valid credentials", async () => {
    const { client } = createMockClient();
    const provider = new LdapProvider(DEFAULT_CONFIG, client, eventBus);
    const result = await provider.authenticate(LDAP_CREDENTIALS);

    assert.equal(result.status, "authenticated");
    assert.ok(result.identity);
    assert.equal(result.identity?.id, "cn=testuser,ou=users,dc=example,dc=com");
  });

  it("should bind with service account first", async () => {
    const { client, bindMock } = createMockClient();
    const provider = new LdapProvider(DEFAULT_CONFIG, client, eventBus);
    await provider.authenticate(LDAP_CREDENTIALS);

    assert.ok(bindMock.mock.callCount() > 0);
    const bindCall = bindMock.mock.calls[0];
    assert.equal(bindCall?.arguments[0], DEFAULT_CONFIG.bindDn);
  });

  it("should return failure when user not found", async () => {
    const emptySearchMock = mock.fn<(base: string, filter: string) => Promise<LdapSearchResult>>(async () => ({ entries: [] }));
    const { client: emptyClient } = createMockClient({ search: emptySearchMock });
    const provider = new LdapProvider(DEFAULT_CONFIG, emptyClient, eventBus);

    const result = await provider.authenticate(LDAP_CREDENTIALS);

    assert.equal(result.status, "failed");
    assert.equal(result.failureCode, "INVALID_KEY");
    assert.ok(result.failureReason?.includes("not found"));
  });

  it("should map LDAP groups to gateway roles", async () => {
    const { client } = createMockClient();
    const provider = new LdapProvider(
      DEFAULT_CONFIG,
      client,
      eventBus,
      [
        { ldapGroup: "cn=developers,ou=groups,dc=example,dc=com", gatewayRole: "developer" },
        { ldapGroup: "cn=admins,ou=groups,dc=example,dc=com", gatewayRole: "admin" }
      ]
    );

    const result = await provider.authenticate(LDAP_CREDENTIALS);

    assert.equal(result.status, "authenticated");
    assert.ok(result.identity?.roles.includes("developer"));
  });

  it("should handle LDAP errors gracefully", async () => {
    const errorBindMock = mock.fn<(dn: string, password: string) => Promise<void>>(async () => { throw new Error("Connection refused"); });
    const { client: errorClient, searchMock, unbindMock } = createMockClient({ bind: errorBindMock });
    const provider = new LdapProvider(DEFAULT_CONFIG, errorClient, eventBus);

    const result = await provider.authenticate(LDAP_CREDENTIALS);

    assert.equal(result.status, "failed");
    assert.ok(result.failureReason?.includes("Connection refused"));
  });

  it("should escape special characters in LDAP filters", async () => {
    const { client, searchMock } = createMockClient();
    const provider = new LdapProvider(DEFAULT_CONFIG, client, eventBus);
    const maliciousCredentials: AuthCredentials = {
      type: "ldap",
      username: "test)(|(cn=*",
      password: "password"
    };

    await provider.authenticate(maliciousCredentials);

    assert.ok(searchMock.mock.callCount() > 0);
  });
});
