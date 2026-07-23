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
 * Anthropic provider adapter.
 *
 * Endpoints:
 * - POST /v1/messages
 * - GET /v1/models
 *
 * Authentication: x-api-key header.
 * Streaming: SSE via messages endpoint with stream: true.
 * Uses Messages API format.
 */
export class AnthropicProvider extends BaseProvider implements ProviderPlugin {
  private readonly apiKeyRef: string;
  private readonly baseUrl: string;
  protected override readonly poolOrigin: string;

  public constructor(apiKeyRef: string, baseUrl?: string) {
    super();
    this.apiKeyRef = apiKeyRef;
    this.baseUrl = baseUrl ?? "https://api.anthropic.com/v1";
    try {
      this.poolOrigin = new URL(this.baseUrl).origin;
    } catch {
      this.poolOrigin = this.baseUrl;
    }
  }

  public name(): string {
    return "anthropic";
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
    try {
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
        return this.staticModelList();
      }

      return data.map((model) => ({
        id: String(model.id ?? ""),
        displayName: String(model.display_name ?? model.id ?? ""),
        capabilities: inferAnthropicCapabilities(String(model.id ?? ""))
      }));
    } catch {
      // Fall back to static list if API call fails
      return this.staticModelList();
    }
  }

  public async chat(
    request: ChatRequest,
    context: RequestContext
  ): Promise<ChatResponse> {
    const response = await this.request(
      {
        method: "POST",
        url: `${this.baseUrl}/messages`,
        headers: {
          ...this.authHeaders(),
          "anthropic-version": "2023-06-01"
        },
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
      { message: "Anthropic does not support embeddings", httpStatus: 400 },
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
      case 429:
      case 529:
        return {
          code: "RATE_LIMIT",
          class: "RATE_LIMIT",
          message,
          httpStatus,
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
    return { "x-api-key": this.apiKeyRef };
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

  private staticModelList(): readonly ProviderModel[] {
    return [
      { id: "claude-sonnet-5-20250601", displayName: "Claude Sonnet 5", capabilities: ["chat", "streaming", "tools"] },
      { id: "claude-opus-4-8-20250501", displayName: "Claude Opus 4.8", capabilities: ["chat", "streaming", "tools"] },
      { id: "claude-haiku-4-5-20251001", displayName: "Claude Haiku 4.5", capabilities: ["chat", "streaming", "tools"] },
      { id: "claude-fable-5-20250701", displayName: "Claude Fable 5", capabilities: ["chat", "streaming", "tools"] }
    ];
  }
}

/**
 * Infer Anthropic model capabilities from the model ID.
 */
function inferAnthropicCapabilities(
  modelId: string
): readonly ("chat" | "embeddings" | "streaming" | "tools")[] {
  const capabilities: ("chat" | "embeddings" | "streaming" | "tools")[] = ["chat", "streaming"];

  // All Claude models support tools
  if (modelId.startsWith("claude")) {
    capabilities.push("tools");
  }

  return capabilities;
}
