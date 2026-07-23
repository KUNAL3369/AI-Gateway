/**
 * LDAP Provider — LDAP authentication abstraction with pluggable client.
 */

import { randomUUID } from "node:crypto";
import type { EventBus } from "../application/ports/event-bus.js";
import type {
  AuthCredentials,
  AuthIdentity,
  AuthResult,
  LdapConfig,
  RoleName
} from "./types.js";
import type { SecurityEventMap } from "./events.js";
import type { Authenticator } from "./authenticator.js";

// ---------------------------------------------------------------------------
// LDAP Client interface (pluggable)
// ---------------------------------------------------------------------------

export interface LdapClient {
  bind(dn: string, password: string): Promise<void>;
  search(base: string, filter: string, options?: LdapSearchOptions): Promise<LdapSearchResult>;
  unbind(): Promise<void>;
}

export interface LdapSearchOptions {
  readonly scope?: "base" | "one" | "sub";
  readonly attributes?: readonly string[];
  readonly timeoutMs?: number;
}

export interface LdapSearchResult {
  readonly entries: readonly LdapEntry[];
}

export interface LdapEntry {
  readonly dn: string;
  readonly attributes: Readonly<Record<string, string | string[]>>;
}

// ---------------------------------------------------------------------------
// Role mapping configuration
// ---------------------------------------------------------------------------

export interface LdapRoleMapping {
  readonly ldapGroup: string;
  readonly gatewayRole: RoleName;
}

// ---------------------------------------------------------------------------
// LDAP Provider
// ---------------------------------------------------------------------------

export class LdapProvider implements Authenticator {
  public readonly name = "ldap";
  private readonly config: LdapConfig;
  private readonly ldapClient: LdapClient;
  private readonly eventBus: EventBus<SecurityEventMap> | undefined;
  private readonly roleMapping: readonly LdapRoleMapping[];

  public constructor(
    config: LdapConfig,
    ldapClient: LdapClient,
    eventBus: EventBus<SecurityEventMap> | undefined = undefined,
    roleMapping?: readonly LdapRoleMapping[]
  ) {
    this.config = config;
    this.ldapClient = ldapClient;
    this.eventBus = eventBus;
    this.roleMapping = roleMapping ?? [];
  }

  public async authenticate(credentials: AuthCredentials): Promise<AuthResult> {
    if (credentials.type !== "ldap") {
      return {
        status: "failed",
        failureCode: "INVALID_KEY",
        failureReason: "Invalid credential type for LDAP provider"
      };
    }

    try {
      // Bind with service account
      await this.ldapClient.bind(this.config.bindDn, this.config.bindPassword);

      // Search for user
      const user = await this.findUser(credentials.username);
      if (user === undefined) {
        await this.ldapClient.unbind();
        await this.publishFailure(undefined, "INVALID_KEY", "User not found");
        return {
          status: "failed",
          failureCode: "INVALID_KEY",
          failureReason: "User not found in LDAP"
        };
      }

      // Validate password by binding as user
      const isValidPassword = await this.validatePassword(user.dn, credentials.password);
      if (!isValidPassword) {
        await this.ldapClient.unbind();
        await this.publishFailure(user.dn, "INVALID_KEY", "Invalid password");
        return {
          status: "failed",
          failureCode: "INVALID_KEY",
          failureReason: "Invalid password"
        };
      }

      // Get user groups
      const groups = await this.getUserGroups(user.dn);

      // Map groups to roles
      const roles = this.mapLdapGroupsToRoles(groups);

      const identity: AuthIdentity = {
        id: user.dn,
        type: "api",
        roles,
        metadata: Object.freeze({
          username: credentials.username,
          dn: user.dn,
          groups: groups.join(",")
        })
      };

      await this.ldapClient.unbind();
      await this.publishSuccess(identity);

      return { status: "authenticated", identity };
    } catch (error: unknown) {
      const message = error instanceof Error ? error.message : String(error);
      await this.publishFailure(undefined, "INVALID_KEY", `LDAP authentication failed: ${message}`);
      return {
        status: "failed",
        failureCode: "INVALID_KEY",
        failureReason: `LDAP authentication failed: ${message}`
      };
    }
  }

  // -----------------------------------------------------------------------
  // LDAP operations
  // -----------------------------------------------------------------------

  private async findUser(username: string): Promise<LdapEntry | undefined> {
    const filter = this.config.searchFilter.replace("{{username}}", this.escapeFilter(username));
    const result = await this.ldapClient.search(this.config.searchBase, filter, {
      scope: "sub",
      attributes: ["dn", "cn", "mail", "memberOf"],
      timeoutMs: 10_000
    });

    return result.entries[0];
  }

  private async validatePassword(userDn: string, password: string): Promise<boolean> {
    try {
      // Create a temporary client to bind as user
      await this.ldapClient.bind(userDn, password);
      // If bind succeeds, password is valid
      return true;
    } catch {
      return false;
    }
  }

  private async getUserGroups(userDn: string): Promise<readonly string[]> {
    if (this.config.groupSearchBase === undefined || this.config.groupSearchFilter === undefined) {
      return [];
    }

    const memberAttribute = this.config.groupMemberAttribute ?? "member";
    const filter = `(${memberAttribute}=${this.escapeFilter(userDn)})`;

    const result = await this.ldapClient.search(this.config.groupSearchBase, filter, {
      scope: "sub",
      attributes: ["dn", "cn"],
      timeoutMs: 10_000
    });

    return result.entries.map((entry) => {
      const cn = entry.attributes["cn"];
      if (Array.isArray(cn)) {
        return cn[0] ?? entry.dn;
      }
      return cn ?? entry.dn;
    });
  }

  // -----------------------------------------------------------------------
  // Role mapping
  // -----------------------------------------------------------------------

  private mapLdapGroupsToRoles(groups: readonly string[]): readonly string[] {
    if (this.roleMapping.length === 0) {
      // Default: use groups as roles if no mapping configured
      return groups.length > 0 ? groups : ["developer"];
    }

    const roles = new Set<string>();
    for (const group of groups) {
      const mapping = this.roleMapping.find((m) => m.ldapGroup === group);
      if (mapping !== undefined) {
        roles.add(mapping.gatewayRole);
      }
    }

    // Default to viewer if no roles mapped
    return roles.size > 0 ? [...roles] : ["developer"];
  }

  // -----------------------------------------------------------------------
  // Helpers
  // -----------------------------------------------------------------------

  private escapeFilter(value: string): string {
    // Escape special characters in LDAP filter values
    return value
      .replace(/\\/g, "\\5c")
      .replace(/\*/g, "\\2a")
      .replace(/\(/g, "\\28")
      .replace(/\)/g, "\\29")
      .replace(/\0/g, "\\00");
  }

  // -----------------------------------------------------------------------
  // Event publishing
  // -----------------------------------------------------------------------

  private async publishSuccess(identity: AuthIdentity): Promise<void> {
    if (this.eventBus === undefined) return;
    await this.eventBus.publish({
      id: randomUUID(),
      name: "AuthenticationSucceeded",
      occurredAt: new Date(),
      payload: {
        identityId: identity.id,
        identityType: identity.type,
        method: "ldap",
        timestamp: new Date().toISOString()
      }
    } as SecurityEventMap["AuthenticationSucceeded"]);
  }

  private async publishFailure(
    identityId: string | undefined,
    code: string,
    reason: string
  ): Promise<void> {
    if (this.eventBus === undefined) return;
    await this.eventBus.publish({
      id: randomUUID(),
      name: "AuthenticationFailed",
      occurredAt: new Date(),
      payload: {
        ...(identityId !== undefined ? { identityId } : {}),
        failureCode: code as import("./types.js").AuthFailureCode,
        failureReason: reason,
        method: "ldap",
        timestamp: new Date().toISOString()
      }
    } as SecurityEventMap["AuthenticationFailed"]);
  }
}
