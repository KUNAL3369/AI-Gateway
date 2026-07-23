/**
 * Example: Caching Proxy Provider Plugin.
 *
 * Wraps any existing ProviderPlugin with response caching.
 * Demonstrates the ProviderPluginAdapter pattern.
 *
 * @module plugin/examples/caching-proxy-provider
 */

import type {
  ProviderPlugin,
  ProviderAuthenticationResult,
  ChatRequest,
  ChatResponse,
  EmbeddingRequest,
  EmbeddingResponse,
  ProviderModel,
  RequestContext,
  GatewayError,
} from "../../index.js";

// ---------------------------------------------------------------------------
// Caching Proxy Provider
// ---------------------------------------------------------------------------

/**
 * A caching proxy that wraps an existing provider with response caching.
 *
 * This implements the raw ProviderPlugin interface. To use it as a
 * lifecycle-managed plugin, wrap it in a ProviderPluginAdapter.
 *
 * @example
 * ```typescript
 * const proxy = new CachingProxyProvider(
 *   existingOpenAIProvider,
 *   { ttlMs: 60_000 }
 * );
 * const plugin = new ProviderPluginAdapter(proxy, {
 *   id: "provider:caching-openai",
 *   name: "Caching OpenAI Proxy",
 * });
 * ```
 */
export class CachingProxyProvider implements ProviderPlugin {
  private readonly inner: ProviderPlugin;
  private readonly cache = new Map<string, { response: ChatResponse; expiresAt: number }>();
  private readonly ttlMs: number;

  public constructor(inner: ProviderPlugin, options?: { ttlMs?: number }) {
    this.inner = inner;
    this.ttlMs = options?.ttlMs ?? 30_000;
  }

  public name(): string {
    return `cached:${this.inner.name()}`;
  }

  public async authenticate(accountRef: string): Promise<ProviderAuthenticationResult> {
    return this.inner.authenticate(accountRef);
  }

  public async listModels(context: RequestContext): Promise<readonly ProviderModel[]> {
    return this.inner.listModels(context);
  }

  public async chat(request: ChatRequest, context: RequestContext): Promise<ChatResponse> {
    if (request.stream) {
      // Don't cache streaming responses
      return this.inner.chat(request, context);
    }

    const cacheKey = this.buildCacheKey(request);
    const cached = this.cache.get(cacheKey);

    if (cached !== undefined && Date.now() < cached.expiresAt) {
      return cached.response;
    }

    const response = await this.inner.chat(request, context);

    this.cache.set(cacheKey, {
      response,
      expiresAt: Date.now() + this.ttlMs,
    });

    return response;
  }

  public async embeddings(
    request: EmbeddingRequest,
    context: RequestContext
  ): Promise<EmbeddingResponse> {
    return this.inner.embeddings(request, context);
  }

  public classify(error: unknown, context: RequestContext): GatewayError {
    return this.inner.classify(error, context);
  }

  private buildCacheKey(request: ChatRequest): string {
    // Use a stable hash of the request body as the cache key
    const body = request.body as Record<string, unknown>;
    const model = request.model;
    const messages = JSON.stringify(body.messages ?? []);
    const params = `${body.temperature ?? 0.7}:${body.max_tokens ?? "none"}`;
    return `${model}:${messages}:${params}`;
  }
}
