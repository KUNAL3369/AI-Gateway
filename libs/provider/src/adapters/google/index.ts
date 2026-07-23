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
 * Google Gemini provider adapter.
 *
 * Endpoints:
 * - POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent
 * - POST https://generativelanguage.googleapis.com/v1beta/models/{model}:streamGenerateContent
 * - GET  https://generativelanguage.googleapis.com/v1beta/models
 *
 * Authentication: API key as query parameter.
 * Streaming: SSE via streamGenerateContent endpoint.
 */
export class GoogleProvider extends BaseProvider implements ProviderPlugin {
  private readonly apiKeyRef: string;
  private readonly baseUrl: string;
  protected override readonly poolOrigin: string;

  public constructor(apiKeyRef: string, baseUrl?: string) {
    super();
    this.apiKeyRef = apiKeyRef;
    this.baseUrl = baseUrl ?? "https://generativelanguage.googleapis.com/v1beta";
    try {
      this.poolOrigin = new URL(this.baseUrl).origin;
    } catch {
      this.poolOrigin = this.baseUrl;
    }
  }

  public name(): string {
    return "google";
  }

  public async authenticate(_accountRef: string): Promise<ProviderAuthenticationResult> {
    try {
      const context = this.createMinimalContext();
      await this.request(
        {
          method: "GET",
          url: `${this.baseUrl}/models?key=${this.apiKeyRef}`,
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
        url: `${this.baseUrl}/models?key=${this.apiKeyRef}`
      },
      _context
    );

    const body = response.body as Record<string, unknown>;
    const data = body.models as Array<Record<string, unknown>> | undefined;

    if (!Array.isArray(data)) {
      return [];
    }

    return data
      .filter((model) => {
        const id = String(model.name ?? "");
        // Only return models that support generateContent
        const supportedMethods = model.supportedGenerationMethods as string[] | undefined;
        return (
          Array.isArray(supportedMethods) &&
          supportedMethods.some((m) => m.includes("generateContent"))
        );
      })
      .map((model) => ({
        id: String(model.name ?? "").replace("models/", ""),
        displayName: String(model.displayName ?? model.name ?? ""),
        capabilities: inferGeminiCapabilities(String(model.name ?? ""))
      }));
  }

  public async chat(
    request: ChatRequest,
    context: RequestContext
  ): Promise<ChatResponse> {
    const modelId = request.model;
    const isStreaming = request.stream;
    const endpoint = isStreaming ? "streamGenerateContent" : "generateContent";

    const response = await this.request(
      {
        method: "POST",
        url: `${this.baseUrl}/models/${modelId}:${endpoint}?key=${this.apiKeyRef}`,
        headers: { "content-type": "application/json" },
        body: request.body,
        timeoutMs: 60_000,
        abortSignal: context.abortSignal
      },
      context
    );

    return { body: response.body };
  }

  public async embeddings(
    request: EmbeddingRequest,
    context: RequestContext
  ): Promise<EmbeddingResponse> {
    const modelId = request.model;

    const response = await this.request(
      {
        method: "POST",
        url: `${this.baseUrl}/models/${modelId}:embedContent?key=${this.apiKeyRef}`,
        headers: { "content-type": "application/json" },
        body: request.body,
        timeoutMs: 30_000,
        abortSignal: context.abortSignal
      },
      context
    );

    return { body: response.body };
  }

  public override classify(error: unknown, _context: RequestContext): GatewayError {
    const typed = error as Record<string, unknown>;
    const httpStatus =
      typeof typed.httpStatus === "number" ? typed.httpStatus : 500;
    const message =
      typeof typed.message === "string" ? typed.message : "Unknown error";

    switch (httpStatus) {
      case 401:
      case 403:
        return {
          code: "AUTH_ERROR",
          class: "AUTH_ERROR",
          message,
          httpStatus,
          retryable: false,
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
 * Infer Gemini model capabilities from the model ID/name.
 */
function inferGeminiCapabilities(
  modelId: string
): readonly ("chat" | "embeddings" | "streaming" | "tools")[] {
  const capabilities: ("chat" | "embeddings" | "streaming" | "tools")[] = [];

  if (modelId.includes("embedding")) {
    capabilities.push("embeddings");
  } else {
    capabilities.push("chat", "streaming");
  }

  // Gemini 1.5+ and 2.0+ models support tools
  if (modelId.includes("gemini-1.5") || modelId.includes("gemini-2.0")) {
    capabilities.push("tools");
  }

  return capabilities;
}
