/**
 * Plugin SDK — Provider Plugin Adapter.
 *
 * Wraps the existing ProviderPlugin interface into the plugin lifecycle,
 * adding manifest versioning, config validation, and lifecycle hooks.
 *
 * @module plugin/plugins/provider
 */

import type { ProviderPlugin } from "../../application/ports/provider-plugin.js";
import type { ProviderAuthenticationResult } from "../../application/ports/provider-plugin.js";
import type {
  ChatRequest,
  ChatResponse,
  ChatStreamResponse,
  EmbeddingRequest,
  EmbeddingResponse,
  ProviderModel,
} from "../../domain/provider/index.js";
import type { RequestContext } from "../../application/request-context.js";
import type { GatewayError } from "../../domain/errors/index.js";

import { Plugin } from "../interface.js";
import type { PluginManifest, PluginContext } from "../types.js";

// ---------------------------------------------------------------------------
// Provider Plugin Adapter
// ---------------------------------------------------------------------------

/**
 * Adapter that wraps an existing ProviderPlugin port into the plugin system.
 *
 * Extends Plugin to add lifecycle management, while delegating all
 * provider operations to the underlying adapter.
 *
 * @example
 * ```typescript
 * const plugin = new ProviderPluginAdapter(
 *   new OpenAIProvider("${OPENAI_API_KEY}"),
 *   {
 *     id: "openai-provider",
 *     name: "OpenAI Provider",
 *     type: "provider",
 *     version: { major: 1, minor: 0, patch: 0 },
 *     entrypoint: "./openai-provider.js",
 *     sdkVersion: { major: 1, minor: 0, patch: 0 },
 *   }
 * );
 * ```
 */
export class ProviderPluginAdapter extends Plugin implements ProviderPlugin {
  public readonly manifest: PluginManifest;
  private readonly adapter: ProviderPlugin;

  public constructor(
    adapter: ProviderPlugin,
    manifestOverrides?: Partial<PluginManifest>
  ) {
    super();
    this.adapter = adapter;

    this.manifest = {
      id: `provider:${adapter.name()}`,
      name: `${adapter.name()} Provider`,
      type: "provider" as const,
      version: { major: 1, minor: 0, patch: 0 },
      description: `Provider plugin for ${adapter.name()}`,
      entrypoint: `./plugins/provider-${adapter.name()}.js`,
      sdkVersion: { major: 1, minor: 0, patch: 0 },
      permissions: ["network"],
      ...manifestOverrides,
    };
  }

  // -------------------------------------------------------------------
  // Plugin lifecycle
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
  // ProviderPlugin implementation — delegates to the wrapped adapter
  // -------------------------------------------------------------------

  public name(): string {
    return this.adapter.name();
  }

  public async authenticate(
    accountRef: string
  ): Promise<ProviderAuthenticationResult> {
    this.assertActive();
    return this.adapter.authenticate(accountRef);
  }

  public async listModels(
    context: RequestContext
  ): Promise<readonly ProviderModel[]> {
    this.assertActive();
    return this.adapter.listModels(context);
  }

  public async chat(
    request: ChatRequest,
    context: RequestContext
  ): Promise<ChatResponse> {
    this.assertActive();
    return this.adapter.chat(request, context);
  }

  public async chatStream(
    request: ChatRequest,
    context: RequestContext
  ): Promise<ChatStreamResponse> {
    this.assertActive();
    if (this.adapter.chatStream === undefined) {
      throw new Error(`Provider ${this.adapter.name()} does not support streaming`);
    }
    return this.adapter.chatStream(request, context);
  }

  public async embeddings(
    request: EmbeddingRequest,
    context: RequestContext
  ): Promise<EmbeddingResponse> {
    this.assertActive();
    return this.adapter.embeddings(request, context);
  }

  public classify(error: unknown, context: RequestContext): GatewayError {
    this.assertActive();
    return this.adapter.classify(error, context);
  }

  // -------------------------------------------------------------------
  // Internal
  // -------------------------------------------------------------------

  private assertActive(): void {
    this.assertState("active");
  }
}
