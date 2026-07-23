import type { ProviderPlugin, RequestContext, GatewayError } from "@aigateway/core";
import type {
  ChatRequest,
  ChatResponse,
  ChatStreamResponse,
  EmbeddingRequest,
  EmbeddingResponse,
  ProviderModel,
  ProviderAuthenticationResult
} from "@aigateway/core";
import { BaseProvider } from "../../base-provider.js";

/**
 * OpenAI provider adapter.
 *
 * Endpoints:
 * - POST /v1/chat/completions
 * - POST /v1/embeddings
 * - GET /v1/models
 *
 * Authentication: Bearer token via Authorization header.
 * Streaming: SSE via stream: true in chat request body.
 */
export class OpenAIProvider extends BaseProvider implements ProviderPlugin {
  private readonly apiKeyRef: string;
  private readonly baseUrl: string;
  protected override readonly poolOrigin: string;

  public constructor(apiKeyRef: string, baseUrl?: string) {
    super();
    this.apiKeyRef = apiKeyRef;
    this.baseUrl = baseUrl ?? "https://api.openai.com/v1";
    // Extract origin for connection pool sharing
    try {
      this.poolOrigin = new URL(this.baseUrl).origin;
    } catch {
      this.poolOrigin = this.baseUrl;
    }
  }

  public name(): string {
    return "openai";
  }

  public async authenticate(_accountRef: string): Promise<ProviderAuthenticationResult> {
    // Authentication is verified by making a lightweight API call
    // (list models) and checking for 401/403.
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
      displayName: String(model.id ?? ""),
      capabilities: inferOpenAICapabilities(String(model.id ?? ""))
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

  public async chatStream(
    request: ChatRequest,
    context: RequestContext
  ): Promise<ChatStreamResponse> {
    const stream = this.requestStream(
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

    return { stream };
  }

  public async embeddings(
    request: EmbeddingRequest,
    context: RequestContext
  ): Promise<EmbeddingResponse> {
    const response = await this.request(
      {
        method: "POST",
        url: `${this.baseUrl}/embeddings`,
        headers: this.authHeaders(),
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
    return { authorization: `Bearer ${this.apiKeyRef}` };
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
 * Infer OpenAI model capabilities from the model ID.
 */
function inferOpenAICapabilities(modelId: string): readonly ("chat" | "embeddings" | "streaming" | "tools")[] {
  const capabilities: ("chat" | "embeddings" | "streaming" | "tools")[] = [];

  if (modelId.startsWith("text-embedding")) {
    capabilities.push("embeddings");
  } else {
    capabilities.push("chat");
  }

  // Most models support streaming
  if (!modelId.startsWith("text-embedding")) {
    capabilities.push("streaming");
  }

  // GPT-4 models and newer support tools
  if (
    modelId.startsWith("gpt-4") ||
    modelId.startsWith("gpt-3.5-turbo") ||
    modelId.startsWith("o1") ||
    modelId.startsWith("o3")
  ) {
    capabilities.push("tools");
  }

  return capabilities;
}
