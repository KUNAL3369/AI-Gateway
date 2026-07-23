/**
 * Plugin SDK — Auth Plugin Adapter.
 *
 * Wraps the existing Authenticator interface into the plugin lifecycle,
 * adding manifest versioning and lifecycle hooks.
 *
 * @module plugin/plugins/auth
 */

import type { Authenticator } from "../../security/authenticator.js";
import type { AuthCredentials, AuthResult } from "../../security/types.js";

import { Plugin } from "../interface.js";
import type { PluginManifest, PluginContext } from "../types.js";

// ---------------------------------------------------------------------------
// Auth Plugin Adapter
// ---------------------------------------------------------------------------

/**
 * Adapter that wraps an existing Authenticator into the plugin system.
 *
 * @example
 * ```typescript
 * const plugin = new AuthPluginAdapter(
 *   new ApiKeyAuthenticator(apiKeyConfig, eventBus),
 *   { id: "auth:api-key", name: "API Key Authenticator" }
 * );
 * ```
 */
export class AuthPluginAdapter extends Plugin implements Authenticator {
  public readonly manifest: PluginManifest;
  public readonly name: string;
  private readonly authenticator: Authenticator;

  public constructor(
    authenticator: Authenticator,
    manifestOverrides?: Partial<PluginManifest>
  ) {
    super();
    this.authenticator = authenticator;
    this.name = authenticator.name;

    this.manifest = {
      id: `auth:${authenticator.name}`,
      name: `${authenticator.name} Authenticator`,
      type: "auth" as const,
      version: { major: 1, minor: 0, patch: 0 },
      description: `Authentication plugin for ${authenticator.name}`,
      entrypoint: `./plugins/auth-${authenticator.name}.js`,
      sdkVersion: { major: 1, minor: 0, patch: 0 },
      ...manifestOverrides,
    };
  }

  // -------------------------------------------------------------------
  // Lifecycle
  // -------------------------------------------------------------------

  public override async init(context: PluginContext): Promise<void> {
    await super.init(context);
  }

  public override async start(): Promise<void> {
    await super.start();
  }

  public override async stop(): Promise<void> {
    await super.stop();
  }

  public override async destroy(): Promise<void> {
    await super.destroy();
  }

  // -------------------------------------------------------------------
  // Authenticator implementation
  // -------------------------------------------------------------------

  public async authenticate(credentials: AuthCredentials): Promise<AuthResult> {
    this.assertState("active");
    return this.authenticator.authenticate(credentials);
  }
}
