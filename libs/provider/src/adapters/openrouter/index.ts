import type { ProviderPlugin, RequestContext, GatewayError } from "@aigateway/core";
import type {
  ChatRequest,
  ChatResponse,
  EmbeddingRequest,
  EmbeddingResponse,
  ProviderModel,
  ProviderAuthenticationResult
} from "@aigateway/core";
import { BaseProvider } from "../../base-provider.js";

/**
 * OpenRouter provider adapter.
 *
 * OpenAI-compatible API with OpenRouter-specific headers.
 * Uses the OpenAI adapter pattern with:
 * - Configurable base URL (default https://openrouter.ai/api/v1)
 * - Additional headers: HTTP-Referer, X-Title
 *
 * Endpoints:
 * - POST /v1/chat/completions
 * - POST /v1/embeddings
 * - GET /v1/models
 */
export class OpenRouterProvider extends BaseProvider implements ProviderPlugin {
  private readonly apiKeyRef: string;
  private readonly baseUrl: string;
  private readonly siteUrl: string | undefined;
  private readonly siteName: string | undefined;
  protected override readonly poolOrigin: string;

  public constructor(
    apiKeyRef: string,
    options?: { baseUrl?: string; siteUrl?: string; siteName?: string }
  ) {
    super();
    this.apiKeyRef = apiKeyRef;
    this.baseUrl = options?.baseUrl ?? "https://openrouter.ai/api/v1";
    this.siteUrl = options?.siteUrl;
    this.siteName = options?.siteName;
    try {
      this.poolOrigin = new URL(this.baseUrl).origin;
    } catch {
      this.poolOrigin = this.baseUrl;
    }
  }

  public name(): string {
    return "openrouter";
  }

  public async authenticate(_accountRef: string): Promise<ProviderAuthenticationResult> {
    try {
      const context = this.createMinimalContext();
      await this.request(
        {
          method: "GET",
          url: `${this.baseUrl}/models`,
          headers: this.authHeaders(),
          timeoutMs: 10_000
        },
        context
      );
      return { authenticated: true };
    } catch {
      return { authenticated: false, reason: "Authentication failed" };
    }
  }

  public async listModels(_context: RequestContext): Promise<readonly ProviderModel[]> {
    const response = await this.request(
      {
        method: "GET",
        url: `${this.baseUrl}/models`,
        headers: this.authHeaders()
      },
      _context
    );

    const body = response.body as Record<string, unknown>;
    const data = body.data as Array<Record<string, unknown>> | undefined;

    if (!Array.isArray(data)) {
      return [];
    }

    return data.map((model) => ({
      id: String(model.id ?? ""),
      displayName: String(model.name ?? model.id ?? ""),
      capabilities: inferOpenRouterCapabilities(model)
    }));
  }

  public async chat(
    request: ChatRequest,
    context: RequestContext
  ): Promise<ChatResponse> {
    const response = await this.request(
      {
        method: "POST",
        url: `${this.baseUrl}/chat/completions`,
        headers: this.authHeaders(),
        body: request.body,
        timeoutMs: 60_000,
        abortSignal: context.abortSignal
      },
      context
    );

    return { body: response.body };
  }

  public async embeddings(
    _request: EmbeddingRequest,
    _context: RequestContext
  ): Promise<EmbeddingResponse> {
    const error = this.classify(
      { message: "OpenRouter does not support embeddings", httpStatus: 400 },
      _context
    );
    throw error;
  }

  public override classify(error: unknown, _context: RequestContext): GatewayError {
    const typed = error as Record<string, unknown>;
    const httpStatus =
      typeof typed.httpStatus === "number" ? typed.httpStatus : 500;
    const message =
      typeof typed.message === "string" ? typed.message : "Unknown error";

    switch (httpStatus) {
      case 401:
        return {
          code: "AUTH_ERROR",
          class: "AUTH_ERROR",
          message,
          httpStatus: 401,
          retryable: false,
          accountScoped: true,
          providerScoped: false,
          opensCircuit: true,
          safeForClient: false
        };
      case 402:
        return {
          code: "QUOTA_EXHAUSTED",
          class: "QUOTA_EXHAUSTED",
          message,
          httpStatus: 402,
          retryable: true,
          accountScoped: true,
          providerScoped: false,
          opensCircuit: true,
          safeForClient: false
        };
      case 429:
        return {
          code: "RATE_LIMIT",
          class: "RATE_LIMIT",
          message,
          httpStatus: 429,
          retryable: true,
          accountScoped: true,
          providerScoped: false,
          opensCircuit: true,
          safeForClient: false
        };
      case 400:
      case 422:
        return {
          code: "CLIENT_ERROR",
          class: "CLIENT_ERROR",
          message,
          httpStatus,
          retryable: false,
          accountScoped: false,
          providerScoped: false,
          opensCircuit: false,
          safeForClient: true
        };
      case 500:
      case 502:
      case 503:
        return {
          code: "TEMPORARY_PROVIDER_ERROR",
          class: "TEMPORARY_PROVIDER_ERROR",
          message,
          httpStatus,
          retryable: true,
          accountScoped: true,
          providerScoped: true,
          opensCircuit: true,
          safeForClient: false
        };
      default:
        return {
          code: "INTERNAL_ERROR",
          class: "INTERNAL_ERROR",
          message,
          httpStatus,
          retryable: true,
          accountScoped: false,
          providerScoped: false,
          opensCircuit: false,
          safeForClient: false
        };
    }
  }

  // -------------------------------------------------------------------------
  // Private helpers
  // -------------------------------------------------------------------------

  private authHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      authorization: `Bearer ${this.apiKeyRef}`
    };

    if (this.siteUrl !== undefined) {
      headers["HTTP-Referer"] = this.siteUrl;
    }

    if (this.siteName !== undefined) {
      headers["X-Title"] = this.siteName;
    }

    return headers;
  }

  private createMinimalContext(): RequestContext {
    return {
      requestId: "internal",
      timestamp: new Date().toISOString(),
      stream: false,
      attempt: 1,
      metadata: {},
      abortSignal: new AbortController().signal,
      trace: { entries: [] }
    } as RequestContext;
  }
}

/**
 * Infer OpenRouter model capabilities from the model metadata.
 * OpenRouter returns an OpenAI-compatible /v1/models format with
 * additional metadata like context length and pricing.
 */
function inferOpenRouterCapabilities(
  model: Record<string, unknown>
): readonly ("chat" | "embeddings" | "streaming" | "tools")[] {
  const capabilities: ("chat" | "embeddings" | "streaming" | "tools")[] = [];
  const modelId = String(model.id ?? "");

  if (modelId.includes("embedding")) {
    capabilities.push("embeddings");
  } else {
    capabilities.push("chat");
  }

  // Most OpenRouter models support streaming
  if (!modelId.includes("embedding")) {
    capabilities.push("streaming");
  }

  // Models that likely support tools
  if (
    modelId.includes("gpt-4") ||
    modelId.includes("gpt-3.5") ||
    modelId.includes("claude") ||
    modelId.includes("gemini-1.5") ||
    modelId.includes("gemini-2.0") ||
    modelId.includes("mistral-large") ||
    modelId.includes("llama-3")
  ) {
    capabilities.push("tools");
  }

  return capabilities;
}
